-- EditApp Plus: a monthly plan. Stripe holds the cards and does the charging; the worker tells us how a plan stands.
-- Nothing is for sale until the owner turns it on, so this can be live long before payments are.
create table if not exists public.plus (
  person uuid primary key references auth.users on delete cascade,
  status text not null default 'none' check (status in ('none', 'active', 'late', 'ended')),
  until timestamptz,                       -- paid up to here
  ending boolean not null default false,   -- cancelled, but runs to the date above
  updated_at timestamptz not null default now()
);
alter table public.plus enable row level security;
create policy plus_read on public.plus for select to authenticated using (person = (select auth.uid()));
revoke all on public.plus from anon, authenticated;
grant select on public.plus to authenticated;

-- which Stripe customer a person is; never shown to the app
create table if not exists private.payers (
  person uuid primary key references auth.users on delete cascade,
  customer text not null unique,
  sub text,
  topped date
);
-- one-time passes from the app to the payment page, so nobody has to sign in twice. Only a fingerprint is kept.
create table if not exists private.passes (
  mark text primary key,
  person uuid not null references auth.users on delete cascade,
  uses int not null default 0,
  at timestamptz not null default now()
);
create index if not exists passes_person on private.passes (person, at);
insert into private.config (k, v) values ('plus_credits', '100') on conflict (k) do nothing;

create or replace function private.is_worker(secret text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if secret is null or secret <> (select v from private.config where k = 'worker_secret') then raise exception 'Not allowed'; end if;
end $$;
create or replace function private.has_plus(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  -- two days of slack, so a renewal that arrives a little late never takes anything away
  select exists (select 1 from public.plus where person = p and status = 'active' and until + interval '2 days' > now())
$$;
create or replace function private.per_day(p uuid) returns int language sql stable security definer set search_path = '' as $$
  select case when private.has_plus(p) then greatest(30, coalesce((select v::int from private.config where k = 'plus_credits'), 30)) else 30 end
$$;

create or replace function private.refill(p uuid) returns public.credits language plpgsql security definer set search_path = '' as $$
declare r public.credits;
begin
  insert into public.credits (person) values (p) on conflict (person) do nothing;
  update public.credits set daily = private.per_day(p), day = current_date where person = p and day < current_date;
  select * into r from public.credits where person = p;
  return r;
end $$;
create or replace function public.my_credits() returns table (daily int, earned int, per_day int) language plpgsql security definer set search_path = '' as $$
declare r public.credits;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  r := private.refill(auth.uid());
  return query select r.daily, r.earned, private.per_day(auth.uid());
end $$;

-- what anyone may know: whether it's for sale, for how much, and what you get
create or replace function public.plus_offer() returns table (sale boolean, cents int, credits int) language sql stable security definer set search_path = '' as $$
  select coalesce((select v from private.config where k = 'plus_on') = 'yes', false),
         coalesce((select v::int from private.config where k = 'plus_cents'), 0),
         coalesce((select v::int from private.config where k = 'plus_credits'), 30)
$$;

-- ---- everything below is for the worker only, proven by its secret
create or replace function public.pay_config(secret text, change jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.is_worker(secret);
  if change is not null then
    if exists (select 1 from jsonb_object_keys(change) k where k not in ('stripe_pk', 'stripe_product', 'stripe_price', 'stripe_hook', 'stripe_hook_id', 'stripe_portal', 'plus_cents', 'plus_credits', 'plus_on')) then raise exception 'Unknown setting'; end if;
    insert into private.config (k, v) select key, value from jsonb_each_text(change) on conflict (k) do update set v = excluded.v;
  end if;
  return (select coalesce(jsonb_object_agg(k, v), '{}') from private.config where k like 'stripe\_%' or k like 'plus\_%');
end $$;

create or replace function public.pay_pass(secret text, p uuid) returns text language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  perform private.is_worker(secret);
  delete from private.passes where at < now() - interval '1 day';
  if (select count(*) from private.passes where person = p and at > now() - interval '1 hour') >= 10 then raise exception 'That was a lot of tries. Wait a little and try again.'; end if;
  insert into private.passes (mark, person) values (encode(extensions.digest(t, 'sha256'), 'hex'), p);
  return t;
end $$;
create or replace function public.pay_enter(secret text, pass text) returns table (person uuid, email text, customer text, sub text, plan text) language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  perform private.is_worker(secret);
  update private.passes x set uses = uses + 1 where x.mark = encode(extensions.digest(coalesce(pass, ''), 'sha256'), 'hex') and x.at > now() - interval '30 minutes' and x.uses < 12 returning x.person into who;
  if who is null then raise exception 'This page has expired. Open it again from EditApp.'; end if;
  return query select u.id, u.email::text, y.customer, y.sub, coalesce(l.status, 'none') from auth.users u left join private.payers y on y.person = u.id left join public.plus l on l.person = u.id where u.id = who;
end $$;
create or replace function public.pay_who(secret text, p uuid) returns table (customer text, sub text, plan text) language plpgsql security definer set search_path = '' as $$
begin
  perform private.is_worker(secret);
  return query select y.customer, y.sub, coalesce(l.status, 'none') from private.payers y left join public.plus l on l.person = y.person where y.person = p;
end $$;
create or replace function public.pay_customer(secret text, p uuid, c text) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform private.is_worker(secret);
  -- two pages opened at once must end up with the same customer
  insert into private.payers (person, customer) values (p, c) on conflict (person) do nothing;
  return (select customer from private.payers where person = p);
end $$;
/* How a plan stands now, straight from Stripe. Safe to run twice, or out of order: the worker always asks Stripe first. */
create or replace function public.pay_sync(secret text, c text, s text, state text, paid timestamptz, stops boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare who uuid; before boolean; r public.credits; more int;
begin
  perform private.is_worker(secret);
  select person into who from private.payers where customer = c for update;
  if who is null then return null; end if;
  before := private.has_plus(who);
  r := private.refill(who);
  update private.payers set sub = s where person = who;
  insert into public.plus (person, status, until, ending, updated_at) values (who, state, paid, coalesce(stops, false), now())
    on conflict (person) do update set status = excluded.status, until = excluded.until, ending = excluded.ending, updated_at = now();
  if not before and private.has_plus(who) and (select topped from private.payers where person = who) is distinct from current_date then
    more := private.per_day(who) - 30;   -- the first day counts too
    if more > 0 then update public.credits set daily = daily + more where person = who; end if;
    update private.payers set topped = current_date where person = who;
  end if;
  return who;
end $$;

-- an account can't disappear while its card is still being charged
create or replace function public.delete_me() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.plus where person = auth.uid() and status in ('active', 'late')) then raise exception 'EditApp Plus is still running. Try again in a moment, or cancel Plus first.'; end if;
  delete from auth.users where id = auth.uid();
end $$;

do $$ declare f text; begin
  foreach f in array array['pay_config(text, jsonb)', 'pay_pass(text, uuid)', 'pay_enter(text, text)', 'pay_who(text, uuid)', 'pay_customer(text, uuid, text)', 'pay_sync(text, text, text, text, timestamptz, boolean)', 'plus_offer()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
revoke all on function public.my_credits() from public, anon;
grant execute on function public.my_credits() to authenticated;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'plus') then alter publication supabase_realtime add table public.plus; end if;
end $$;
