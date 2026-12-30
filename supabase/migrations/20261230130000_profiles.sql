-- Several profiles under one sign-in. A profile is a name, a username and a line about you, with its own templates.
-- Friends, messages, credits, Plus and strikes stay with the account, so another profile is never a way around a block or a limit.
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  person uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  username text not null unique,
  bio text not null default '' check (char_length(bio) <= 160),
  made_at timestamptz not null default now()
);
create index profiles_person on public.profiles (person, made_at);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
-- `face` is the profile in use. It stays empty until someone makes a second one.
alter table public.people add column if not exists face uuid references public.profiles on delete set null;
alter table public.templates add column if not exists face uuid references public.profiles on delete set null;
alter table public.creators add column if not exists face uuid references public.profiles on delete set null;
create index if not exists people_face on public.people (face) where face is not null;
create index if not exists templates_face on public.templates (face) where face is not null;
create index if not exists creators_face on public.creators (face) where face is not null;

-- A username belongs to one profile, whether it's in use right now or put away
create or replace function private.username_free(u text, whose uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.people p where p.username = u and p.id <> whose) and not exists (select 1 from public.profiles f where f.username = u and f.person <> whose)
$$;
create or replace function private.free_username(wanted text) returns text language plpgsql security definer set search_path = '' as $$
declare base text := left(regexp_replace(lower(coalesce(wanted, '')), '[^a-z0-9_]', '', 'g'), 14); u text;
begin
  if char_length(base) < 3 or base in ('admin', 'administrator', 'editapp', 'official', 'support', 'staff', 'mod', 'moderator', 'help', 'system', 'owner') then base := 'editor'; end if;
  u := base;
  while exists (select 1 from public.people where username = u) or exists (select 1 from public.profiles where username = u) or u = 'editor' loop u := base || (100 + floor(random() * 99900))::int; end loop;
  return u;
end $$;
-- What you change about yourself is changed on the profile in use
create or replace function private.keep_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.username is distinct from old.username and new.username is not null then
    perform pg_advisory_xact_lock(hashtext('username ' || new.username));
    if not private.username_free(new.username, new.id) or exists (select 1 from public.profiles f where f.username = new.username and f.id is distinct from new.face) then
      raise exception 'people_username is taken' using errcode = '23505'; end if;
  end if;
  if new.face is not null and new.face is not distinct from old.face then
    update public.profiles set name = new.name, username = new.username, bio = new.bio where id = new.face; end if;
  return new;
end $$;
create trigger people_keep_profile before update of name, username, bio on public.people for each row execute function private.keep_profile();

create or replace function public.my_profiles() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'username', f.username, 'bio', f.bio, 'on', f.id = p.face, 'first', f.id = (select g.id from public.profiles g where g.person = p.id order by g.made_at, g.id limit 1),
    'templates', (select count(*) from public.templates t where t.face = f.id)) order by f.made_at, f.id) from public.profiles f where f.person = p.id), '[]'::jsonb)
  from public.people p where p.id = (select auth.uid())
$$;
create or replace function public.use_profile(p uuid) returns void language plpgsql security definer set search_path = '' as $$
declare f public.profiles;
begin
  perform 1 from public.people x where x.id = auth.uid() for update;
  select * into f from public.profiles x where x.id = p and x.person = auth.uid(); if not found then raise exception 'That profile isn’t there any more.'; end if;
  update public.people set face = f.id, name = f.name, username = f.username, bio = f.bio where id = auth.uid();
end $$;
/* Makes a profile and starts using it. */
create or replace function public.add_profile(name text, username text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.people; n int; t text := trim(coalesce(add_profile.name, '')); u text := lower(trim(coalesce(add_profile.username, ''))); f uuid;
begin
  select * into p from public.people x where x.id = me for update; if not found then raise exception 'Sign in first.'; end if;
  if char_length(t) not between 1 and 60 then raise exception 'Give the profile a name.'; end if;
  if u !~ '^[a-z0-9_]{3,20}$' or u in ('admin', 'administrator', 'editapp', 'official', 'support', 'staff', 'mod', 'moderator', 'help', 'system', 'owner') then raise exception 'people_username_ok'; end if;
  perform pg_advisory_xact_lock(hashtext('username ' || u));
  if exists (select 1 from public.people x where x.username = u) or exists (select 1 from public.profiles x where x.username = u) then raise exception 'people_username is taken' using errcode = '23505'; end if;
  select count(*) into n from public.profiles x where x.person = me;
  if n >= 5 then raise exception 'You can have up to 5 profiles.'; end if;
  if n = 0 then
    -- the one they've had so far becomes the first, with everything it made
    insert into public.profiles (person, name, username, bio, made_at) values (me, p.name, p.username, p.bio, least(p.made_at, now() - interval '1 second')) returning id into f;
    update public.people set face = f where id = me; update public.templates set face = f where creator = me; update public.creators set face = f where person = me;
  end if;
  insert into public.profiles (person, name, username) values (me, t, u) returning id into f;
  perform public.use_profile(f); return f;
end $$;
/* Takes a profile away. What it made goes to the one in use. */
create or replace function public.drop_profile(p uuid) returns void language plpgsql security definer set search_path = '' as $$
declare x public.people;
begin
  select * into x from public.people q where q.id = auth.uid() for update;
  if x.face = p then raise exception 'Switch to another profile first.'; end if;
  if not exists (select 1 from public.profiles f where f.id = p and f.person = x.id) then raise exception 'That profile isn’t there any more.'; end if;
  update public.templates set face = x.face, creator_name = x.name where face = p; update public.creators set face = x.face where person = x.id and face = p;
  delete from public.profiles where id = p;
end $$;

-- A template carries the profile it was made with. The creator badge and its name belong to the profile that applied.
create or replace function private.template_face() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select x.face, x.name into p from public.people x where x.id = new.creator; new.face := p.face;
  if auth.uid() is not null and p.face is not null and not exists (select 1 from public.creators c where c.person = new.creator and c.status = 'approved' and c.face = p.face) then new.creator_name := p.name; end if;
  return new;
end $$;
do $$ declare last text; begin
  select max(g.tgname) into last from pg_trigger g where g.tgrelid = 'public.templates'::regclass and not g.tgisinternal and g.tgname >= 'zz'; if last is not null then raise exception 'a trigger would run after the profile is set'; end if;
end $$;
create trigger zz_template_face before insert on public.templates for each row execute function private.template_face();
create or replace function private.creator_face() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.face := (select x.face from public.people x where x.id = new.person); return new; end $$;
create trigger creators_face before insert on public.creators for each row execute function private.creator_face();

-- A creator's page is the page of one profile. `handle` is a username, an account, or a template made by it.
create or replace function public.creator_page(handle text) returns jsonb language sql stable security definer set search_path = '' as $$
  with h as (select lower(trim(leading '@' from coalesce(handle, ''))) as k),
  w as (
    select p.id, p.face, 1 as n from public.people p, h where p.username = h.k
    union all select f.person, f.id, 2 from public.profiles f, h where f.username = h.k
    union all select t.creator, t.face, 3 from public.templates t, h where h.k ~ '^t:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and t.id = substr(h.k, 3)::uuid and not t.hidden
    union all select p.id, p.face, 4 from public.people p, h where p.id::text = h.k
    order by n limit 1)
  select jsonb_build_object('person', p.id, 'name', coalesce(c.name, f.name, p.name), 'username', coalesce(f.username, p.username), 'about', coalesce(c.about, ''), 'links', coalesce(c.links, ''), 'since', c.created_at, 'creator', c.person is not null, 'supporter', p.supporter is not null,
    'uses', coalesce((select sum(t.uses) from public.templates t where t.creator = p.id and t.face is not distinct from w.face and not t.hidden), 0),
    'templates', coalesce((select jsonb_agg(x order by x.uses desc, x.created_at desc) from (
      select t.id, t.name, t.creator, t.creator_name, t.about, t.tags, t.thumb, t.preview, t.slots, t.w, t.h, t.dur, t.uses, t.remixes, t.remix_name, t.remix_by, t.remix_of, t.created_at
      from public.templates t where t.creator = p.id and t.face is not distinct from w.face and not t.hidden order by t.uses desc, t.created_at desc limit 60) x), '[]'::jsonb))
  from w join public.people p on p.id = w.id left join public.profiles f on f.id = w.face
  left join public.creators c on c.person = p.id and c.status = 'approved' and c.face is not distinct from w.face
  where c.person is not null or exists (select 1 from public.templates t where t.creator = p.id and t.face is not distinct from w.face and not t.hidden)
$$;
create or replace function public.top_creators() returns jsonb language sql stable security definer set search_path = '' as $$
  with u as (select t.creator, t.face, t.id, count(*) filter (where x.at > now() - interval '30 days') as month, count(*) as total
    from public.templates t join public.template_uses x on x.template = t.id and x.person <> t.creator where not t.hidden group by t.creator, t.face, t.id),
  s as (select u.creator, u.face, sum(u.month)::int as month, sum(u.total)::int as total, (array_agg(u.id order by u.month desc, u.total desc))[1] as best from u group by u.creator, u.face)
  select coalesce(jsonb_agg(jsonb_build_object('person', p.id, 'name', coalesce(c.name, f.name, p.name), 'username', coalesce(f.username, p.username), 'month', s.month, 'total', s.total, 'best', jsonb_build_object('id', b.id, 'name', b.name, 'thumb', b.thumb)) order by s.month desc, s.total desc, coalesce(c.name, f.name, p.name)), '[]'::jsonb)
  from (select * from s order by month desc, total desc limit 50) s join public.people p on p.id = s.creator left join public.profiles f on f.id = s.face
  left join public.creators c on c.person = p.id and c.status = 'approved' and c.face is not distinct from s.face join public.templates b on b.id = s.best
$$;
revoke all on function private.username_free(text, uuid), private.free_username(text), private.keep_profile(), private.template_face(), private.creator_face() from public;
revoke all on function public.my_profiles(), public.use_profile(uuid), public.add_profile(text, text), public.drop_profile(uuid) from public, anon;
grant execute on function public.my_profiles(), public.use_profile(uuid), public.add_profile(text, text), public.drop_profile(uuid) to authenticated;
