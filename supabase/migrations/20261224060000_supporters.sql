-- Supporting EditApp: a one-time tip, with thank-yous. Stripe takes the payment and the worker writes it down here.
-- Off until the owner turns it on, like Plus.
insert into private.config (k, v) values ('tips_on', 'no'), ('tips_credits', '20'), ('tips_off', '20'), ('tips_from', '500') on conflict (k) do nothing;
alter table public.people
  add column if not exists supporter timestamptz,              -- since when; empty means no heart
  add column if not exists thanks text not null default 'no';  -- their name on the thank-you list: their choice, unless the owner hid it
alter table public.people add constraint people_thanks_ok check (thanks in ('no', 'yes', 'hidden'));
create index if not exists people_supporter on public.people (supporter) where supporter is not null;

create table if not exists private.tips (
  session text primary key,         -- the payment, so hearing about it twice counts once
  person uuid not null references auth.users on delete cascade,
  cents int not null check (cents > 0),
  intent text unique,               -- what a refund points at
  credits int not null,
  given timestamptz not null default now(),
  back timestamptz                  -- when it was refunded
);
create index if not exists tips_person on private.tips (person);

create or replace function private.tipped(p uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(cents), 0)::int from private.tips where person = p and back is null
$$;

-- what anyone may know: whether it's on, and what a tip gets you
create or replace function public.tips_offer() returns table (open boolean, credits int, off int, off_from int) language sql stable security definer set search_path = '' as $$
  select coalesce((select v from private.config where k = 'tips_on') = 'yes', false),
         coalesce((select v::int from private.config where k = 'tips_credits'), 20),
         coalesce((select v::int from private.config where k = 'tips_off'), 20),
         coalesce((select v::int from private.config where k = 'tips_from'), 500)
$$;
-- the thank-you list: only people who asked to be on it
create or replace function public.supporters() returns table (id uuid, name text, since timestamptz) language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.supporter from public.people p where p.supporter is not null and p.thanks = 'yes' order by p.supporter limit 300
$$;
create or replace function public.say_thanks(yes boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.people set thanks = case when yes then 'yes' else 'no' end where id = auth.uid() and supporter is not null and thanks <> 'hidden';
  if not found then raise exception 'Your name can’t be on the list right now.'; end if;
end $$;
-- the app owner: how it's going, and taking a name off that doesn't belong there
create or replace function public.tips_seen() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then return null; end if;
  return jsonb_build_object('people', (select count(distinct person) from private.tips where back is null), 'cents', (select coalesce(sum(cents), 0) from private.tips where back is null));
end $$;
create or replace function public.hide_thanks(p uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  update public.people set thanks = 'hidden' where id = p;
end $$;

-- ---- the heart, wherever a name is shown
create or replace function public.my_profile() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'bio', p.bio, 'reach', p.reach, 'invite', p.invite, 'mine', p.mine,
    'joined', (select count(*) from public.people q where q.invited_by = p.id), 'invited', p.invited_by is not null, 'made_at', p.made_at,
    'email', u.email, 'password', coalesce(u.encrypted_password, '') <> '',
    'supporter', p.supporter, 'thanks', p.thanks, 'tipped', private.tipped(p.id))
  from public.people p join auth.users u on u.id = p.id where p.id = (select auth.uid())
$$;
drop function if exists public.my_people();
create function public.my_people() returns table (id uuid, name text, username text, bio text, status text, seen_at timestamptz, last_body text, last_at timestamptz, last_mine boolean, unread int, supporter boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.username, p.bio,
    case when f.status = 'friends' then 'friends' when f.a = auth.uid() then 'sent' else 'asked' end,
    case when f.status = 'friends' then p.seen_at end,
    m.body, m.at, m.sender = auth.uid(),
    (select count(*)::int from public.dms u where u.receiver = auth.uid() and u.sender = p.id and not u.seen),
    p.supporter is not null
  from public.friends f
  join public.people p on p.id = case when f.a = auth.uid() then f.b else f.a end
  left join lateral (select d.body, d.at, d.sender from public.dms d where least(d.sender, d.receiver) = least(p.id, auth.uid()) and greatest(d.sender, d.receiver) = greatest(p.id, auth.uid()) order by d.id desc limit 1) m on true
  where auth.uid() in (f.a, f.b)
  order by coalesce(m.at, f.at) desc limit 300
$$;
create or replace function public.creator_page(handle text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('person', p.id, 'name', c.name, 'username', p.username, 'about', c.about, 'links', c.links, 'since', c.created_at, 'supporter', p.supporter is not null,
    'uses', coalesce((select sum(t.uses) from public.templates t where t.creator = p.id and not t.hidden), 0),
    'templates', coalesce((select jsonb_agg(x order by x.uses desc, x.created_at desc) from (
      select t.id, t.name, t.creator, t.creator_name, t.about, t.tags, t.thumb, t.preview, t.slots, t.w, t.h, t.dur, t.uses, t.remixes, t.remix_name, t.remix_by, t.remix_of, t.created_at
      from public.templates t where t.creator = p.id and not t.hidden order by t.uses desc, t.created_at desc limit 60) x), '[]'::jsonb))
  from public.people p join public.creators c on c.person = p.id and c.status = 'approved'
  where p.username = lower(trim(leading '@' from handle)) or p.id::text = handle
$$;

-- ---- for the worker only, proven by its secret
create or replace function public.pay_config(secret text, change jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.is_worker(secret);
  if change is not null then
    if exists (select 1 from jsonb_object_keys(change) k where k not in ('stripe_pk', 'stripe_product', 'stripe_price', 'stripe_hook', 'stripe_hook_id', 'stripe_portal', 'stripe_coupon', 'plus_cents', 'plus_credits', 'plus_on', 'tips_on')) then raise exception 'Unknown setting'; end if;
    insert into private.config (k, v) select key, value from jsonb_each_text(change) on conflict (k) do update set v = excluded.v;
  end if;
  return (select coalesce(jsonb_object_agg(k, v), '{}') from private.config where k like 'stripe\_%' or k like 'plus\_%' or k like 'tips\_%');
end $$;
drop function if exists public.pay_enter(text, text);
create function public.pay_enter(secret text, pass text) returns table (person uuid, email text, customer text, sub text, plan text, tipped int) language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  perform private.is_worker(secret);
  update private.passes x set uses = uses + 1 where x.mark = encode(extensions.digest(coalesce(pass, ''), 'sha256'), 'hex') and x.at > now() - interval '30 minutes' and x.uses < 12 returning x.person into who;
  if who is null then raise exception 'This page has expired. Open it again from EditApp.'; end if;
  return query select u.id, u.email::text, y.customer, y.sub, coalesce(l.status, 'none'), private.tipped(u.id) from auth.users u left join private.payers y on y.person = u.id left join public.plus l on l.person = u.id where u.id = who;
end $$;

/* A tip that was paid. Says who gave it, their total, and whether this is the first we hear of it. */
create or replace function public.pay_tip(secret text, c text, s text, amount int, pi text) returns table (person uuid, total int, fresh boolean) language plpgsql security definer set search_path = '' as $$
declare who uuid; more int; n int;
begin
  perform private.is_worker(secret);
  select y.person into who from private.payers y where y.customer = c for update;
  if who is null then return; end if;
  more := (amount * coalesce((select v::int from private.config where k = 'tips_credits'), 20)) / 100;
  insert into private.tips (session, person, cents, intent, credits) values (s, who, amount, pi, more) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform private.refill(who);
    update public.credits x set earned = x.earned + more where x.person = who;
    update public.people p set supporter = coalesce(p.supporter, now()) where p.id = who;
  end if;
  return query select who, private.tipped(who), n > 0;
end $$;
/* A tip that went back. Nothing comes out when the refund was for something else, like a month of Plus. */
create or replace function public.pay_untip(secret text, pi text) returns table (person uuid, customer text, total int) language plpgsql security definer set search_path = '' as $$
declare t private.tips;
begin
  perform private.is_worker(secret);
  select * into t from private.tips x where x.intent = pi for update;
  if not found then return; end if;
  if t.back is null then
    update private.tips x set back = now() where x.session = t.session;
    update public.credits x set earned = greatest(0, x.earned - t.credits) where x.person = t.person;
    if private.tipped(t.person) = 0 then update public.people p set supporter = null, thanks = case when p.thanks = 'hidden' then 'hidden' else 'no' end where p.id = t.person; end if;
  end if;
  return query select t.person, y.customer, private.tipped(t.person) from private.payers y where y.person = t.person;
end $$;

do $$ declare f text; begin
  foreach f in array array['pay_config(text, jsonb)', 'pay_enter(text, text)', 'pay_tip(text, text, text, integer, text)', 'pay_untip(text, text)', 'tips_offer()', 'supporters()', 'creator_page(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['my_profile()', 'my_people()', 'say_thanks(boolean)', 'tips_seen()', 'hide_thanks(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---- Things the owner can open for everyone without a new version. YouTube posting waits for Google's review,
-- because YouTube locks whatever an unreviewed app uploads.
insert into private.config (k, v) values ('switch_youtube', 'no') on conflict (k) do nothing;
create or replace function public.app_switches() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('youtube', coalesce((select v from private.config where k = 'switch_youtube') = 'yes', false))
$$;
create or replace function public.set_switch(k text, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  if k not in ('youtube') then raise exception 'Unknown switch'; end if;
  insert into private.config as c (k, v) values ('switch_' || set_switch.k, case when yes then 'yes' else 'no' end) on conflict on constraint config_pkey do update set v = excluded.v;
end $$;
revoke all on function public.app_switches() from public;
grant execute on function public.app_switches() to anon, authenticated;
revoke all on function public.set_switch(text, boolean) from public, anon;
grant execute on function public.set_switch(text, boolean) to authenticated;
