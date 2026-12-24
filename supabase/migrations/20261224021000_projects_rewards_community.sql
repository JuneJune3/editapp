-- ---- Your projects on every device. The edit itself is kept, never the clips. -------------------
create table public.projects (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (char_length(id) between 2 and 60),
  name text not null default 'Untitled' check (char_length(name) <= 200),
  doc jsonb not null,
  thumb text check (thumb is null or char_length(thumb) < 80000),
  w int, h int, dur real,
  device text not null default '' check (char_length(device) <= 60),
  rev bigint not null default 1,
  saved_at timestamptz not null default now(),
  gone_at timestamptz,   -- deleted: kept for 30 days so it can be brought back
  primary key (owner, id)
);
create index projects_list on public.projects (owner, saved_at desc);
alter table public.projects enable row level security;
create policy projects_read on public.projects for select to authenticated using (owner = (select auth.uid()));
revoke all on public.projects from anon, authenticated;
grant select on public.projects to authenticated;

-- Save, but only over the version this device last saw. Otherwise it says so, and nothing is lost.
create or replace function public.save_project(pid text, pname text, pdoc jsonb, pthumb text, pw int, ph int, pdur real, pdevice text, base bigint)
returns table (rev bigint, clash boolean) language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cur bigint;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if octet_length(pdoc::text) > 4000000 then raise exception 'This project is too big to keep in your account.'; end if;
  delete from public.projects p where p.owner = me and p.gone_at < now() - interval '30 days';
  select p.rev into cur from public.projects p where p.owner = me and p.id = pid for update;
  if not found then
    if (select count(*) from public.projects p where p.owner = me) >= 300 then raise exception 'Your account is full (300 projects). Delete some old ones.'; end if;
    insert into public.projects (owner, id, name, doc, thumb, w, h, dur, device) values (me, pid, left(coalesce(pname, 'Untitled'), 200), pdoc, pthumb, pw, ph, pdur, left(coalesce(pdevice, ''), 60));
    return query select 1::bigint, false; return;
  end if;
  if base is not null and base <> cur then return query select cur, true; return; end if;
  update public.projects p set name = left(coalesce(pname, 'Untitled'), 200), doc = pdoc, thumb = coalesce(pthumb, p.thumb), w = pw, h = ph, dur = pdur,
    device = left(coalesce(pdevice, ''), 60), rev = cur + 1, saved_at = now(), gone_at = null where p.owner = me and p.id = pid;
  return query select cur + 1, false;
end $$;
create or replace function public.drop_project(pid text, back boolean default false) returns void language sql security definer set search_path = '' as $$
  update public.projects set gone_at = case when back then null else now() end, rev = rev + 1, saved_at = now() where owner = auth.uid() and id = pid
$$;

-- ---- Rewards: inviting a friend, and the optional ending ---------------------------------------
create or replace function public.use_invite(c text) returns int language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); host uuid; young boolean;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select id into host from public.people where invite = lower(trim(c));
  if host is null then raise exception 'That invite doesn’t exist.'; end if;
  if host = me then raise exception 'That’s your own invite.'; end if;
  select created_at > now() - interval '7 days' into young from auth.users where id = me;
  if not coalesce(young, false) then raise exception 'Invites are for new accounts.'; end if;
  update public.people set invited_by = host where id = me and invited_by is null;
  if not found then raise exception 'You already used an invite.'; end if;
  perform private.refill(me); perform private.refill(host);
  update public.credits set earned = earned + 20 where person = me;
  if (select count(*) from public.people where invited_by = host) <= 25 then update public.credits set earned = earned + 20 where person = host; end if;
  return 20;
end $$;
alter table public.credits add column if not exists ending_day date;
create or replace function public.claim_ending() returns int language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return 0; end if;
  perform private.refill(auth.uid());
  update public.credits set earned = earned + 3, ending_day = current_date where person = auth.uid() and (ending_day is null or ending_day < current_date);
  return case when found then 3 else 0 end;
end $$;

-- ---- Templates: remixes, with credit to the original; and hiding reported ones -----------------
alter table public.templates
  add column if not exists remix_of uuid references public.templates on delete set null,
  add column if not exists remix_name text,
  add column if not exists remix_by text,
  add column if not exists remixes int not null default 0,
  add column if not exists hidden boolean not null default false;
create index if not exists templates_remix_of on public.templates (remix_of);
grant select (remix_of, remix_name, remix_by, remixes) on public.templates to anon, authenticated;
-- the rules below ask "is this the owner?" for everyone, signed in or not (it says no to people who aren't)
grant execute on function public.is_admin() to anon;
drop policy if exists templates_read on public.templates;
create policy templates_read on public.templates for select using (not hidden or creator = (select auth.uid()) or (select public.is_admin()));
drop policy if exists templates_publish on public.templates;
create policy templates_publish on public.templates for insert to authenticated with check (
  creator = (select auth.uid()) and uses = 0 and remixes = 0 and not hidden
  and exists (select 1 from public.creators c where c.person = (select auth.uid()) and c.status = 'approved'));
revoke update on public.templates from anon, authenticated;
-- The credit line comes from the original itself, not from whoever is sharing
create or replace function public.template_credit() returns trigger language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  new.remix_name := null; new.remix_by := null;
  if new.remix_of is not null then
    select t.id, t.name, t.creator_name into o from public.templates t where t.id = new.remix_of;
    if found then new.remix_name := o.name; new.remix_by := o.creator_name; update public.templates set remixes = remixes + 1 where id = o.id;
    else new.remix_of := null; end if;
  end if;
  return new;
end $$;
revoke all on function public.template_credit() from public, anon, authenticated;
create trigger templates_credit before insert on public.templates for each row execute function public.template_credit();
create or replace function public.use_template(t uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; c uuid; d jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to use templates'; end if;
  select doc into d from public.templates where id = t and (not hidden or creator = auth.uid());
  if d is null then raise exception 'That template isn’t there any more.'; end if;
  insert into public.template_uses (template, person) values (t, auth.uid()) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    update public.templates set uses = uses + 1 where id = t returning creator into c;
    if c is not null and c <> auth.uid() then
      perform private.refill(c);
      update public.credits set earned = earned + 2 where person = c;
    end if;
  end if;
  return d;
end $$;

-- A creator's public page. Only people who applied and were approved have one.
create or replace function public.creator_page(handle text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('person', p.id, 'name', c.name, 'username', p.username, 'about', c.about, 'links', c.links, 'since', c.created_at,
    'uses', coalesce((select sum(t.uses) from public.templates t where t.creator = p.id and not t.hidden), 0),
    'templates', coalesce((select jsonb_agg(x order by x.uses desc, x.created_at desc) from (
      select t.id, t.name, t.creator, t.creator_name, t.about, t.tags, t.thumb, t.preview, t.slots, t.w, t.h, t.dur, t.uses, t.remixes, t.remix_name, t.remix_by, t.remix_of, t.created_at
      from public.templates t where t.creator = p.id and not t.hidden order by t.uses desc, t.created_at desc limit 60) x), '[]'::jsonb))
  from public.people p join public.creators c on c.person = p.id and c.status = 'approved'
  where p.username = lower(trim(leading '@' from handle)) or p.id::text = handle
$$;
revoke all on function public.creator_page(text) from public;
grant execute on function public.creator_page(text) to anon, authenticated;

-- ---- The weekly edit challenge ------------------------------------------------------------------
create table private.themes (n int generated always as identity primary key, title text not null, about text not null);
insert into private.themes (title, about) values
  ('Winter', 'Cold air, warm lights.'),
  ('Rewind', 'Your year, told backwards.'),
  ('One color', 'Pick a color and let it take over the whole edit.'),
  ('Slow, then fast', 'Start calm, then hit hard when the beat drops.'),
  ('No effects', 'Cuts only. Make the timing do all the work.'),
  ('Hometown', 'Show the place you live like it’s a movie.'),
  ('Black and white', 'No color at all. Play with light and shadow.'),
  ('Fifteen seconds', 'A whole story in fifteen seconds or less.'),
  ('Loop it', 'The end should flow right back into the start.'),
  ('Food', 'Make us hungry.'),
  ('Text only', 'Words, motion and a song. No clips.'),
  ('Old school', 'Tape noise, light leaks, faded colors.'),
  ('Night', 'Everything after dark.'),
  ('In motion', 'Every shot has to move.'),
  ('One clip', 'A single clip, edited as many ways as you can.'),
  ('Glitch', 'Break it on purpose.'),
  ('Trailer', 'Turn an ordinary day into a movie trailer.'),
  ('Sports', 'The best moment, made to feel even bigger.'),
  ('Pets', 'The real stars of the show.'),
  ('Three beats', 'Build the whole edit around three big hits.'),
  ('Dream', 'Soft, strange and floating.'),
  ('Upside down', 'Turn, flip and mirror everything.'),
  ('School day', 'From the alarm to the last bell.'),
  ('Close up', 'Get closer than anyone else would.'),
  ('Rain', 'Wet streets, windows, umbrellas.'),
  ('Before and after', 'Show the change.');
create table public.challenges (
  id bigint generated always as identity primary key,
  week date not null unique,
  title text not null check (char_length(title) between 1 and 60),
  about text not null default '' check (char_length(about) <= 300),
  closed boolean not null default false
);
alter table public.challenges enable row level security;
create policy challenges_read on public.challenges for select using (true);
revoke insert, update, delete on public.challenges from anon, authenticated;

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  challenge bigint not null references public.challenges on delete cascade,
  person uuid not null default auth.uid() references auth.users on delete cascade,
  person_name text not null default '',
  title text not null default '' check (char_length(title) <= 60),
  video text not null check (char_length(video) < 400),
  thumb text check (thumb is null or char_length(thumb) < 400),
  w int, h int, dur real check (dur is null or dur <= 61),
  votes int not null default 0,
  status text not null default 'waiting' check (status in ('waiting', 'live', 'hidden')),
  place int,
  at timestamptz not null default now(),
  unique (challenge, person)
);
create index entries_top on public.entries (challenge, votes desc);
create index entries_person on public.entries (person);
alter table public.entries enable row level security;
create policy entries_read on public.entries for select using (status = 'live' or person = (select auth.uid()) or (select public.is_admin()));
create policy entries_drop on public.entries for delete to authenticated using (person = (select auth.uid()) or (select public.is_admin()));
create table public.votes (
  entry uuid not null references public.entries on delete cascade,
  person uuid not null references auth.users on delete cascade,
  at timestamptz not null default now(),
  primary key (entry, person)
);
create index votes_person on public.votes (person);
alter table public.votes enable row level security;
create policy votes_read on public.votes for select to authenticated using (person = (select auth.uid()));
revoke insert, update, delete on public.votes from anon, authenticated;

-- This week's challenge. Asking for it also starts a new week and pays last week's winners.
create or replace function public.this_challenge() returns public.challenges language plpgsql security definer set search_path = '' as $$
declare w date := date_trunc('week', now() at time zone 'utc')::date; r public.challenges; c record; e record; prize int[] := array[50, 30, 15]; n int;
begin
  select * into r from public.challenges where week = w;
  if not found then
    select count(*) into n from private.themes;
    insert into public.challenges (week, title, about)
      select w, t.title, t.about from (select title, about, row_number() over (order by themes.n) - 1 as k from private.themes) t where t.k = ((w - date '2026-12-21') / 7) % n
      on conflict (week) do nothing;
    select * into r from public.challenges where week = w;
  end if;
  for c in select id from public.challenges where week < w and not closed order by week for update skip locked loop
    n := 0;
    for e in select id, person from public.entries where challenge = c.id and status = 'live' and votes > 0 order by votes desc, at limit 3 loop
      n := n + 1;
      update public.entries set place = n where id = e.id;
      perform private.refill(e.person);
      update public.credits set earned = earned + prize[n] where person = e.person;
    end loop;
    update public.challenges set closed = true where id = c.id;
  end loop;
  return r;
end $$;
-- Entering: one video a week. It shows up once the app owner has looked at it.
create or replace function public.entry_checks() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.challenges;
begin
  select * into c from public.challenges where id = new.challenge;
  if not found or c.closed or c.week <> date_trunc('week', now() at time zone 'utc')::date then raise exception 'That challenge is over.'; end if;
  new.person := auth.uid(); new.votes := 0; new.place := null; new.at := now();
  new.status := case when public.is_admin() then 'live' else 'waiting' end;
  new.person_name := coalesce((select left(p.name, 60) from public.people p where p.id = new.person), 'Editor');
  return new;
end $$;
revoke all on function public.entry_checks() from public, anon, authenticated;
create trigger entries_checks before insert on public.entries for each row execute function public.entry_checks();
create policy entries_enter on public.entries for insert to authenticated with check (person = (select auth.uid()));
revoke all on public.entries from anon, authenticated;
grant select on public.entries to anon, authenticated;
grant delete on public.entries to authenticated;
grant insert (id, challenge, title, video, thumb, w, h, dur) on public.entries to authenticated;

create or replace function public.vote_entry(e uuid) returns table (votes int, mine boolean) language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); x record; got boolean; total int;
begin
  if me is null then raise exception 'Sign in to vote.'; end if;
  select n.id, n.person, n.status, c.closed, c.week into x from public.entries n join public.challenges c on c.id = n.challenge where n.id = e;
  if not found or x.status <> 'live' then raise exception 'That entry isn’t there any more.'; end if;
  if x.closed or x.week <> date_trunc('week', now() at time zone 'utc')::date then raise exception 'Voting is over for that week.'; end if;
  if x.person = me then raise exception 'You can’t vote for your own.'; end if;
  delete from public.votes v where v.entry = e and v.person = me;
  got := not found;
  if got then insert into public.votes (entry, person) values (e, me); end if;
  update public.entries n set votes = (select count(*) from public.votes v where v.entry = e) where n.id = e returning n.votes into total;
  return query select total, got;
end $$;
create or replace function public.review_entry(e uuid, ok boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  update public.entries set status = case when ok then 'live' else 'hidden' end where id = e;
end $$;
create or replace function public.set_theme(t text, a text, next boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare w date := date_trunc('week', now() at time zone 'utc')::date + case when next then 7 else 0 end;
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  insert into public.challenges (week, title, about) values (w, left(trim(t), 60), left(trim(coalesce(a, '')), 300))
  on conflict (week) do update set title = excluded.title, about = excluded.about;
end $$;

-- ---- Reports. Three different people reporting something hides it until the owner has looked. ---
create table public.reports (
  id bigint generated always as identity primary key,
  person uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('template', 'entry', 'person')),
  target uuid not null,
  why text not null default '' check (char_length(why) <= 500),
  at timestamptz not null default now(),
  done boolean not null default false,
  unique (person, kind, target)
);
create index reports_target on public.reports (kind, target) where not done;
alter table public.reports enable row level security;
create policy reports_make on public.reports for insert to authenticated with check (person = (select auth.uid()) and not done);
create policy reports_read on public.reports for select to authenticated using ((select public.is_admin()));
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
grant insert (kind, target, why) on public.reports to authenticated;
create or replace function public.report_hides() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.reports where kind = new.kind and target = new.target and not done) >= 3 then
    if new.kind = 'template' then update public.templates set hidden = true where id = new.target;
    elsif new.kind = 'entry' then update public.entries set status = 'hidden' where id = new.target; end if;
  end if;
  return new;
end $$;
revoke all on function public.report_hides() from public, anon, authenticated;
create trigger reports_hide after insert on public.reports for each row execute function public.report_hides();
-- What's waiting for the owner, in one list
create or replace function public.owner_inbox() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'creators', coalesce((select jsonb_agg(c order by c.created_at) from public.creators c where c.status = 'pending'), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(e order by e.at) from public.entries e where e.status = 'waiting'), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(r order by r.n desc) from (
      select x.kind, x.target, count(*) as n, string_agg(nullif(x.why, ''), ' / ') as why,
        coalesce((select t.name || ' by ' || t.creator_name from public.templates t where x.kind = 'template' and t.id = x.target),
                 (select e.title || ' by ' || e.person_name from public.entries e where x.kind = 'entry' and e.id = x.target),
                 (select p.name || ' (@' || p.username || ')' from public.people p where x.kind = 'person' and p.id = x.target), 'Already removed') as name
      from public.reports x where not x.done group by x.kind, x.target) r), '[]'::jsonb)) end
$$;
create or replace function public.settle_report(k text, t uuid, hide boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  if k = 'template' then update public.templates set hidden = hide where id = t;
  elsif k = 'entry' then update public.entries set status = case when hide then 'hidden' else 'live' end where id = t; end if;
  update public.reports set done = true where kind = k and target = t;
end $$;

-- ---- Leaving: everything tied to the account goes with it ---------------------------------------
create or replace function public.delete_me() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from auth.users where id = auth.uid();
end $$;

do $$ declare f text; begin
  foreach f in array array['save_project(text, text, jsonb, text, int, int, real, text, bigint)', 'drop_project(text, boolean)', 'use_invite(text)', 'claim_ending()', 'vote_entry(uuid)', 'review_entry(uuid, boolean)', 'set_theme(text, text, boolean)', 'owner_inbox()', 'settle_report(text, uuid, boolean)', 'delete_me()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.this_challenge() from public;
grant execute on function public.this_challenge() to anon, authenticated;

-- ---- Files: challenge videos, one per person per week, plus seeing and removing your own --------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entries', 'entries', true, 8388608, array['video/mp4', 'image/jpeg']) on conflict (id) do nothing;
create policy entries_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'entries' and name in (select (select auth.uid())::text || '/' || c.id || x.ext from public.challenges c, (values ('.mp4'), ('.jpg')) x(ext) where c.week = date_trunc('week', now() at time zone 'utc')::date));
create policy own_files_see on storage.objects for select to authenticated using (
  bucket_id in ('templates', 'entries') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy entries_unload on storage.objects for delete to authenticated using (
  bucket_id = 'entries' and (storage.foldername(name))[1] = (select auth.uid())::text);
