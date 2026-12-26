-- EditApp Plus grows up: effects only people with Plus get, the AI as part of Plus, and a weekly and a yearly plan.

-- ---- The Plus effects. How they're drawn isn't in the app; this is the only place it is, and only people with Plus get it.
create table if not exists private.plus_pack (
  fmt int primary key,                     -- which app versions can read it
  body text not null,                      -- packed, and base64
  sha text not null,
  at timestamptz not null default now()
);
create or replace function public.plus_pack(app_fmt int, have text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); p private.plus_pack; plan public.plus; ends timestamptz;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if not private.has_plus(me) then raise exception 'That’s part of EditApp Plus.' using errcode = '42501'; end if;
  select * into p from private.plus_pack x where x.fmt <= app_fmt order by x.fmt desc limit 1;
  if not found then return null; end if;
  select * into plan from public.plus where person = me;
  -- how long it may be used without asking again: a week, or until the plan runs out if that's sooner
  ends := now() + interval '7 days'; if not plan.gift then ends := least(ends, plan.until + interval '2 days'); end if;
  return jsonb_build_object('fmt', p.fmt, 'sha', p.sha, 'now', now(), 'until', ends) || case when p.sha is distinct from have then jsonb_build_object('body', p.body) else '{}'::jsonb end;
end $$;
revoke all on function public.plus_pack(int, text) from public, anon;
grant execute on function public.plus_pack(int, text) to authenticated;

-- ---- The AI is part of Plus. Until Plus is for sale everyone keeps the free daily credits; from then on they come with
-- Plus. Credits people earned (templates, challenges, invites, tips) always work.
create or replace function private.per_day(p uuid) returns int language sql stable security definer set search_path = '' as $$
  select case when private.has_plus(p) then greatest(30, coalesce((select v::int from private.config where k = 'plus_credits'), 30))
              when (select v from private.config where k = 'plus_on') = 'yes' then 0 else 30 end
$$;
create or replace function public.ai_spend(p uuid, cost int, secret text) returns int language plpgsql security definer set search_path = '' as $$
declare r public.credits; d int;
begin
  if secret is null or secret <> (select v from private.config where k = 'worker_secret') then raise exception 'Not allowed'; end if;
  if cost is null or cost < 1 or cost > 500 then raise exception 'Bad cost'; end if;
  perform private.refill(p);
  select * into r from public.credits where person = p for update;   -- two at once can't spend the same credits
  if r.daily + r.earned < cost then
    if private.per_day(p) = 0 then raise exception 'The AI is part of EditApp Plus.'; end if;
    raise exception 'Out of AI credits for today. They refill tomorrow.';
  end if;
  d := least(r.daily, cost);
  update public.credits set daily = daily - d, earned = earned - (cost - d) where person = p;
  return r.daily + r.earned - cost;
end $$;
create or replace function private.give_plus(p uuid, yes boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare had boolean := private.has_plus(p);
begin
  perform private.refill(p);
  insert into public.plus (person, gift) values (p, yes) on conflict (person) do update set gift = excluded.gift, updated_at = now();
  if yes and not had then update public.credits set daily = greatest(daily, private.per_day(p)) where person = p; end if;
end $$;
revoke all on function private.give_plus(uuid, boolean) from public, anon, authenticated;

-- ---- By the week, the month or the year
alter table public.plus add column if not exists every text check (every in ('week', 'month', 'year'));
drop function if exists public.plus_offer();
create function public.plus_offer() returns table (sale boolean, cents int, credits int, week int, year int) language sql stable security definer set search_path = '' as $$
  select coalesce((select v from private.config where k = 'plus_on') = 'yes', false),
         coalesce((select v::int from private.config where k = 'plus_cents'), 0),
         coalesce((select v::int from private.config where k = 'plus_credits'), 30),
         coalesce((select v::int from private.config where k = 'plus_week_cents'), 0),
         coalesce((select v::int from private.config where k = 'plus_year_cents'), 0)
$$;
create or replace function public.pay_config(secret text, change jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.is_worker(secret);
  if change is not null then
    if exists (select 1 from jsonb_object_keys(change) k where k not in ('stripe_pk', 'stripe_product', 'stripe_price', 'stripe_price_week', 'stripe_price_year', 'stripe_hook', 'stripe_hook_id', 'stripe_portal', 'stripe_coupon', 'plus_cents', 'plus_week_cents', 'plus_year_cents', 'plus_credits', 'plus_on', 'tips_on')) then raise exception 'Unknown setting'; end if;
    insert into private.config (k, v) select key, value from jsonb_each_text(change) on conflict (k) do update set v = excluded.v;
  end if;
  return (select coalesce(jsonb_object_agg(k, v), '{}') from private.config where k like 'stripe\_%' or k like 'plus\_%' or k like 'tips\_%');
end $$;
drop function if exists public.pay_sync(text, text, text, text, timestamptz, boolean);
create function public.pay_sync(secret text, c text, s text, state text, paid timestamptz, stops boolean, per text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare who uuid; before boolean;
begin
  perform private.is_worker(secret);
  select person into who from private.payers where customer = c for update;
  if who is null then return null; end if;
  before := private.has_plus(who);
  perform private.refill(who);
  update private.payers set sub = s where person = who;
  insert into public.plus (person, status, until, ending, every, updated_at) values (who, state, paid, coalesce(stops, false), per, now())
    on conflict (person) do update set status = excluded.status, until = excluded.until, ending = excluded.ending, every = coalesce(excluded.every, public.plus.every), updated_at = now();
  if not before and private.has_plus(who) and (select topped from private.payers where person = who) is distinct from current_date then
    update public.credits set daily = greatest(daily, private.per_day(who)) where person = who;   -- the first day counts too
    update private.payers set topped = current_date where person = who;
  end if;
  return who;
end $$;
do $$ declare f text; begin
  foreach f in array array['plus_offer()', 'pay_config(text, jsonb)', 'pay_sync(text, text, text, text, timestamptz, boolean, text)', 'ai_spend(uuid, integer, text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
