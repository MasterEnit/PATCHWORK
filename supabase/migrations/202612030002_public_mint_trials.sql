-- Add public-mint permit state without modifying the already-applied initial migration.
alter table public.mint_jobs drop constraint if exists mint_jobs_status_check;
alter table public.mint_jobs add constraint mint_jobs_status_check
  check (status in ('pending', 'authorized', 'mint_submitted', 'minted', 'failed'));

alter table public.mint_jobs add column if not exists permit_nonce text;
alter table public.mint_jobs add column if not exists permit_signature text;
alter table public.mint_jobs add column if not exists permit_image_hash text;
alter table public.mint_jobs add column if not exists permit_expires_at timestamptz;
alter table public.mint_jobs add column if not exists destination_collection text;
create unique index if not exists mint_jobs_permit_nonce_unique
  on public.mint_jobs (permit_nonce) where permit_nonce is not null;
create unique index if not exists mint_jobs_mint_hash_unique
  on public.mint_jobs (mint_hash) where mint_hash is not null;

create table if not exists public.mint_job_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.mint_jobs(id) on delete restrict,
  event_type text not null check (event_type in ('burn_verified', 'backup_saved', 'permit_issued', 'mint_submitted', 'minted', 'mint_failed')),
  transaction_hash text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.mint_job_events enable row level security;
drop policy if exists "admins can update mint jobs" on public.mint_jobs;
drop policy if exists "admins can read mint job history" on public.mint_job_events;
create policy "admins can read mint job history"
  on public.mint_job_events for select to authenticated
  using (public.is_patchwork_admin());

-- Writes are performed only by trusted Supabase Edge Functions using service role.
grant select on public.mint_job_events to authenticated;
grant all on public.mint_job_events to service_role;
revoke all on public.mint_job_events from anon;
revoke insert, update, delete on public.mint_job_events from authenticated;
revoke update, delete on public.mint_jobs from authenticated;
