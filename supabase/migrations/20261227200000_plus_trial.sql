-- A week of Plus for free: no card, once per person. It ends by itself and never turns into a payment.
alter table public.plus add column if not exists trial timestamptz;      -- free until here
insert into private.config (k, v) values
  ('plus_trial_days', '7'),                                              -- 0 stops new trials; ones that are running go on
  ('trial_salt', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (k) do nothing;
-- Who has had theirs, as a fingerprint of the address. It outlives the account, or deleting it would start a new week.
create table if not exists private.trials (
  mark text primary key,
  at timestamptz not null default now()
);
alter table private.trials enable row level security;

/* The same mailbox gives the same mark: capitals and +words don't count, and in Gmail neither do dots. */
create or replace function private.trial_mark(email text) returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(case when h in ('gmail.com', 'googlemail.com') then replace(b, '.', '') || '@gmail.com' else b || '@' || h end, (select v from private.config where k = 'trial_salt'), 'sha256'), 'hex')
  from (select split_part(split_part(lower(trim(email)), '@', 1), '+', 1) as b, split_part(lower(trim(email)), '@', 2) as h) x
$$;
create or replace function private.trial_days() returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, least(31, coalesce((select v::int from private.config where k = 'plus_trial_days'), 0)))
$$;
create or replace function private.has_paid(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  -- paid for, or a present. Two days of slack, so a renewal that arrives a little late never takes anything away
  select exists (select 1 from public.plus where person = p and (gift or (status = 'active' and until + interval '2 days' > now())))
$$;
create or replace function private.has_plus(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_paid(p) or exists (select 1 from public.plus where person = p and trial > now())
$$;
-- A trial has every effect, and the 30 AI credits a day everyone started with. The full amount comes with paying.
create or replace function private.per_day(p uuid) returns int language sql stable security definer set search_path = '' as $$
  select case when private.has_paid(p) then greatest(30, coalesce((select v::int from private.config where k = 'plus_credits'), 30))
              when private.has_plus(p) then 30
              when (select v from private.config where k = 'plus_on') = 'yes' then 0 else 30 end
$$;
create or replace function private.may_try(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.trial_days() > 0 and not private.has_plus(p)
    and exists (select 1 from auth.users u where u.id = p and u.email_confirmed_at is not null and coalesce(u.email, '') like '%@%' and not exists (select 1 from private.trials t where t.mark = private.trial_mark(u.email)))
    and not exists (select 1 from public.plus x where x.person = p and (x.trial is not null or x.status <> 'none'))
$$;
/* How long the free try is (0 when there is none), and whether whoever asks can still start one. */
create or replace function public.trial_offer() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('days', private.trial_days(), 'can', case when auth.uid() is null then private.trial_days() > 0 else private.may_try(auth.uid()) end)
$$;
create or replace function public.start_trial() returns timestamptz language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; ends timestamptz; mail text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if private.trial_days() = 0 then raise exception 'There’s no free trial right now.'; end if;
  if private.has_plus(me) then raise exception 'You already have Plus.'; end if;
  if not private.may_try(me) then raise exception 'You’ve already had your free trial.'; end if;
  select u.email into mail from auth.users u where u.id = me;
  -- two taps at once, or two accounts with one mailbox: only the first gets it
  insert into private.trials (mark) values (private.trial_mark(mail)) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'You’ve already had your free trial.'; end if;
  perform private.refill(me);
  ends := now() + private.trial_days() * interval '1 day';
  insert into public.plus (person, trial) values (me, ends) on conflict (person) do update set trial = excluded.trial, updated_at = now();
  update public.credits set daily = greatest(daily, private.per_day(me)) where person = me;
  return ends;
end $$;

create or replace function public.plus_pack(app_fmt int, have text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); p private.plus_pack; plan public.plus; ends timestamptz;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if not private.has_plus(me) then raise exception 'That’s part of EditApp Plus.' using errcode = '42501'; end if;
  select * into p from private.plus_pack x where x.fmt <= app_fmt order by x.fmt desc limit 1;
  if not found then return null; end if;
  select * into plan from public.plus where person = me;
  -- how long it may be used without asking again: a week, or until the plan or the trial runs out if that's sooner
  ends := now() + interval '7 days'; if not plan.gift then ends := least(ends, greatest(case when plan.status = 'active' then plan.until + interval '2 days' end, plan.trial)); end if;
  return jsonb_build_object('fmt', p.fmt, 'sha', p.sha, 'now', now(), 'until', ends) || case when p.sha is distinct from have then jsonb_build_object('body', p.body) else '{}'::jsonb end;
end $$;
-- Paying during a trial brings the full credits the same day
create or replace function private.give_plus(p uuid, yes boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare had int := private.per_day(p);
begin
  perform private.refill(p);
  insert into public.plus (person, gift) values (p, yes) on conflict (person) do update set gift = excluded.gift, updated_at = now();
  if yes and private.per_day(p) > had then update public.credits set daily = greatest(daily, private.per_day(p)) where person = p; end if;
end $$;
create or replace function public.pay_sync(secret text, c text, s text, state text, paid timestamptz, stops boolean, per text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare who uuid; before boolean;
begin
  perform private.is_worker(secret);
  select person into who from private.payers where customer = c for update;
  if who is null then return null; end if;
  before := private.has_paid(who);
  perform private.refill(who);
  update private.payers set sub = s where person = who;
  insert into public.plus (person, status, until, ending, every, updated_at) values (who, state, paid, coalesce(stops, false), per, now())
    on conflict (person) do update set status = excluded.status, until = excluded.until, ending = excluded.ending, every = coalesce(excluded.every, public.plus.every), updated_at = now();
  if not before and private.has_paid(who) and (select topped from private.payers where person = who) is distinct from current_date then
    update public.credits set daily = greatest(daily, private.per_day(who)) where person = who;   -- the first day counts too
    update private.payers set topped = current_date where person = who;
  end if;
  return who;
end $$;

revoke all on function private.trial_mark(text), private.trial_days(), private.has_paid(uuid), private.may_try(uuid) from public;
revoke all on function public.trial_offer() from public;
grant execute on function public.trial_offer() to anon, authenticated;
revoke all on function public.start_trial() from public, anon;
grant execute on function public.start_trial() to authenticated;
