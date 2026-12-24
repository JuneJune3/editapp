-- The code generator stays private, so it is filled in by a trigger
-- rather than by a column default the signed-in person would have to run.
alter table public.rooms alter column code drop default;
alter table public.rooms alter column code drop not null;

create function public.set_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.code is null or length(trim(new.code)) = 0 then new.code := public.make_code(); end if;
  return new;
end $$;
revoke all on function public.set_code() from public, anon, authenticated;
create trigger rooms_set_code before insert on public.rooms
  for each row execute function public.set_code();
