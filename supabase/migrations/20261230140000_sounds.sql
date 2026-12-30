-- Sounds people share: found by searching, used in edits and in templates. Only their own, or ones they may share.
create table public.sounds (
  id uuid primary key,
  person uuid not null references auth.users on delete cascade,
  face uuid references public.profiles on delete set null,   -- the profile it was shared with
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('song', 'beat', 'effect', 'voice')),
  tags text[] not null default '{}',
  dur real not null check (dur > 0 and dur <= 245),
  peaks smallint[] not null default '{}' check (cardinality(peaks) <= 80),
  uses int not null default 0,
  made_at timestamptz not null default now(),
  hidden boolean not null default false,
  flag text check (flag in ('words', 'link', 'before', 'reported', 'down')),
  seen boolean not null default false
);
create index sounds_top on public.sounds (uses desc, made_at desc) where not hidden;
create index sounds_new on public.sounds (made_at desc) where not hidden;
create index sounds_person on public.sounds (person, made_at desc);
create index sounds_face on public.sounds (face) where face is not null;
create table public.sound_uses (sound uuid not null references public.sounds on delete cascade, person uuid not null references auth.users on delete cascade, primary key (sound, person));
create index sound_uses_person on public.sound_uses (person);
alter table public.sounds enable row level security;
alter table public.sound_uses enable row level security;
revoke all on public.sounds, public.sound_uses from public, anon, authenticated;

create or replace function private.sound_row(x public.sounds) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'person', x.person, 'by', coalesce(f.name, p.name), 'username', coalesce(f.username, p.username), 'name', x.name, 'kind', x.kind, 'tags', x.tags, 'dur', x.dur, 'peaks', x.peaks, 'uses', x.uses, 'made_at', x.made_at,
    'hidden', x.hidden, 'flag', case when x.person = auth.uid() then x.flag end, 'file', (select v from private.config where k = 'files') || '/storage/v1/object/public/sounds/' || x.person || '/' || x.id || '.m4a')
  from public.people p left join public.profiles f on f.id = x.face where p.id = x.person
$$;
create or replace function public.find_sounds(q text default '', kinds text default '', sort text default 'top', mine boolean default false, skip int default 0) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select regexp_split_to_array(lower(trim(left(regexp_replace(coalesce(q, ''), '[%_\\]', ' ', 'g'), 80))), '\s+') as l)
  select coalesce(jsonb_agg(private.sound_row(r.s) order by r.n), '[]'::jsonb) from (
    select x as s, row_number() over (order by case when find_sounds.sort = 'new' or find_sounds.mine then 0 else x.uses end desc, x.made_at desc) as n from public.sounds x join public.people p on p.id = x.person left join public.profiles f on f.id = x.face cross join w
    where (case when find_sounds.mine then x.person = auth.uid() else not x.hidden and not private.apart(auth.uid(), x.person) end) and (coalesce(kinds, '') = '' or x.kind = kinds)
      -- every word has to be somewhere in the name, the tags, the kind or who made it
      and not exists (select 1 from unnest(w.l) as t(word) where t.word <> '' and position(t.word in lower(concat_ws(' ', x.name, array_to_string(x.tags, ' '), x.kind, coalesce(f.name, p.name), coalesce(f.username, p.username)))) = 0)
    order by n limit 40 offset greatest(0, least(coalesce(skip, 0), 2000))) r
$$;
/* One sound, to put in an edit. Counts once for each person. */
create or replace function public.use_sound(s uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x public.sounds; n int;
begin
  select * into x from public.sounds where id = s and (not hidden or person = auth.uid() or public.is_admin()); if not found then raise exception 'That sound isn’t there any more.'; end if;
  if auth.uid() is not null and auth.uid() <> x.person then
    insert into public.sound_uses (sound, person) values (s, auth.uid()) on conflict do nothing; get diagnostics n = row_count;
    if n > 0 then update public.sounds set uses = uses + 1 where id = s; end if;
  end if;
  return private.sound_row(x);
end $$;
/* Puts an uploaded file in the library. `mine`: they said it's theirs to share. */
create or replace function public.share_sound(id uuid, name text, kind text, tags text[], dur real, peaks smallint[], mine boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); x public.sounds; t text := trim(regexp_replace(coalesce(share_sound.name, ''), '[\x01-\x1f\x7f]', ' ', 'g')); g text[]; all_ text; n int; today int;
begin
  if me is null then raise exception 'Sign in to share sounds.'; end if;
  if mine is not true then raise exception 'Only share sounds you made or have permission to share.'; end if;
  if t = '' then raise exception 'Give it a name.'; end if;
  perform pg_advisory_xact_lock(hashtext('sound ' || me));
  select count(*), count(*) filter (where s.made_at > now() - interval '1 day') into n, today from public.sounds s where s.person = me;
  if today >= 10 then raise exception 'You’ve shared a lot today. Try again tomorrow.'; end if;
  if n >= 60 then raise exception 'You have % sounds up. Take one down first.', n; end if;
  if not exists (select 1 from storage.objects f where f.bucket_id = 'sounds' and f.name = me || '/' || share_sound.id || '.m4a') then raise exception 'The sound didn’t arrive. Try again.'; end if;
  select coalesce(array_agg(v), '{}') into g from (select distinct left(regexp_replace(lower(y), '[^[:alnum:] -]', '', 'g'), 20) as v from unnest(share_sound.tags[1:6]) y) q where v <> '';
  all_ := concat_ws(' ', t, array_to_string(g, ' '));
  insert into public.sounds (id, person, face, name, kind, tags, dur, peaks, flag) values (share_sound.id, me, (select p.face from public.people p where p.id = me), left(t, 60), share_sound.kind, g, share_sound.dur, coalesce(share_sound.peaks[1:80], '{}'), case
    when exists (select 1 from private.strikes s where s.person = me and s.n > 0) then 'before'
    when private.bad_word(all_) is not null then 'words'
    when lower(all_) ~ '(https?:|www\.|\m[a-z0-9-]+\.(com|net|org|gg|io|ru|xyz|link|me|co|shop|app|tv|info|site|online|store|top|live|club|vip)\M)' then 'link' end) returning * into x;
  if x.flag is not null then update public.sounds s set hidden = true where s.id = x.id returning * into x; end if;
  return private.sound_row(x);
end $$;
create or replace function public.drop_sound(s uuid) returns void language plpgsql security definer set search_path = '' as $$
begin delete from public.sounds x where x.id = s and (x.person = auth.uid() or public.is_admin()); if not found then raise exception 'That sound isn’t there any more.'; end if; end $$;

-- ---- the files ----
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('sounds', 'sounds', true, 6291456, array['audio/mp4']) on conflict (id) do nothing;
create or replace function public.sound_file(n text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and n ~ ('^' || auth.uid() || '/[0-9a-f]{8}-[0-9a-f-]{27}\.m4a$') and (
    select count(*) < 70 and count(*) filter (where o.created_at > now() - interval '1 day') < 15 from storage.objects o where o.bucket_id = 'sounds' and o.name like auth.uid() || '/%')
$$;
create policy sounds_upload on storage.objects for insert to authenticated with check (bucket_id = 'sounds' and public.sound_file(name));
create policy sounds_see on storage.objects for select to authenticated using (bucket_id = 'sounds' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
create policy sounds_unload on storage.objects for delete to authenticated using (bucket_id = 'sounds' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));

-- ---- reports: one hides a sound until the owner has listened ----
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('template', 'entry', 'person', 'battle', 'comment', 'sound'));
create or replace function public.report_hides() returns trigger language plpgsql security definer set search_path = '' as $$
declare many int; theirs int;
begin
  select count(*) into many from public.reports where kind = new.kind and target = new.target and not done;
  if new.kind = 'template' then
    select count(*) into theirs from public.reports where person = new.person and kind = 'template' and at > now() - interval '1 day';
    update public.templates set hidden = true, flag = 'reported' where id = new.target and not hidden and (many >= 3 or (not seen and theirs <= 5));
  elsif new.kind = 'sound' then
    select count(*) into theirs from public.reports where person = new.person and kind = 'sound' and at > now() - interval '1 day';
    update public.sounds set hidden = true, flag = 'reported' where id = new.target and not hidden and (many >= 3 or (not seen and theirs <= 5));
  elsif new.kind = 'comment' then
    select count(*) into theirs from public.reports where person = new.person and kind = 'comment' and at > now() - interval '1 day';
    update public.template_comments set hidden = true where id = new.target and not hidden and (many >= 3 or (not seen and theirs <= 5));
  elsif many >= 3 then
    if new.kind = 'entry' then update public.entries set status = 'hidden' where id = new.target;
    elsif new.kind = 'battle' then update public.battles set hidden = true where id = new.target; end if;
  end if;
  return new;
end $$;
create or replace function public.owner_inbox() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'creators', coalesce((select jsonb_agg(c order by c.created_at) from public.creators c where c.status = 'pending'), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(e order by e.at) from public.entries e where e.status = 'waiting'), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'by', t.creator_name, 'about', t.about, 'flag', t.flag, 'preview', t.preview, 'thumb', t.thumb, 'w', t.w, 'h', t.h,
        'word', case when t.flag = 'words' then private.bad_word(private.template_words(t.name, t.about, t.tags, t.doc)) end,
        'why', (select string_agg(nullif(x.why, ''), ' / ') from public.reports x where x.kind = 'template' and x.target = t.id and not x.done)) order by t.created_at)
      from (select * from public.templates where hidden and flag <> 'down' order by created_at limit 60) t), '[]'::jsonb),
    'sounds', coalesce((select jsonb_agg(private.sound_row(x) || jsonb_build_object('flag', x.flag, 'why', (select string_agg(nullif(r.why, ''), ' / ') from public.reports r where r.kind = 'sound' and r.target = x.id and not r.done)) order by x.made_at)
      from (select * from public.sounds where hidden and flag <> 'down' order by made_at limit 60) x), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(r order by r.n desc) from (
      select x.kind, x.target, count(*) as n, string_agg(nullif(x.why, ''), ' / ') as why,
        coalesce((select t.name || ' by ' || t.creator_name from public.templates t where x.kind = 'template' and t.id = x.target),
                 (select e.title || ' by ' || e.person_name from public.entries e where x.kind = 'entry' and e.id = x.target),
                 (select p.name || ' (@' || p.username || ')' from public.people p where x.kind = 'person' and p.id = x.target),
                 (select '“' || m.body || '” by ' || p.name from public.template_comments m join public.people p on p.id = m.person where x.kind = 'comment' and m.id = x.target),
                 (select p.name || ' against ' || q.name from public.battles b join public.people p on p.id = b.a join public.people q on q.id = b.b where x.kind = 'battle' and b.id = x.target), 'Already removed') as name
      from public.reports x where not x.done and x.kind <> 'sound' and not (x.kind = 'template' and exists (select 1 from public.templates t where t.id = x.target and t.hidden and t.flag <> 'down')) group by x.kind, x.target) r), '[]'::jsonb)) end
$$;
create or replace function public.settle_report(k text, t uuid, hide boolean) returns void language plpgsql security definer set search_path = '' as $$
declare was text; whose uuid;
begin
  if not public.is_admin() then raise exception 'Only the app owner can do that.'; end if;
  if k = 'template' then
    select x.flag, x.creator into was, whose from public.templates x where x.id = t for update;
    update public.templates set hidden = hide, flag = case when hide then 'down' end, seen = not hide where id = t;
    if hide and was is distinct from 'down' and whose is not null then insert into private.strikes (person, n) values (whose, 1) on conflict (person) do update set n = private.strikes.n + 1;
    -- a good one after that earns the trust back
    elsif not hide then update private.strikes s set n = greatest(0, s.n - 1) where s.person = whose; end if;
  elsif k = 'entry' then update public.entries set status = case when hide then 'hidden' else 'live' end where id = t;
  elsif k = 'sound' then
    select x.flag, x.person into was, whose from public.sounds x where x.id = t for update;
    update public.sounds set hidden = hide, flag = case when hide then 'down' end, seen = not hide where id = t;
    if hide and was is distinct from 'down' and whose is not null then insert into private.strikes (person, n) values (whose, 1) on conflict (person) do update set n = private.strikes.n + 1;
    elsif not hide then update private.strikes s set n = greatest(0, s.n - 1) where s.person = whose; end if;
  elsif k = 'comment' then update public.template_comments set hidden = hide, seen = not hide where id = t;
  elsif k = 'battle' then update public.battles set hidden = hide where id = t; end if;
  update public.reports set done = true where kind = k and target = t;
end $$;

revoke all on function private.sound_row(public.sounds) from public;
revoke all on function public.find_sounds(text, text, text, boolean, int), public.use_sound(uuid), public.share_sound(uuid, text, text, text[], real, smallint[], boolean), public.drop_sound(uuid), public.sound_file(text) from public, anon, authenticated;
grant execute on function public.find_sounds(text, text, text, boolean, int), public.use_sound(uuid) to anon, authenticated;
grant execute on function public.share_sound(uuid, text, text, text[], real, smallint[], boolean), public.drop_sound(uuid), public.sound_file(text) to authenticated;
