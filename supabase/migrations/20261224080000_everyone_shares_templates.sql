-- ---- Templates: anyone signed in can share one, and it's up right away ---------------------------
-- Nothing waits for approval, except what gets flagged or reported. That's hidden until the owner has looked.
alter table public.templates
  add column if not exists flag text check (flag in ('words', 'link', 'before', 'reported', 'down')),  -- why it's hidden
  add column if not exists seen boolean not null default false;                                        -- the owner looked and said it's fine
grant select (hidden, flag) on public.templates to authenticated;
-- One more look at the next template of someone who had one taken down
create table if not exists private.strikes (person uuid primary key references auth.users on delete cascade, n int not null default 0);
alter table private.strikes enable row level security;
insert into private.config (k, v) values
  ('files', 'https://dkvcuzqrjramglugridj.supabase.co'),
  -- words that get a template looked at first (a pattern, written this way so they aren't sitting here in plain sight)
  ('flag_words', convert_from(decode('XG0ocG9yblx3Knx4eHh8c2V4fHNleHl8c2V4dWFsXHcqfG51ZGV8bnVkZXN8bnVkaXR5fG5ha2VkfGhlbnRhaXxvbmx5ZmFuc3xib29iXHcqfHRpdHN8dGl0dGllc3xwZW5pc3x2YWdpbmF8cHVzc3l8Ymxvd2pvYlx3KnxoYW5kam9iXHcqfG9yZ2FzbVx3KnxtYXN0dXJiYXRcdyp8bWlsZnxjdW18Y3Vtc2hvdFx3KnxkaWNrID9waWNzP3x3aG9yZVx3KnxzbHV0XHcqfHJhcGV8cmFwZWR8cmFwZXN8cmFwaXN0XHcqfHJhcGluZ3xuaWdnKGVyfGVyc3xhfGFzfGF6KXxmYWd8ZmFnc3xmYWdnb3Rcdyp8dHJhbm55fHRyYW5uaWVzfGNoaW5rfGNoaW5rc3xzcGljfHNwaWNzfGtpa2V8a2lrZXN8Z29va3xnb29rc3x3ZXRiYWNrXHcqfHJldGFyZFx3KnxoaXRsZXJ8bmF6aXxuYXppc3xoZWlsfHdoaXRlIHBvd2VyfGtra3xreXN8a2lsbCAoeW91cnNlbGZ8eW91ciBzZWxmfHVyc2VsZnx1ciBzZWxmfHlvdXJzZWx2ZXMpfGNvY2FpbmV8aGVyb2lufGZlbnRhbnlsfGZyZWUgKHJvYnV4fG5pdHJvfHYgP2J1Y2tzKSlcTQ==', 'base64'), 'utf8'))
on conflict (k) do nothing;
-- The first of those words in a text, also when it's written with numbers for letters
create or replace function private.bad_word(t text) returns text language sql stable security definer set search_path = '' as $$
  select substring(regexp_replace(translate(lower(left(t, 40000)), '013457@$', 'oieastas'), '[^a-z]+', ' ', 'g') from (select v from private.config where k = 'flag_words'))
$$;
create or replace function private.template_words(name text, about text, tags text[], doc jsonb) returns text language sql stable security definer set search_path = '' as $$
  select concat_ws(' . ', name, about, array_to_string(tags, ' '), (select string_agg(x #>> '{}', ' . ') from (
    select jsonb_path_query(doc, 'lax $.comps.*.layers[*].text.text') union all select jsonb_path_query(doc, 'lax $.assets.*.name') union all select jsonb_path_query(doc, 'lax $.comps.*.name')) q(x)))
$$;

-- What's written down about a new template is decided here, not by whoever sends it
create or replace function public.template_credit() returns trigger language plpgsql security definer set search_path = '' as $$
declare o record; pro text; n int; today int; at text := '/storage/v1/object/public/templates/' || new.creator || '/' || new.id; base text;
begin
  perform pg_advisory_xact_lock(hashtext('template ' || new.creator));
  select c.name into pro from public.creators c where c.person = new.creator and c.status = 'approved';
  if auth.uid() is not null then
    select count(*), count(*) filter (where t.created_at > now() - interval '1 day') into n, today from public.templates t where t.creator = new.creator;
    if today >= (case when pro is null then 10 else 30 end) then raise exception 'You’ve shared a lot today. Try again tomorrow.'; end if;
    if n >= (case when pro is null then 40 else 300 end) then raise exception 'You have % templates up. Take one down first.', n; end if;
    if not exists (select 1 from storage.objects f where f.bucket_id = 'templates' and f.name = new.creator || '/' || new.id || '.mp4') then raise exception 'The preview didn’t arrive. Try again.'; end if;
    select v into base from private.config where k = 'files';
    new.preview := base || at || '.mp4'; new.thumb := base || at || '.jpg'; new.created_at := now();
    new.creator_name := coalesce(pro, (select p.name from public.people p where p.id = new.creator), '');
  end if;
  new.uses := 0; new.remixes := 0; new.seen := false; new.about := trim(new.about);
  new.w := greatest(1, least(coalesce(new.w, 9), 8000)); new.h := greatest(1, least(coalesce(new.h, 16), 8000)); new.dur := greatest(0, least(coalesce(new.dur, 0), 36000));
  new.flag := case
    when exists (select 1 from private.strikes s where s.person = new.creator and s.n > 0) then 'before'
    when private.bad_word(private.template_words(new.name, new.about, new.tags, new.doc)) is not null then 'words'
    when lower(concat_ws(' ', new.name, new.about, array_to_string(new.tags, ' '))) ~ '(https?:|www\.|\m[a-z0-9-]+\.(com|net|org|gg|io|ru|xyz|link|me|co|shop|app|tv|info|site|online|store|top|live|club|vip)\M)' then 'link' end;
  new.hidden := new.flag is not null;
  new.remix_name := null; new.remix_by := null;
  if new.remix_of is not null then
    select t.id, t.name, t.creator_name into o from public.templates t where t.id = new.remix_of;
    if found then new.remix_name := o.name; new.remix_by := o.creator_name; update public.templates set remixes = remixes + 1 where id = o.id;
    else new.remix_of := null; end if;
  end if;
  return new;
end $$;
drop policy if exists templates_publish on public.templates;
create policy templates_publish on public.templates for insert to authenticated with check (creator = (select auth.uid()));

-- Their preview and cover: into their own folder, in sensible amounts
create or replace function public.template_file(n text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and n ~ ('^' || auth.uid() || '/[0-9a-f]{8}-[0-9a-f-]{27}\.(mp4|jpg)$') and (
    select count(*) < case when pro then 640 else 100 end and count(*) filter (where o.created_at > now() - interval '1 day') < case when pro then 80 else 30 end
    from storage.objects o where o.bucket_id = 'templates' and o.name like auth.uid() || '/%')
  from (select exists (select 1 from public.creators c where c.person = auth.uid() and c.status = 'approved') as pro) q
$$;
drop policy if exists templates_upload on storage.objects;
create policy templates_upload on storage.objects for insert to authenticated with check (bucket_id = 'templates' and public.template_file(name));
update storage.buckets set file_size_limit = 4194304 where id = 'templates';

-- Everyone can share; creators who applied also earn from it
create or replace function public.use_template(t uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; c uuid; d jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to use templates'; end if;
  select doc into d from public.templates where id = t and (not hidden or creator = auth.uid() or public.is_admin());
  if d is null then raise exception 'That template isn’t there any more.'; end if;
  insert into public.template_uses (template, person) values (t, auth.uid()) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    update public.templates set uses = uses + 1 where id = t returning creator into c;
    if c <> auth.uid() and exists (select 1 from public.creators k where k.person = c and k.status = 'approved') then
      perform private.refill(c);
      update public.credits set earned = earned + 2 where person = c;
    end if;
  end if;
  return d;
end $$;
-- A page for everyone who has something up. `creator` is the badge.
create or replace function public.creator_page(handle text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('person', p.id, 'name', coalesce(c.name, p.name), 'username', p.username, 'about', coalesce(c.about, ''), 'links', coalesce(c.links, ''), 'since', c.created_at, 'creator', c.person is not null, 'supporter', to_jsonb(p) ->> 'supporter' is not null,
    'uses', coalesce((select sum(t.uses) from public.templates t where t.creator = p.id and not t.hidden), 0),
    'templates', coalesce((select jsonb_agg(x order by x.uses desc, x.created_at desc) from (
      select t.id, t.name, t.creator, t.creator_name, t.about, t.tags, t.thumb, t.preview, t.slots, t.w, t.h, t.dur, t.uses, t.remixes, t.remix_name, t.remix_by, t.remix_of, t.created_at
      from public.templates t where t.creator = p.id and not t.hidden order by t.uses desc, t.created_at desc limit 60) x), '[]'::jsonb))
  from public.people p left join public.creators c on c.person = p.id and c.status = 'approved'
  where (p.username = lower(trim(leading '@' from handle)) or p.id::text = handle) and (c.person is not null or exists (select 1 from public.templates t where t.creator = p.id and not t.hidden))
$$;
-- Whose templates people use most: creators or not
create or replace function public.top_creators() returns jsonb language sql stable security definer set search_path = '' as $$
  with u as (select t.creator, t.id, count(*) filter (where x.at > now() - interval '30 days') as month, count(*) as total
    from public.templates t join public.template_uses x on x.template = t.id and x.person <> t.creator where not t.hidden group by t.creator, t.id),
  s as (select u.creator, sum(u.month)::int as month, sum(u.total)::int as total, (array_agg(u.id order by u.month desc, u.total desc))[1] as best from u group by u.creator)
  select coalesce(jsonb_agg(jsonb_build_object('person', p.id, 'name', coalesce(c.name, p.name), 'username', p.username, 'month', s.month, 'total', s.total, 'best', jsonb_build_object('id', b.id, 'name', b.name, 'thumb', b.thumb)) order by s.month desc, s.total desc, coalesce(c.name, p.name)), '[]'::jsonb)
  from (select * from s order by month desc, total desc limit 50) s join public.people p on p.id = s.creator left join public.creators c on c.person = p.id and c.status = 'approved' join public.templates b on b.id = s.best
$$;

-- One report hides a template until the owner has looked. Once the owner has said it's fine, it takes three.
-- Someone reporting a lot in one day still gets heard, but doesn't take things down on their own.
create or replace function public.report_hides() returns trigger language plpgsql security definer set search_path = '' as $$
declare many int; theirs int;
begin
  select count(*) into many from public.reports where kind = new.kind and target = new.target and not done;
  if new.kind = 'template' then
    select count(*) into theirs from public.reports where person = new.person and kind = 'template' and at > now() - interval '1 day';
    update public.templates set hidden = true, flag = 'reported' where id = new.target and not hidden and (many >= 3 or (not seen and theirs <= 5));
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
    'reports', coalesce((select jsonb_agg(r order by r.n desc) from (
      select x.kind, x.target, count(*) as n, string_agg(nullif(x.why, ''), ' / ') as why,
        coalesce((select t.name || ' by ' || t.creator_name from public.templates t where x.kind = 'template' and t.id = x.target),
                 (select e.title || ' by ' || e.person_name from public.entries e where x.kind = 'entry' and e.id = x.target),
                 (select p.name || ' (@' || p.username || ')' from public.people p where x.kind = 'person' and p.id = x.target),
                 (select p.name || ' against ' || q.name from public.battles b join public.people p on p.id = b.a join public.people q on q.id = b.b where x.kind = 'battle' and b.id = x.target), 'Already removed') as name
      from public.reports x where not x.done and not (x.kind = 'template' and exists (select 1 from public.templates t where t.id = x.target and t.hidden and t.flag <> 'down')) group by x.kind, x.target) r), '[]'::jsonb)) end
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
  elsif k = 'battle' then update public.battles set hidden = hide where id = t; end if;
  update public.reports set done = true where kind = k and target = t;
end $$;

revoke all on function private.bad_word(text) from public;
revoke all on function private.template_words(text, text, text[], jsonb) from public;
revoke all on function public.template_file(text) from public, anon;
grant execute on function public.template_file(text) to authenticated;
revoke all on function public.template_credit() from public, anon, authenticated;
revoke all on function public.report_hides() from public, anon, authenticated;
