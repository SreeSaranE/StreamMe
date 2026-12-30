-- Backfill any legacy subtitle_file_id rows into subtitles JSONB, then drop the duplicate column.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'movies'
      and column_name = 'subtitle_file_id'
  ) then
    update public.movies
    set subtitles = jsonb_build_array(
      jsonb_build_object('id', subtitle_file_id, 'lang', 'en', 'label', 'Subtitles')
    )
    where subtitle_file_id is not null
      and (subtitles is null or jsonb_array_length(subtitles) = 0);
  end if;
end $$;

alter table public.movies
  drop column if exists subtitle_file_id;

notify pgrst, 'reload schema';
