-- Private settings the API can't reach (the schema isn't exposed)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.config (k text primary key, v text not null);
insert into private.config (k, v) values ('worker_secret', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (k) do nothing;

-- The app owner, by verified email
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = 'junejuneeditz@gmail.com' and u.email_confirmed_at is not null)
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---- AI credits: a daily allowance that refills, plus credits earned from templates (these never expire)
create table if not exists public.credits (
  person uuid primary key references auth.users(id) on delete cascade,
  daily int not null default 0 check (daily >= 0),
  earned int not null default 0 check (earned >= 0),
  day date not null default '2000-01-01'
);
alter table public.credits enable row level security;
create policy credits_read on public.credits for select to authenticated using (person = (select auth.uid()));

create or replace function private.refill(p uuid) returns public.credits language plpgsql security definer set search_path = '' as $$
declare r public.credits;
begin
  insert into public.credits (person) values (p) on conflict (person) do nothing;
  update public.credits set daily = 30, day = current_date where person = p and day < current_date;
  select * into r from public.credits where person = p;
  return r;
end $$;

-- What the app shows: your credits right now
create or replace function public.my_credits() returns table (daily int, earned int, per_day int) language plpgsql security definer set search_path = '' as $$
declare r public.credits;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  r := private.refill(auth.uid());
  return query select r.daily, r.earned, 30;
end $$;
revoke execute on function public.my_credits() from public, anon;
grant execute on function public.my_credits() to authenticated;

-- Only the AI worker can spend or refund, proven by a secret only it holds
create or replace function public.ai_spend(p uuid, cost int, secret text) returns int language plpgsql security definer set search_path = '' as $$
declare r public.credits; d int;
begin
  if secret is null or secret <> (select v from private.config where k = 'worker_secret') then raise exception 'Not allowed'; end if;
  if cost is null or cost < 1 or cost > 500 then raise exception 'Bad cost'; end if;
  r := private.refill(p);
  if r.daily + r.earned < cost then raise exception 'Out of AI credits for today. They refill tomorrow, or add your own AI key.'; end if;
  d := least(r.daily, cost);
  update public.credits set daily = daily - d, earned = earned - (cost - d) where person = p;
  return r.daily + r.earned - cost;
end $$;
create or replace function public.ai_refund(p uuid, amount int, secret text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if secret is null or secret <> (select v from private.config where k = 'worker_secret') then raise exception 'Not allowed'; end if;
  if amount is null or amount < 1 or amount > 500 then return; end if;
  update public.credits set daily = daily + amount where person = p;
end $$;
revoke execute on function public.ai_spend(uuid, int, text) from public;
revoke execute on function public.ai_refund(uuid, int, text) from public;
grant execute on function public.ai_spend(uuid, int, text) to anon, authenticated;
grant execute on function public.ai_refund(uuid, int, text) to anon, authenticated;

-- ---- Creators: people apply, the owner approves
create table if not exists public.creators (
  person uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  about text not null default '' check (char_length(about) <= 600),
  links text not null default '' check (char_length(links) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
alter table public.creators enable row level security;
create policy creators_read on public.creators for select using (status = 'approved' or person = (select auth.uid()) or (select public.is_admin()));
create policy creators_apply on public.creators for insert to authenticated with check (person = (select auth.uid()) and status = 'pending');
create policy creators_edit on public.creators for update to authenticated using (person = (select auth.uid()) and status = 'pending') with check (person = (select auth.uid()) and status = 'pending');
create policy creators_leave on public.creators for delete to authenticated using (person = (select auth.uid()));

create or replace function public.review_creator(p uuid, approve boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can review creators'; end if;
  update public.creators set status = case when approve then 'approved' else 'rejected' end where person = p;
end $$;
revoke execute on function public.review_creator(uuid, boolean) from public, anon;
grant execute on function public.review_creator(uuid, boolean) to authenticated;

-- ---- Templates
create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  creator uuid not null references auth.users(id) on delete cascade,
  creator_name text not null default '',
  name text not null check (char_length(name) between 1 and 60),
  about text not null default '' check (char_length(about) <= 300),
  tags text[] not null default '{}',
  doc jsonb not null check (pg_column_size(doc) < 2000000),
  thumb text check (thumb is null or char_length(thumb) < 250000),
  preview text,
  slots int not null default 0 check (slots between 0 and 50),
  w int, h int, dur real,
  uses int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.templates enable row level security;
create policy templates_read on public.templates for select using (true);
create policy templates_publish on public.templates for insert to authenticated with check (
  creator = (select auth.uid()) and uses = 0
  and exists (select 1 from public.creators c where c.person = (select auth.uid()) and c.status = 'approved'));
create policy templates_remove on public.templates for delete to authenticated using (creator = (select auth.uid()) or (select public.is_admin()));
create index if not exists templates_new on public.templates (created_at desc);
create index if not exists templates_top on public.templates (uses desc);
create index if not exists templates_by on public.templates (creator);

create table if not exists public.template_uses (
  template uuid not null references public.templates(id) on delete cascade,
  person uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (template, person)
);
alter table public.template_uses enable row level security;
create index if not exists template_uses_person on public.template_uses (person);

-- Using a template: count it once per person, and pay its creator 2 AI credits
create or replace function public.use_template(t uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; c uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to use templates'; end if;
  insert into public.template_uses (template, person) values (t, auth.uid()) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    update public.templates set uses = uses + 1 where id = t returning creator into c;
    if c is not null and c <> auth.uid() then
      perform private.refill(c);
      update public.credits set earned = earned + 2 where person = c;
    end if;
  end if;
  return (select doc from public.templates where id = t);
end $$;
revoke execute on function public.use_template(uuid) from public, anon;
grant execute on function public.use_template(uuid) to authenticated;

-- ---- Preview clips for the feed (public to watch, only approved creators upload into their own folder)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('templates', 'templates', true, 6291456, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;
create policy templates_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'templates' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.creators c where c.person = (select auth.uid()) and c.status = 'approved'));
create policy templates_unload on storage.objects for delete to authenticated using (
  bucket_id = 'templates' and (storage.foldername(name))[1] = (select auth.uid())::text);
