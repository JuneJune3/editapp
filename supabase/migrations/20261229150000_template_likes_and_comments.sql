-- Likes and comments on templates, the shared ones and the ready-made ones (their ids start with s-).
create table public.template_likes (
  template text not null check (char_length(template) <= 40),
  person uuid not null references auth.users on delete cascade,
  at timestamptz not null default now(),
  primary key (template, person)
);
create index template_likes_person on public.template_likes (person);
create table public.template_comments (
  id uuid primary key default gen_random_uuid(),
  template text not null check (char_length(template) <= 40),
  person uuid not null references auth.users on delete cascade,
  reply_to uuid references public.template_comments on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  at timestamptz not null default now(),
  hidden boolean not null default false,   -- reported: only its writer sees it until the owner has looked
  seen boolean not null default false      -- the owner looked and said it's fine
);
create index template_comments_list on public.template_comments (template, at desc) where reply_to is null;
create index template_comments_replies on public.template_comments (reply_to);
create index template_comments_person on public.template_comments (person, at desc);
create table public.comment_likes (
  comment uuid not null references public.template_comments on delete cascade,
  person uuid not null references auth.users on delete cascade,
  primary key (comment, person)
);
create index comment_likes_person on public.comment_likes (person);
-- Nobody touches the tables themselves; everything goes through the functions below
alter table public.template_likes enable row level security;
alter table public.template_comments enable row level security;
alter table public.comment_likes enable row level security;
revoke all on public.template_likes, public.template_comments, public.comment_likes from public, anon, authenticated;

-- A template whoever asks can see
create or replace function private.sees_template(t text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when t ~ '^s-[a-z0-9]{2,20}$' then true
    when t ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then exists (select 1 from public.templates x where x.id = t::uuid and (not x.hidden or x.creator = auth.uid()))
    else false end
$$;
create or replace function private.kept_apart(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select a is not null and exists (select 1 from public.blocks k where (k.person = a and k.blocked = b) or (k.person = b and k.blocked = a))
$$;
create or replace function private.template_maker(t text) returns uuid language sql stable security definer set search_path = '' as $$
  select x.creator from public.templates x where not t like 's-%' and x.id::text = t
$$;
create or replace function private.comment_row(m public.template_comments) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'reply_to', m.reply_to, 'person', m.person, 'name', p.name, 'username', p.username, 'body', m.body, 'at', m.at, 'hidden', m.hidden,
    'maker', m.person = private.template_maker(m.template), 'likes', (select count(*) from public.comment_likes l where l.comment = m.id),
    'liked', exists (select 1 from public.comment_likes l where l.comment = m.id and l.person = auth.uid()))
  from public.people p where p.id = m.person
$$;

-- How many likes and comments a few templates have
create or replace function public.template_social(ids text[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i, jsonb_build_object(
    'likes', (select count(*) from public.template_likes l where l.template = i),
    'liked', exists (select 1 from public.template_likes l where l.template = i and l.person = auth.uid()),
    'comments', (select count(*) from public.template_comments m left join public.template_comments u on u.id = m.reply_to where m.template = i and not m.hidden and not coalesce(u.hidden, false)))), '{}'::jsonb)
  from (select distinct unnest(ids[1:40]) as i) q where private.sees_template(i)
$$;
create or replace function public.like_template(t text, yes boolean) returns int language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not private.sees_template(t) then raise exception 'That template isn’t there any more.'; end if;
  if yes then
    if (select count(*) from public.template_likes where person = auth.uid() and at > now() - interval '1 day') >= 1000 then raise exception 'That’s a lot of likes for one day. Try again tomorrow.'; end if;
    insert into public.template_likes (template, person) values (t, auth.uid()) on conflict do nothing;
  else delete from public.template_likes where template = t and person = auth.uid(); end if;
  return (select count(*) from public.template_likes where template = t);
end $$;
-- Newest first, 30 at a time, each with its answers
create or replace function public.template_talk(t text, before timestamptz default null) returns jsonb language sql stable security definer set search_path = '' as $$
  with top as (select m from public.template_comments m where private.sees_template(t) and m.template = t and m.reply_to is null and (before is null or m.at < before)
      and (not m.hidden or m.person = auth.uid()) and not private.kept_apart(auth.uid(), m.person) order by m.at desc limit 30)
  select coalesce(jsonb_agg(private.comment_row(top.m) || jsonb_build_object('replies', coalesce((
    select jsonb_agg(private.comment_row(r.m) order by (r.m).at) from (select x as m from public.template_comments x where x.reply_to = (top.m).id and (not x.hidden or x.person = auth.uid()) and not private.kept_apart(auth.uid(), x.person) order by x.at limit 100) r), '[]'::jsonb)) order by (top.m).at desc), '[]'::jsonb) from top
$$;
create or replace function public.say_on_template(t text, body text, answer uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); b text := regexp_replace(regexp_replace(regexp_replace(coalesce(body, ''), '[\x01-\x09\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), '^\s+|\s+$', '', 'g'); p public.template_comments; m public.template_comments;
begin
  if me is null then raise exception 'Sign in to comment.'; end if;
  if b = '' then raise exception 'Write something first.'; end if;
  if char_length(b) > 300 then raise exception 'Comments can be up to 300 letters.'; end if;
  if not private.sees_template(t) or private.kept_apart(me, private.template_maker(t)) then raise exception 'You can’t comment on this one.'; end if;
  if private.bad_word(b) is not null then raise exception 'That has a word that isn’t okay here.'; end if;
  if lower(b) ~ '(https?:|www\.|\m[a-z0-9-]+\.(com|net|org|gg|io|ru|xyz|link|me|co|shop|app|tv|info|site|online|store|top|live|club|vip)\M)' then raise exception 'Comments can’t have links.'; end if;
  perform pg_advisory_xact_lock(hashtext('comment ' || me));
  if (select count(*) from public.template_comments x where x.person = me and x.at > now() - interval '1 minute') >= 5 then raise exception 'Slow down a little. Try again in a minute.'; end if;
  if (select count(*) from public.template_comments x where x.person = me and x.at > now() - interval '1 day') >= 150 then raise exception 'That’s a lot of comments for one day. Try again tomorrow.'; end if;
  if exists (select 1 from public.template_comments x where x.person = me and x.template = t and x.body = b and x.at > now() - interval '10 minutes') then raise exception 'You already said that.'; end if;
  if answer is not null then
    select * into p from public.template_comments x where x.id = answer and x.template = t and not x.hidden;
    if not found or private.kept_apart(me, p.person) then raise exception 'That comment isn’t there any more.'; end if;
  end if;
  insert into public.template_comments (template, person, body, reply_to) values (t, me, b, coalesce(p.reply_to, p.id)) returning * into m;
  return private.comment_row(m) || '{"replies": []}'::jsonb;
end $$;
-- Whoever wrote it, whoever made the template, or the owner
create or replace function public.drop_comment(c uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.template_comments m where m.id = c and auth.uid() is not null and (m.person = auth.uid() or private.template_maker(m.template) = auth.uid() or public.is_admin());
  if not found then raise exception 'That comment isn’t there any more.'; end if;
end $$;
create or replace function public.like_comment(c uuid, yes boolean) returns int language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.template_comments m where m.id = c and not m.hidden and private.sees_template(m.template) and not private.kept_apart(auth.uid(), m.person)) then raise exception 'That comment isn’t there any more.'; end if;
  if yes then insert into public.comment_likes (comment, person) values (c, auth.uid()) on conflict do nothing;
  else delete from public.comment_likes where comment = c and person = auth.uid(); end if;
  return (select count(*) from public.comment_likes where comment = c);
end $$;
-- A template that's gone takes its likes and comments along
create or replace function private.template_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.template_likes where template = old.id::text; delete from public.template_comments where template = old.id::text; return old;
end $$;
create trigger template_gone after delete on public.templates for each row execute function private.template_gone();

-- ---- Reports cover comments too: one hides it until the owner has looked ---------------------------
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('template', 'entry', 'person', 'battle', 'comment'));
create or replace function public.report_hides() returns trigger language plpgsql security definer set search_path = '' as $$
declare many int; theirs int;
begin
  select count(*) into many from public.reports where kind = new.kind and target = new.target and not done;
  if new.kind = 'template' then
    select count(*) into theirs from public.reports where person = new.person and kind = 'template' and at > now() - interval '1 day';
    update public.templates set hidden = true, flag = 'reported' where id = new.target and not hidden and (many >= 3 or (not seen and theirs <= 5));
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
    'reports', coalesce((select jsonb_agg(r order by r.n desc) from (
      select x.kind, x.target, count(*) as n, string_agg(nullif(x.why, ''), ' / ') as why,
        coalesce((select t.name || ' by ' || t.creator_name from public.templates t where x.kind = 'template' and t.id = x.target),
                 (select e.title || ' by ' || e.person_name from public.entries e where x.kind = 'entry' and e.id = x.target),
                 (select p.name || ' (@' || p.username || ')' from public.people p where x.kind = 'person' and p.id = x.target),
                 (select '“' || m.body || '” by ' || p.name from public.template_comments m join public.people p on p.id = m.person where x.kind = 'comment' and m.id = x.target),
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
  elsif k = 'comment' then update public.template_comments set hidden = hide, seen = not hide where id = t;
  elsif k = 'battle' then update public.battles set hidden = hide where id = t; end if;
  update public.reports set done = true where kind = k and target = t;
end $$;

revoke all on function private.sees_template(text), private.kept_apart(uuid, uuid), private.template_maker(text), private.comment_row(public.template_comments), private.template_gone() from public;
revoke all on function public.template_social(text[]), public.like_template(text, boolean), public.template_talk(text, timestamptz), public.say_on_template(text, text, uuid), public.drop_comment(uuid), public.like_comment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.template_social(text[]), public.template_talk(text, timestamptz) to anon, authenticated;
grant execute on function public.like_template(text, boolean), public.say_on_template(text, text, uuid), public.drop_comment(uuid), public.like_comment(uuid, boolean) to authenticated;
