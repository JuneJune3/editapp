-- the template's project file is only handed out through use_template(), so every use is counted and the creator gets paid
revoke select on public.templates from anon, authenticated;
grant select (id, creator, creator_name, name, about, tags, thumb, preview, slots, w, h, dur, uses, created_at) on public.templates to anon, authenticated;
create index if not exists templates_new on public.templates (created_at desc);
create index if not exists templates_hot on public.templates (uses desc);
-- the owner sees creator applications waiting for review
create or replace function public.pending_creators() returns setof public.creators language sql security definer set search_path = '' stable as $$
  select * from public.creators where status = 'pending' and public.is_admin() order by created_at
$$;
revoke all on function public.pending_creators() from public, anon;
grant execute on function public.pending_creators() to authenticated;
