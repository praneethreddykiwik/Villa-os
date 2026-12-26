-- Permanent home for scheduled posts, connected accounts, the media list and the
-- board. Adds one table; changes nothing that already exists. Safe to run twice.
create table if not exists public.villa_app_records (
  collection text        not null,
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (collection, id)
);
create index if not exists villa_app_records_updated_idx on public.villa_app_records (updated_at);

create or replace function public.villa_app_records_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists villa_app_records_touch on public.villa_app_records;
create trigger villa_app_records_touch before insert or update on public.villa_app_records
  for each row execute function public.villa_app_records_touch();

-- Server only: no policy is defined, so browsers can read and write nothing.
alter table public.villa_app_records enable row level security;
alter table public.villa_app_records force row level security;
revoke all on public.villa_app_records from anon, authenticated;
grant select, insert, update, delete on public.villa_app_records to service_role;
