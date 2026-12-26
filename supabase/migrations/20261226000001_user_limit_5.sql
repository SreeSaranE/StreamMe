-- Raise the authorized user limit from 3 to 5.
create or replace function public.enforce_user_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  lock table public.allowed_users in exclusive mode;
  if (select count(*) from public.allowed_users) >= 5 then
    raise exception 'Only 5 authorized users are allowed';
  end if;
  return new;
end $$;
