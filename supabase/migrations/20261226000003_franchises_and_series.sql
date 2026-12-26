-- Support subfolder-based movie franchises (collections) and web series (seasons & episodes).
alter table public.movies
  add column if not exists kind text not null default 'movie' check (kind in ('movie', 'episode')),
  add column if not exists collection_name text,
  add column if not exists series_name text,
  add column if not exists season int,
  add column if not exists episode int,
  add column if not exists episode_title text,
  add column if not exists series_poster_url text,
  add column if not exists series_overview text;

notify pgrst, 'reload schema';
