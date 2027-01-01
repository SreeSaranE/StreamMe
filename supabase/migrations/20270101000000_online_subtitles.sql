-- Add TMDB IDs for accurate subtitle lookup and cache fetched online subtitles.
alter table public.movies
  add column if not exists tmdb_id int;

alter table public.series
  add column if not exists tmdb_id int;

create table if not exists public.cached_subtitles (
  id uuid primary key default gen_random_uuid(),
  drive_file_id text not null references public.movies (drive_file_id) on delete cascade,
  lang text not null check (lang = lower(trim(lang)) and lang <> ''),
  label text not null check (trim(label) <> ''),
  provider text not null check (provider in ('subdl', 'opensubtitles')),
  provider_sub_id text not null check (trim(provider_sub_id) <> ''),
  release_name text,
  content text not null check (octet_length(content) <= 1048576),
  created_at timestamptz not null default now(),
  unique (drive_file_id, provider, provider_sub_id)
);

create index if not exists cached_subtitles_drive_file_id_idx
  on public.cached_subtitles (drive_file_id, created_at desc);

alter table public.cached_subtitles enable row level security;

drop policy if exists "allowed users read cached subtitles" on public.cached_subtitles;
create policy "allowed users read cached subtitles" on public.cached_subtitles
  for select to authenticated using (public.is_allowed());

drop policy if exists "allowed users delete cached subtitles" on public.cached_subtitles;
create policy "allowed users delete cached subtitles" on public.cached_subtitles
  for delete to authenticated using (public.is_allowed());

revoke all on public.cached_subtitles from anon, authenticated;
grant select, delete on public.cached_subtitles to authenticated;
grant select, insert, update, delete on public.cached_subtitles to service_role;

notify pgrst, 'reload schema';
