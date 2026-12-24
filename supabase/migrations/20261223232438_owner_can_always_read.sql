-- The owner must see their own room and membership straight away (the first share returned nothing before)
drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated using (owner = (select auth.uid()) or public.in_room(id));
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (person = (select auth.uid()) or public.in_room(room));
