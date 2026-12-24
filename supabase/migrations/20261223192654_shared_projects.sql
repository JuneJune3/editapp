-- People: the public part of an account, so co-editors can see who is editing.
create table public.people (
  id uuid primary key references auth.users on delete cascade,
  name text not null default 'Editor',
  avatar text,
  seen_at timestamptz not null default now()
);
alter table public.people enable row level security;

-- A shared project. doc holds the project itself; co-editors add their own clip files.
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Untitled',
  owner uuid not null references auth.users on delete cascade,
  code text not null unique,
  doc jsonb not null,
  rev bigint not null default 0,
  made_at timestamptz not null default now(),
  saved_at timestamptz not null default now()
);
alter table public.rooms enable row level security;
create index rooms_owner_idx on public.rooms (owner);

-- Who is in a shared project. Up to 5, counting the owner.
create table public.members (
  room uuid not null references public.rooms on delete cascade,
  person uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room, person)
);
alter table public.members enable row level security;
create index members_person_idx on public.members (person);

-- Chat inside a shared project.
create table public.notes (
  id bigint generated always as identity primary key,
  room uuid not null references public.rooms on delete cascade,
  person uuid not null references auth.users on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  at timestamptz not null default now()
);
alter table public.notes enable row level security;
create index notes_room_idx on public.notes (room, id desc);

-- Membership check used by the rules below. Security definer, so the rules
-- can read members without turning back on themselves.
create function public.in_room(r uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.members where room = r and person = auth.uid())
$$;

-- Keep a room to 5 people.
create function public.cap_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.members where room = new.room) >= 5 then
    raise exception 'This project is full. A project can have 5 people.';
  end if;
  return new;
end $$;
create trigger members_cap before insert on public.members
  for each row execute function public.cap_members();

-- The owner joins their own room.
create function public.owner_joins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (room, person) values (new.id, new.owner);
  return new;
end $$;
create trigger rooms_owner_joins after insert on public.rooms
  for each row execute function public.owner_joins();

-- A new account gets a people row from whatever Google or Discord sent.
create function public.on_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.people (id, name, avatar) values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''),
             nullif(new.raw_user_meta_data->>'user_name', ''), split_part(coalesce(new.email, 'Editor'), '@', 1)),
    nullif(new.raw_user_meta_data->>'avatar_url', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger auth_user_made after insert on auth.users
  for each row execute function public.on_new_user();

-- ---- rules ------------------------------------------------------------
-- You can read anyone you share a project with, and change only yourself.
create policy people_read on public.people for select to authenticated
  using (id = auth.uid() or exists (
    select 1 from public.members m where m.person = people.id and public.in_room(m.room)));
create policy people_write on public.people for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy people_make on public.people for insert to authenticated
  with check (id = auth.uid());

-- Only people in a project can see or change it.
create policy rooms_read on public.rooms for select to authenticated using (public.in_room(id));
create policy rooms_make on public.rooms for insert to authenticated with check (owner = auth.uid());
create policy rooms_write on public.rooms for update to authenticated
  using (public.in_room(id)) with check (public.in_room(id));
create policy rooms_drop on public.rooms for delete to authenticated using (owner = auth.uid());

create policy members_read on public.members for select to authenticated using (public.in_room(room));
-- You can let yourself out, and an owner can remove anyone.
create policy members_drop on public.members for delete to authenticated
  using (person = auth.uid() or exists (select 1 from public.rooms r where r.id = room and r.owner = auth.uid()));

create policy notes_read on public.notes for select to authenticated using (public.in_room(room));
create policy notes_make on public.notes for insert to authenticated
  with check (person = auth.uid() and public.in_room(room));

-- Joining by invite code, which needs to read a room you are not in yet.
create function public.join_room(invite text)
returns table (id uuid, name text)
language plpgsql security definer set search_path = public as $$
declare r public.rooms%rowtype;
begin
  select * into r from public.rooms where code = upper(trim(invite));
  if not found then raise exception 'No project has that code.'; end if;
  insert into public.members (room, person) values (r.id, auth.uid()) on conflict do nothing;
  return query select r.id, r.name;
end $$;
revoke all on function public.join_room(text) from public;
grant execute on function public.join_room(text) to authenticated;
