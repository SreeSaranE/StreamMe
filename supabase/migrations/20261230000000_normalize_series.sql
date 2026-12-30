-- Normalize show-level metadata out of movies into a dedicated series table.
create table if not exists public.series (
  series_key text primary key check (series_key = lower(trim(series_key)) and series_key <> ''),
  name text not null,
  poster_url text,
  overview text,
  tmdb_checked boolean not null default false,
  synced_at timestamptz not null default now()
);

alter table public.series enable row level security;

drop policy if exists "allowed users read series" on public.series;
create policy "allowed users read series" on public.series
  for select to authenticated using (public.is_allowed());

revoke all on public.series from anon, authenticated;
grant select on public.series to authenticated;
grant select, insert, update on public.series to service_role;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'movies'
      and column_name = 'series_poster_url'
  ) and exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'movies'
      and column_name = 'series_overview'
  ) then
    insert into public.series (series_key, name, poster_url, overview, tmdb_checked, synced_at)
    select distinct on (lower(trim(series_name)))
      lower(trim(series_name)) as series_key,
      trim(series_name) as name,
      coalesce(series_poster_url, case when coalesce(season, 1) <> 0 then poster_url end) as poster_url,
      series_overview as overview,
      tmdb_checked,
      synced_at
    from public.movies
    where kind = 'episode'
      and series_name is not null
      and trim(series_name) <> ''
    order by
      lower(trim(series_name)),
      tmdb_checked desc,
      (series_overview is not null) desc,
      (coalesce(series_poster_url, case when coalesce(season, 1) <> 0 then poster_url end) is not null) desc,
      synced_at desc
    on conflict (series_key) do nothing;

    update public.movies
    set poster_url = null
    where kind = 'episode'
      and poster_url is not null
      and series_poster_url is not null
      and poster_url = series_poster_url;
  end if;
end $$;

alter table public.movies
  drop column if exists series_poster_url,
  drop column if exists series_overview;

notify pgrst, 'reload schema';
