-- Your own profile also says which address you sign in with, and whether you added a password
create or replace function public.my_profile() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'bio', p.bio, 'reach', p.reach, 'invite', p.invite, 'mine', p.mine,
    'joined', (select count(*) from public.people q where q.invited_by = p.id), 'invited', p.invited_by is not null, 'made_at', p.made_at,
    'email', u.email, 'password', coalesce(u.encrypted_password, '') <> '')
  from public.people p join auth.users u on u.id = p.id where p.id = (select auth.uid())
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- Plus as a present: no card, no end date. Only set from the database, never by the app or the payment service.
alter table public.plus add column if not exists gift boolean not null default false;
create or replace function private.has_plus(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  -- two days of slack, so a renewal that arrives a little late never takes anything away
  select exists (select 1 from public.plus where person = p and (gift or (status = 'active' and until + interval '2 days' > now())))
$$;
create or replace function private.give_plus(p uuid, yes boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare had boolean := private.has_plus(p);
begin
  perform private.refill(p);
  insert into public.plus (person, gift) values (p, yes) on conflict (person) do update set gift = excluded.gift, updated_at = now();
  if yes and not had then update public.credits set daily = daily + private.per_day(p) - 30 where person = p; end if;
end $$;
revoke all on function private.give_plus(uuid, boolean) from public, anon, authenticated;
