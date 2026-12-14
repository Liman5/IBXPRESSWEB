begin;
create table if not exists public.ads_interventions(
 id bigint generated always as identity primary key,
 campaign_id uuid, actor uuid, action text not null, note text, created_at timestamptz not null default now()
);
create index if not exists ads_history_by_date on public.ads_interventions(created_at desc);
alter table public.ads_interventions enable row level security;
revoke all on public.ads_interventions from public,anon,authenticated;
grant select,insert on public.ads_interventions to service_role;
create or replace view public.ads_incidents as
with campaigns as (
 select c.*,p.capacity,p.is_active slot_enabled, t.id receipt from banner_campaigns c
 left join banner_placements p on p.code=c.placement_code
 left join ledger_transactions t on t.id=c.wallet_transaction_id and t.banner_campaign_id=c.id
 and t.tx_type='banner_campaign' and t.status='posted' and t.amount=c.price and t.currency=c.currency and t.created_by=c.payer_id
 and not exists(select 1 from ledger_transactions r where r.reverses_transaction_id=t.id and r.status='posted')
 where c.kind='seller' and c.refund_tx is null
)
select c.id,c.title,c.status,c.starts_at,c.placement_code,inc.issue
from campaigns c cross join lateral (values
 ('Paiement sans activation',c.receipt is not null and c.status in ('paid','draft','pending_payment','pending_review') and c.starts_at<=now()),
 ('Débit sans rapprochement',c.receipt is null and exists(select from ledger_transactions t where (t.banner_campaign_id=c.id or t.idempotency_key=coalesce(nullif(c.idempotency_key,''),'BANNER-'||c.id::text)) and t.status='posted' and t.tx_type='banner_campaign' and not exists(select from ledger_transactions r where r.reverses_transaction_id=t.id and r.status='posted'))),
 ('Retard de diffusion',c.status='scheduled' and c.starts_at<now()-interval '1 minute'),
 ('Diffusion expirée',c.status='active' and c.ends_at<now()-interval '1 minute'),
 ('Bannière inactive',c.status='active' and c.starts_at<=now() and c.ends_at>now() and not exists(select from marketplace_banners b where b.banner_campaign_id=c.id and b.is_active)),
 ('Réservation incohérente',c.status in ('scheduled','active') and (c.slot_enabled is not true or c.ends_at<=c.starts_at or (c.price>0 and c.receipt is null) or (c.booked_at is not null and not public.banner_window_free(c.placement_code,c.id,c.starts_at,c.ends_at,c.capacity)))),
 ('Remboursement à vérifier',c.receipt is not null and c.status in ('rejected','cancelled')),
 ('Vérification indisponible',c.studio_review->>'decision'='human' and c.studio_review->>'reason' ilike '%indisponible%')
) inc(issue,flag) where inc.flag;
revoke all on public.ads_incidents from public,anon,authenticated;
grant select on public.ads_incidents to service_role;
commit;