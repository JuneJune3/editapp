-- Tidying up, nothing changes for anyone: the same rules, asked once per request instead of once per row,
-- one index that existed twice, and one that was missing.
alter policy rooms_make on public.rooms with check (owner = (select auth.uid()));
alter policy rooms_drop on public.rooms using (owner = (select auth.uid()));
drop index if exists public.templates_top;
create index if not exists notes_person on public.notes (person);
