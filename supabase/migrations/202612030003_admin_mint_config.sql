create table if not exists public.patchwork_mint_config (
  id text primary key check (id = 'mint_config'),
  creator_address text not null check (creator_address ~ '^tz[1-4][1-9A-HJ-NP-Za-km-z]{33}$'),
  destination_collection text not null check (destination_collection ~ '^KT1[1-9A-HJ-NP-Za-km-z]{33}$'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.patchwork_mint_config enable row level security;
drop policy if exists "admins can read mint config" on public.patchwork_mint_config;
drop policy if exists "admins can create mint config" on public.patchwork_mint_config;
drop policy if exists "admins can update mint config" on public.patchwork_mint_config;
create policy "admins can read mint config" on public.patchwork_mint_config
  for select to authenticated using (public.is_patchwork_admin());
create policy "admins can create mint config" on public.patchwork_mint_config
  for insert to authenticated with check (public.is_patchwork_admin());
create policy "admins can update mint config" on public.patchwork_mint_config
  for update to authenticated using (public.is_patchwork_admin()) with check (public.is_patchwork_admin());

grant select, insert, update on public.patchwork_mint_config to authenticated;
grant all on public.patchwork_mint_config to service_role;
revoke all on public.patchwork_mint_config from anon;
revoke delete on public.patchwork_mint_config from authenticated;
