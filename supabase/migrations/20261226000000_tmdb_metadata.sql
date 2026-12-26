-- Store auto-fetched TMDB poster URLs and descriptions alongside Drive metadata.
alter table public.movies
  add column if not exists poster_url text,
  add column if not exists overview text,
  add column if not exists tmdb_checked boolean not null default false;

notify pgrst, 'reload schema';
