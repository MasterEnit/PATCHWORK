create extension if not exists pgcrypto;

create table if not exists public.patchwork_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.mint_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_address text not null,
  burn_hash text not null unique,
  burned_items jsonb not null default '[]'::jsonb,
  image_path text not null,
  image_cid text,
  status text not null default 'pending' check (status in ('pending', 'mint_submitted', 'minted', 'failed')),
  metadata_cid text,
  mint_hash text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.patchwork_admins enable row level security;
alter table public.mint_jobs enable row level security;

create or replace function public.is_patchwork_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.patchwork_admins where user_id = auth.uid());
$$;

drop policy if exists "admins can read their own admin record" on public.patchwork_admins;
drop policy if exists "admins can read mint jobs" on public.mint_jobs;
drop policy if exists "admins can update mint jobs" on public.mint_jobs;
drop policy if exists "admins can read private mint image backups" on storage.objects;

create policy "admins can read their own admin record"
  on public.patchwork_admins for select to authenticated
  using (user_id = auth.uid());

create policy "admins can read mint jobs"
  on public.mint_jobs for select to authenticated
  using (public.is_patchwork_admin());

create policy "admins can update mint jobs"
  on public.mint_jobs for update to authenticated
  using (public.is_patchwork_admin())
  with check (public.is_patchwork_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mint-backups', 'mint-backups', false, 6291456, array['image/png'])
on conflict (id) do nothing;

create policy "admins can read private mint image backups"
  on storage.objects for select to authenticated
  using (bucket_id = 'mint-backups' and public.is_patchwork_admin());

-- Do not grant anon or authenticated direct insert access to mint_jobs or mint-backups.
-- The submit-mint-request Edge Function verifies the burn on Shadownet, then writes via service role.
