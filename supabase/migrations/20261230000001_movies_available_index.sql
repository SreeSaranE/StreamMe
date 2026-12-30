-- Speed up the client's available-library query and avoid sorting/scanning hidden rows.
create index if not exists movies_available_title_idx
  on public.movies (title, drive_file_id)
  where available;
