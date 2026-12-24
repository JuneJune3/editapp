-- ---- People: a username to be found by, a short bio, and who may reach you ------------------
alter table public.people
  add column if not exists username text,
  add column if not exists bio text not null default '',
  add column if not exists reach text not null default 'friends',
  add column if not exists made_at timestamptz not null default now(),
  add column if not exists invite text,
  add column if not exists invited_by uuid references auth.users on delete set null,
  add column if not exists mine uuid not null default gen_random_uuid();   -- a private word your own devices use to find each other
alter table public.people
  add constraint people_username_ok check (username is null or (username ~ '^[a-z0-9_]{3,20}$'
    and username not in ('admin', 'administrator', 'editapp', 'official', 'support', 'staff', 'mod', 'moderator', 'help', 'system', 'owner'))),
  add constraint people_bio_ok check (char_length(bio) <= 160),
  add constraint people_name_ok check (char_length(name) between 1 and 60) not valid,
  add constraint people_reach_ok check (reach in ('friends', 'nobody'));
create unique index if not exists people_username on public.people (username);
create unique index if not exists people_invite on public.people (invite);
create index if not exists people_invited_by on public.people (invited_by);

-- A free username made from someone's display name, like june or june482
create or replace function private.free_username(wanted text) returns text language plpgsql security definer set search_path = '' as $$
declare base text := left(regexp_replace(lower(coalesce(wanted, '')), '[^a-z0-9_]', '', 'g'), 14); u text;
begin
  if char_length(base) < 3 or base in ('admin', 'administrator', 'editapp', 'official', 'support', 'staff', 'mod', 'moderator', 'help', 'system', 'owner') then base := 'editor'; end if;
  u := base;
  while exists (select 1 from public.people where username = u) or u = 'editor' loop u := base || (100 + floor(random() * 99900))::int; end loop;
  return u;
end $$;
create or replace function private.free_invite() returns text language plpgsql security definer set search_path = '' as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; c text;
begin
  loop
    c := ''; for i in 1..8 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.people where invite = c);
  end loop;
  return c;
end $$;
update public.people p set made_at = u.created_at from auth.users u where u.id = p.id;
-- Everyone who already has an account gets both
do $$ declare r record; begin
  for r in select id, name from public.people where username is null or invite is null loop
    update public.people set username = coalesce(username, private.free_username(r.name)), invite = coalesce(invite, private.free_invite()) where id = r.id;
  end loop;
end $$;
create or replace function public.on_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  n := left(coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''),
       nullif(new.raw_user_meta_data->>'user_name', ''), split_part(coalesce(new.email, 'Editor'), '@', 1), 'Editor'), 60);
  insert into public.people (id, name, avatar, username, invite) values (new.id, n, nullif(new.raw_user_meta_data->>'avatar_url', ''), private.free_username(n), private.free_invite())
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.on_new_user() from public, anon, authenticated;

-- What others can see of you, and what you can change about yourself
revoke select, insert, update, delete on public.people from anon, authenticated;
grant select (id, name, avatar, username, bio, seen_at) on public.people to authenticated;
grant update (name, avatar, username, bio, reach, seen_at) on public.people to authenticated;
drop policy if exists people_make on public.people;

create or replace function public.my_profile() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'bio', p.bio, 'reach', p.reach, 'invite', p.invite, 'mine', p.mine,
    'joined', (select count(*) from public.people q where q.invited_by = p.id), 'invited', p.invited_by is not null, 'made_at', p.made_at)
  from public.people p where p.id = (select auth.uid())
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- ---- Friends ----------------------------------------------------------------------------------
create table public.friends (
  a uuid not null references auth.users on delete cascade,   -- who asked
  b uuid not null references auth.users on delete cascade,   -- who was asked
  status text not null default 'asked' check (status in ('asked', 'friends')),
  at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);
create unique index friends_pair on public.friends (least(a, b), greatest(a, b));
create index friends_b on public.friends (b);
alter table public.friends enable row level security;
create policy friends_read on public.friends for select to authenticated using ((select auth.uid()) in (a, b));
revoke insert, update, delete on public.friends from anon, authenticated;
revoke select on public.friends from anon;

create table public.blocks (
  person uuid not null references auth.users on delete cascade,
  blocked uuid not null references auth.users on delete cascade,
  at timestamptz not null default now(),
  primary key (person, blocked),
  check (person <> blocked)
);
create index blocks_blocked on public.blocks (blocked);
alter table public.blocks enable row level security;
create policy blocks_read on public.blocks for select to authenticated using (person = (select auth.uid()));
revoke insert, update, delete on public.blocks from anon, authenticated;
revoke select on public.blocks from anon;

create or replace function public.is_friend(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friends f where f.status = 'friends' and ((f.a = auth.uid() and f.b = p) or (f.b = auth.uid() and f.a = p)))
$$;
revoke all on function public.is_friend(uuid) from public, anon;
grant execute on function public.is_friend(uuid) to authenticated;

-- You can also see the name of anyone you have a friend request or friendship with
create or replace function public.knows(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friends f where (f.a = auth.uid() and f.b = p) or (f.b = auth.uid() and f.a = p))
$$;
revoke all on function public.knows(uuid) from public, anon;
grant execute on function public.knows(uuid) to authenticated;
drop policy if exists people_read on public.people;
create policy people_read on public.people for select to authenticated using (
  id = (select auth.uid())
  or exists (select 1 from public.members m where m.person = people.id and public.in_room(m.room))
  or public.knows(id));

-- Ask someone by their exact username. If they already asked you, you become friends.
create or replace function public.add_friend(who text) returns table (id uuid, name text, status text) language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.people; f public.friends; h text := lower(trim(leading '@' from trim(coalesce(who, ''))));
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select * into t from public.people p where p.username = h;
  if not found then raise exception 'Nobody has the username @%.', left(h, 20); end if;
  if t.id = me then raise exception 'That’s you.'; end if;
  if exists (select 1 from public.blocks k where k.person = me and k.blocked = t.id) then raise exception 'You blocked this person. Unblock them first.'; end if;
  select * into f from public.friends x where least(x.a, x.b) = least(me, t.id) and greatest(x.a, x.b) = greatest(me, t.id);
  if found then
    if f.status = 'asked' and f.b = me then update public.friends x set status = 'friends', at = now() where x.a = f.a and x.b = f.b; return query select t.id, t.name, 'friends'::text; return; end if;
    return query select t.id, t.name, f.status; return;
  end if;
  if (select count(*) from public.friends x where x.a = me and x.status = 'asked') >= 30 then raise exception 'You have 30 requests waiting for an answer already.'; end if;
  -- someone who blocked you, or takes no requests, never sees this one
  if t.reach = 'nobody' then raise exception '% isn’t taking friend requests.', t.name; end if;
  if not exists (select 1 from public.blocks k where k.person = t.id and k.blocked = me) then insert into public.friends (a, b) values (me, t.id); end if;
  return query select t.id, t.name, 'asked'::text;
end $$;
create or replace function public.answer_friend(p uuid, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if yes then update public.friends set status = 'friends', at = now() where a = p and b = auth.uid() and status = 'asked';
  else delete from public.friends where a = p and b = auth.uid() and status = 'asked'; end if;
end $$;
create or replace function public.drop_friend(p uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.friends where (a = auth.uid() and b = p) or (a = p and b = auth.uid())
$$;
create or replace function public.block_person(p uuid, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p = auth.uid() then return; end if;
  if yes then
    insert into public.blocks (person, blocked) values (auth.uid(), p) on conflict do nothing;
    delete from public.friends where (a = auth.uid() and b = p) or (a = p and b = auth.uid());
  else delete from public.blocks where person = auth.uid() and blocked = p; end if;
end $$;
create or replace function public.my_blocks() returns table (id uuid, name text, username text) language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.username from public.blocks k join public.people p on p.id = k.blocked where k.person = auth.uid() order by k.at desc
$$;

-- ---- Text messages between friends ------------------------------------------------------------
create table public.dms (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references auth.users on delete cascade,
  receiver uuid not null references auth.users on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  at timestamptz not null default now(),
  seen boolean not null default false
);
create index dms_pair on public.dms (least(sender, receiver), greatest(sender, receiver), id desc);
create index dms_unseen on public.dms (receiver, sender) where not seen;
create index dms_sender on public.dms (sender, at desc);
alter table public.dms enable row level security;
create policy dms_read on public.dms for select to authenticated using ((select auth.uid()) in (sender, receiver));
create policy dms_send on public.dms for insert to authenticated with check (sender = (select auth.uid()) and not seen and public.is_friend(receiver));
create policy dms_unsend on public.dms for delete to authenticated using (sender = (select auth.uid()));
revoke all on public.dms from anon, authenticated;
grant select, delete on public.dms to authenticated;
grant insert (receiver, body) on public.dms to authenticated;

create or replace function public.dm_pace() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.dms where sender = new.sender and at > now() - interval '1 minute') >= 40 then raise exception 'You’re sending messages very fast. Wait a moment.'; end if;
  return new;
end $$;
revoke all on function public.dm_pace() from public, anon, authenticated;
create trigger dms_pace before insert on public.dms for each row execute function public.dm_pace();

create or replace function public.seen_dms(p uuid) returns void language sql security definer set search_path = '' as $$
  update public.dms set seen = true where receiver = auth.uid() and sender = p and not seen
$$;

-- Everyone you know, newest conversation first, in one go
create or replace function public.my_people() returns table (id uuid, name text, username text, bio text, status text, seen_at timestamptz, last_body text, last_at timestamptz, last_mine boolean, unread int)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.username, p.bio,
    case when f.status = 'friends' then 'friends' when f.a = auth.uid() then 'sent' else 'asked' end,
    case when f.status = 'friends' then p.seen_at end,
    m.body, m.at, m.sender = auth.uid(),
    (select count(*)::int from public.dms u where u.receiver = auth.uid() and u.sender = p.id and not u.seen)
  from public.friends f
  join public.people p on p.id = case when f.a = auth.uid() then f.b else f.a end
  left join lateral (select d.body, d.at, d.sender from public.dms d where least(d.sender, d.receiver) = least(p.id, auth.uid()) and greatest(d.sender, d.receiver) = greatest(p.id, auth.uid()) order by d.id desc limit 1) m on true
  where auth.uid() in (f.a, f.b)
  order by coalesce(m.at, f.at) desc limit 300
$$;

-- ---- Voice calls between friends. The sound goes straight between the two devices; ------------
-- ---- this row only rings the other person and lets the two find each other.
create table public.calls (
  id uuid primary key default gen_random_uuid(),
  caller uuid not null default auth.uid() references auth.users on delete cascade,
  callee uuid not null references auth.users on delete cascade,
  state text not null default 'ringing' check (state in ('ringing', 'on', 'declined', 'missed', 'ended')),
  at timestamptz not null default now(),
  ended_at timestamptz
);
create index calls_callee on public.calls (callee, at desc);
create index calls_caller on public.calls (caller, at desc);
alter table public.calls enable row level security;
create policy calls_read on public.calls for select to authenticated using ((select auth.uid()) in (caller, callee));
create policy calls_ring on public.calls for insert to authenticated with check (caller = (select auth.uid()) and state = 'ringing' and public.is_friend(callee));
revoke all on public.calls from anon, authenticated;
grant select on public.calls to authenticated;
grant insert (callee) on public.calls to authenticated;
create or replace function public.call_pace() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.calls where caller = new.caller and at > now() - interval '1 minute') >= 6 then raise exception 'You’ve called a lot in the last minute. Wait a moment.'; end if;
  return new;
end $$;
revoke all on function public.call_pace() from public, anon, authenticated;
create trigger calls_pace before insert on public.calls for each row execute function public.call_pace();
-- The one who was called answers or declines; either can end it
create or replace function public.set_call(c uuid, s text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.calls;
begin
  select * into r from public.calls where id = c and auth.uid() in (caller, callee) for update;
  if not found then raise exception 'That call is over.'; end if;
  if s = 'on' and r.callee = auth.uid() and r.state = 'ringing' then update public.calls set state = 'on' where id = c;
  elsif s = 'declined' and r.callee = auth.uid() and r.state = 'ringing' then update public.calls set state = 'declined', ended_at = now() where id = c;
  elsif s = 'missed' and r.state = 'ringing' then update public.calls set state = 'missed', ended_at = now() where id = c;
  elsif s = 'ended' and r.state in ('ringing', 'on') then update public.calls set state = case when r.state = 'ringing' then 'missed' else 'ended' end, ended_at = now() where id = c;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['add_friend(text)', 'answer_friend(uuid, boolean)', 'drop_friend(uuid)', 'block_person(uuid, boolean)', 'my_blocks()', 'seen_dms(uuid)', 'my_people()', 'set_call(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
alter publication supabase_realtime add table public.dms, public.calls, public.friends;

-- Members can change what's in a shared project, but not who owns it or its code
revoke update on public.rooms from anon, authenticated;
grant update (name, doc, saved_at) on public.rooms to authenticated;
create or replace function public.room_rev() returns trigger language plpgsql set search_path = '' as $$ begin new.rev := old.rev + 1; return new; end $$;
revoke all on function public.room_rev() from public, anon, authenticated;
create trigger rooms_rev before update of doc on public.rooms for each row execute function public.room_rev();
