-- ---- Clip battles: two friends, one theme, their friends decide ----------------------------------
create table public.battles (
  id uuid primary key default gen_random_uuid(),
  a uuid not null references auth.users on delete cascade,   -- who asked
  b uuid not null references auth.users on delete cascade,
  theme text not null default '' check (char_length(theme) <= 60),
  a_in timestamptz, b_in timestamptz,                        -- when each clip came in; voting starts with the second
  a_clip jsonb, b_clip jsonb,                                -- title, w, h, dur
  a_votes int not null default 0, b_votes int not null default 0,
  made timestamptz not null default now(),
  ends timestamptz,
  hidden boolean not null default false,
  check (a <> b)
);
create index battles_a on public.battles (a, made desc);
create index battles_b on public.battles (b, made desc);
alter table public.battles enable row level security;       -- no policies: everything goes through the functions below
revoke all on public.battles from anon, authenticated;
create table public.battle_votes (
  battle uuid not null references public.battles on delete cascade,
  person uuid not null references auth.users on delete cascade,
  side text not null check (side in ('a', 'b')),
  at timestamptz not null default now(),
  primary key (battle, person)
);
create index battle_votes_person on public.battle_votes (person);
alter table public.battle_votes enable row level security;
revoke all on public.battle_votes from anon, authenticated;

alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('template', 'entry', 'person', 'battle'));

create or replace function private.friends(p uuid, q uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friends f where f.status = 'friends' and least(f.a, f.b) = least(p, q) and greatest(f.a, f.b) = greatest(p, q))
$$;
create or replace function private.apart(p uuid, q uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks k where (k.person = p and k.blocked = q) or (k.person = q and k.blocked = p))
$$;
-- Who may watch: the two of them, and once both clips are in, friends of either. Nobody who blocked or was blocked, and nobody who reported it.
create or replace function private.sees_battle(x public.battles, me uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select me is not null and (
    (me = x.a) or (me = x.b and x.a_in is not null)
    or (x.b_in is not null and not x.hidden and (private.friends(me, x.a) or private.friends(me, x.b)) and not private.apart(me, x.a) and not private.apart(me, x.b)
        and not exists (select 1 from public.reports r where r.kind = 'battle' and r.target = x.id and r.person = me))
    or (public.is_admin() and exists (select 1 from public.reports r where r.kind = 'battle' and r.target = x.id and not r.done)))
$$;

create or replace function public.start_battle(friend uuid, about text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.friends(me, friend) then raise exception 'You can only battle your friends.'; end if;
  -- one that never got its clip is thrown away
  delete from public.battles where a = me and a_in is null and (b = friend or made < now() - interval '1 hour');
  if exists (select 1 from public.battles x where least(x.a, x.b) = least(me, friend) and greatest(x.a, x.b) = greatest(me, friend) and (x.ends is null or x.ends > now()) and x.made > now() - interval '7 days') then raise exception 'You two already have a battle going.'; end if;
  if (select count(*) from public.battles x where x.a = me and x.made > now() - interval '7 days' and (x.ends is null or x.ends > now())) >= 5 then raise exception 'You have 5 battles going. Finish one first.'; end if;
  insert into public.battles (a, b, theme) values (me, friend, left(trim(coalesce(about, '')), 60)) returning id into n;
  return n;
end $$;
-- The clip has been uploaded: it's in. The second one starts two days of voting.
create or replace function public.enter_battle(battle uuid, title text, w int, h int, dur real) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); x public.battles; c jsonb := jsonb_build_object('title', left(trim(coalesce(enter_battle.title, '')), 60), 'w', greatest(1, least(coalesce(enter_battle.w, 9), 8000)), 'h', greatest(1, least(coalesce(enter_battle.h, 16), 8000)), 'dur', greatest(0, least(coalesce(enter_battle.dur, 0), 60)));
begin
  select * into x from public.battles where id = battle and me in (a, b) for update;
  if not found then raise exception 'That battle isn’t there any more.'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'battles' and o.name = battle::text || '/' || me::text || '.mp4') then raise exception 'The video didn’t arrive. Try again.'; end if;
  if x.a = me and x.a_in is null then update public.battles set a_in = now(), a_clip = c where id = battle;
  elsif x.b = me and x.a_in is not null and x.b_in is null then
    if x.made < now() - interval '7 days' then raise exception 'This one has run out. Start a new battle.'; end if;
    update public.battles set b_in = now(), b_clip = c, ends = now() + interval '48 hours' where id = battle;
  else raise exception 'Your clip is already in.'; end if;
end $$;
-- Vote, change it, or take it back with null
create or replace function public.vote_battle(battle uuid, pick text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); x public.battles;
begin
  if pick is not null and pick not in ('a', 'b') then raise exception 'Pick one of the two.'; end if;
  select * into x from public.battles where id = battle for update;
  if not found or not private.sees_battle(x, me) then raise exception 'That battle isn’t there any more.'; end if;
  if me in (x.a, x.b) then raise exception 'You can’t vote in your own battle.'; end if;
  if x.b_in is null or x.ends <= now() then raise exception 'Voting is over.'; end if;
  if not (private.friends(me, x.a) or private.friends(me, x.b)) then raise exception 'Only their friends can vote.'; end if;
  if pick is null then delete from public.battle_votes v where v.battle = x.id and v.person = me;
  else insert into public.battle_votes (battle, person, side) values (x.id, me, pick) on conflict on constraint battle_votes_pkey do update set side = excluded.side, at = now(); end if;
  update public.battles b set a_votes = (select count(*) from public.battle_votes v where v.battle = x.id and v.side = 'a'), b_votes = (select count(*) from public.battle_votes v where v.battle = x.id and v.side = 'b') where b.id = x.id;
end $$;
-- Say no, call it off, or take it down. Either of the two can, at any time.
create or replace function public.drop_battle(battle uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.battles where id = battle and auth.uid() in (a, b)
$$;
-- Everything I may see from the last two weeks. While it runs, only the two of them and people who voted see the score.
create or replace function public.my_battles() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'wins', (select count(*) from public.battles x where not x.hidden and x.ends <= now() and ((x.a = auth.uid() and x.a_votes > x.b_votes) or (x.b = auth.uid() and x.b_votes > x.a_votes))),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'theme', x.theme, 'made', x.made, 'ends', x.ends, 'hidden', x.hidden,
        'a', jsonb_build_object('id', x.a, 'name', p.name, 'username', p.username, 'clip', x.a_clip), 'b', jsonb_build_object('id', x.b, 'name', q.name, 'username', q.username, 'clip', x.b_clip),
        'mine', (select v.side from public.battle_votes v where v.battle = x.id and v.person = auth.uid()),
        'votes', case when x.ends <= now() or auth.uid() in (x.a, x.b) or exists (select 1 from public.battle_votes v where v.battle = x.id and v.person = auth.uid()) then jsonb_build_array(x.a_votes, x.b_votes) end) order by x.made desc)
      from (select * from public.battles y where y.a_in is not null and y.made > now() - interval '14 days' and private.sees_battle(y, auth.uid()) order by y.made desc limit 60) x
      join public.people p on p.id = x.a join public.people q on q.id = x.b), '[]'::jsonb))
$$;
-- My own videos that nobody needs any more, so the app can take them away. Or all of mine, when I'm leaving.
create or replace function public.old_battle_files(everything boolean default false) returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o where o.bucket_id = 'battles' and split_part(o.name, '/', 2) in (auth.uid()::text || '.mp4', auth.uid()::text || '.jpg')
    and (everything or not exists (select 1 from public.battles x where x.id::text = split_part(o.name, '/', 1) and x.made > now() - interval '14 days')) limit 500
$$;

-- Files: only the two of them add theirs, only while it's their turn, and only people who may watch can read them
create or replace function public.battle_file(n text, putting boolean) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare x public.battles; me uuid := auth.uid(); who text := split_part(n, '/', 2);
begin
  if me is null or n !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|jpg)$' then return false; end if;
  select * into x from public.battles where id = split_part(n, '/', 1)::uuid;
  if not found then return false; end if;
  if putting then return split_part(who, '.', 1) = me::text and ((x.a = me and x.a_in is null) or (x.b = me and x.a_in is not null and x.b_in is null and x.made > now() - interval '7 days')); end if;
  if split_part(who, '.', 1) = me::text then return true; end if;
  -- the one who's asked can see the other clip only after sending their own
  if me = x.b and x.b_in is null then return false; end if;
  return private.sees_battle(x, me);
end $$;
revoke all on function public.battle_file(text, boolean) from public, anon;
grant execute on function public.battle_file(text, boolean) to authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('battles', 'battles', false, 6291456, array['video/mp4', 'image/jpeg']) on conflict (id) do nothing;
create policy battles_put on storage.objects for insert to authenticated with check (bucket_id = 'battles' and public.battle_file(name, true));
create policy battles_see on storage.objects for select to authenticated using (bucket_id = 'battles' and (split_part(split_part(name, '/', 2), '.', 1) = (select auth.uid())::text or public.battle_file(name, false)));
create policy battles_unload on storage.objects for delete to authenticated using (bucket_id = 'battles' and split_part(split_part(name, '/', 2), '.', 1) = (select auth.uid())::text);

-- Blocking someone also ends what you two had going
create or replace function public.block_person(p uuid, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p = auth.uid() then return; end if;
  if yes then
    insert into public.blocks (person, blocked) values (auth.uid(), p) on conflict do nothing;
    delete from public.friends where (a = auth.uid() and b = p) or (a = p and b = auth.uid());
    delete from public.battles where (a = auth.uid() and b = p) or (a = p and b = auth.uid());
  else delete from public.blocks where person = auth.uid() and blocked = p; end if;
end $$;

-- Reports cover battles too
create or replace function public.report_hides() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.reports where kind = new.kind and target = new.target and not done) >= 3 then
    if new.kind = 'template' then update public.templates set hidden = true where id = new.target;
    elsif new.kind = 'entry' then update public.entries set status = 'hidden' where id = new.target;
    elsif new.kind = 'battle' then update public.battles set hidden = true where id = new.target; end if;
  end if;
  return new;
end $$;
create or replace function public.owner_inbox() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'creators', coalesce((select jsonb_agg(c order by c.created_at) from public.creators c where c.status = 'pending'), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(e order by e.at) from public.entries e where e.status = 'waiting'), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(r order by r.n desc) from (
      select x.kind, x.target, count(*) as n, string_agg(nullif(x.why, ''), ' / ') as why,
        coalesce((select t.name || ' by ' || t.creator_name from public.templates t where x.kind = 'template' and t.id = x.target),
                 (select e.title || ' by ' || e.person_name from public.entries e where x.kind = 'entry' and e.id = x.target),
                 (select p.name || ' (@' || p.username || ')' from public.people p where x.kind = 'person' and p.id = x.target),
                 (select p.name || ' against ' || q.name from public.battles b join public.people p on p.id = b.a join public.people q on q.id = b.b where x.kind = 'battle' and b.id = x.target), 'Already removed') as name
      from public.reports x where not x.done group by x.kind, x.target) r), '[]'::jsonb)) end
$$;
create or replace function public.settle_report(k text, t uuid, hide boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  if k = 'template' then update public.templates set hidden = hide where id = t;
  elsif k = 'entry' then update public.entries set status = case when hide then 'hidden' else 'live' end where id = t;
  elsif k = 'battle' then update public.battles set hidden = hide where id = t; end if;
  update public.reports set done = true where kind = k and target = t;
end $$;

-- ---- The creators people use most. Your own use of your own template doesn't count. ----------------
create index if not exists template_uses_at on public.template_uses (at desc);
create or replace function public.top_creators() returns jsonb language sql stable security definer set search_path = '' as $$
  with u as (select t.creator, t.id, count(*) filter (where x.at > now() - interval '30 days') as month, count(*) as total
    from public.templates t join public.template_uses x on x.template = t.id and x.person <> t.creator where not t.hidden group by t.creator, t.id),
  s as (select u.creator, sum(u.month)::int as month, sum(u.total)::int as total, (array_agg(u.id order by u.month desc, u.total desc))[1] as best from u group by u.creator)
  select coalesce(jsonb_agg(jsonb_build_object('person', p.id, 'name', c.name, 'username', p.username, 'month', s.month, 'total', s.total, 'best', jsonb_build_object('id', b.id, 'name', b.name, 'thumb', b.thumb)) order by s.month desc, s.total desc, c.name), '[]'::jsonb)
  from (select * from s order by month desc, total desc limit 50) s join public.people p on p.id = s.creator join public.creators c on c.person = p.id and c.status = 'approved' join public.templates b on b.id = s.best
$$;
revoke all on function public.top_creators() from public;
grant execute on function public.top_creators() to anon, authenticated;

do $$ declare f text; begin
  foreach f in array array['start_battle(uuid, text)', 'enter_battle(uuid, text, int, int, real)', 'vote_battle(uuid, text)', 'drop_battle(uuid)', 'my_battles()', 'old_battle_files(boolean)', 'block_person(uuid, boolean)', 'owner_inbox()', 'settle_report(text, uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.report_hides() from public, anon, authenticated;
