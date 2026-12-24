-- The parts of a Supabase project that our own migrations stand on, cut down to what they need.
create role anon nologin noinherit; create role authenticated nologin noinherit; create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'local'; grant anon, authenticated, service_role to authenticator;
create schema extensions; create extension pgcrypto with schema extensions; grant usage on schema extensions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, email_confirmed_at timestamptz, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create schema storage; grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner uuid, created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security; grant all on storage.objects to anon, authenticated; grant select on storage.buckets to anon, authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant execute on function storage.foldername(text) to anon, authenticated;
create publication supabase_realtime;
-- stands in for logical replication: every change on a published table is announced
create function public._announce() returns trigger language plpgsql security definer as $$
begin
  perform pg_notify('changes', json_build_object('table', tg_table_name, 'type', tg_op, 'id', case when tg_op = 'DELETE' then null else (to_jsonb(new)->>'id') end,
    'record', case when tg_op = 'DELETE' then null else to_jsonb(new) - 'doc' end, 'old', case when tg_op = 'INSERT' then null else to_jsonb(old) - 'doc' end)::text);
  return null;
end $$;
