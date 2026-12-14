begin;
create table if not exists public.ads_projects (
 seller_id uuid not null references public.seller_profiles(id) on delete cascade,
 id text not null check(id ~ '^[a-zA-Z0-9_-]{1,80}$'),
 revision int not null default 1 check(revision>0),
 mutation uuid not null, form jsonb, updated_at timestamptz not null default now(),
 primary key(seller_id,id)
);
alter table public.ads_projects enable row level security;
revoke all on public.ads_projects from public,anon,authenticated;
grant select,insert,update on public.ads_projects to service_role;
commit;
