-- Store multiple sidecar subtitle and alternate audio tracks per movie.
alter table public.movies
  add column if not exists subtitles jsonb not null default '[]'::jsonb,
  add column if not exists audio_tracks jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';
