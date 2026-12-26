-- Who may use the app. Edited only in the SQL editor; clients have no access.
create table public.allowed_users (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

create function public.enforce_user_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  lock table public.allowed_users in exclusive mode;
  if (select count(*) from public.allowed_users) >= 3 then
    raise exception 'Only 3 authorized users are allowed';
  end if;
  return new;
end $$;

create trigger allowed_users_limit before insert on public.allowed_users
for each row execute function public.enforce_user_limit();

create function public.is_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' -> 'providers' ? 'google', false)
     and exists (select 1 from public.allowed_users
                 where email = lower(auth.jwt() ->> 'email'))
$$;

create table public.movies (
  drive_file_id text primary key,
  name text not null,
  title text not null,
  year int,
  folder text not null default '',
  mime_type text not null,
  size bigint not null,
  duration_seconds int,
  poster_file_id text,
  poster_mime_type text,
  subtitle_file_id text,
  modified_time timestamptz,
  available boolean not null default true,
  added_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

create table public.watch_progress (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  drive_file_id text not null references public.movies on delete cascade,
  position_seconds real not null check (position_seconds >= 0),
  duration_seconds real not null check (duration_seconds > 0),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, drive_file_id)
);

create table public.favorites (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  drive_file_id text not null references public.movies on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, drive_file_id)
);

alter table public.allowed_users enable row level security;
alter table public.movies enable row level security;
alter table public.watch_progress enable row level security;
alter table public.favorites enable row level security;

create policy "allowed users read movies" on public.movies
  for select to authenticated using (public.is_allowed());
create policy "own progress" on public.watch_progress
  for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());
create policy "own favorites" on public.favorites
  for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

revoke all on public.allowed_users, public.movies, public.watch_progress, public.favorites
  from anon, authenticated;
grant select on public.movies to authenticated;
grant select, insert, update, delete on public.watch_progress, public.favorites to authenticated;
grant select on public.allowed_users to service_role;
grant select, insert, update on public.movies to service_role;
