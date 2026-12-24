-- Chat arrives live.
alter publication supabase_realtime add table public.notes;

-- A short code people can read out loud. No O/0 or I/1 to confuse.
create function public.make_code() returns text
language plpgsql as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.rooms where code = c);
  end loop;
  return c;
end $$;
alter table public.rooms alter column code set default public.make_code();
