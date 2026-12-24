-- Trigger helpers are not for calling over the API.
revoke all on function public.cap_members() from public, anon, authenticated;
revoke all on function public.owner_joins() from public, anon, authenticated;
revoke all on function public.on_new_user() from public, anon, authenticated;

-- in_room is only needed by the rules, for someone signed in.
revoke all on function public.in_room(uuid) from public, anon;
grant execute on function public.in_room(uuid) to authenticated;

revoke all on function public.join_room(text) from public, anon;
grant execute on function public.join_room(text) to authenticated;

-- Pin the search path on the code generator too.
alter function public.make_code() set search_path = public;
revoke all on function public.make_code() from public, anon, authenticated;
