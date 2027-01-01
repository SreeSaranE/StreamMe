-- Add admin flag to allowed_users. Defaults to false for every newly added user.
-- Clients have zero access to allowed_users; edit is_admin directly in Supabase DB.
alter table public.allowed_users
  add column if not exists is_admin boolean not null default false;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' -> 'providers' ? 'google', false)
     and exists (select 1 from public.allowed_users
                 where email = lower(auth.jwt() ->> 'email')
                   and is_admin = true)
$$;

revoke all on public.allowed_users from anon, authenticated;
grant select on public.allowed_users to service_role;

notify pgrst, 'reload schema';
