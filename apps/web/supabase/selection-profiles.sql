begin;
create table public.selection_profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 262144),
  revision integer not null check (revision > 0)
);
alter table public.selection_profiles enable row level security;
revoke all on public.selection_profiles from anon, authenticated;
grant select, insert, update on public.selection_profiles to authenticated;
create policy own_selection_profiles on public.selection_profiles
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
commit;
