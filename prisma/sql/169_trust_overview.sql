begin;
create index trust_dispute_period on public.delivery_disputes(created_at desc,id);
create index trust_expiry on public.driver_documents(expires_at) where expires_at is not null;
create index trust_incidents_period on public.delivery_incidents(created_at);
create index trust_risk_period on public.risk_events(created_at);
do $$begin
 if to_regclass('public.reconciliation_records') is not null then
  create index trust_reconciliation_period on public.reconciliation_records(created_at);
 end if;
end$$;
create function public.trust_reconciliation_count(p_since timestamptz) returns bigint
 language plpgsql stable security invoker set search_path=pg_catalog,public as $$
begin
 if to_regclass('public.reconciliation_records') is null then return null;end if;
 return (select count(*) from public.reconciliation_records where created_at>=p_since and status in ('mismatch','investigating'));
end $$;
revoke all on function public.trust_reconciliation_count(timestamptz) from public,anon,authenticated;
grant execute on function public.trust_reconciliation_count(timestamptz) to service_role;
create function public.trust_overview(p_since timestamptz) returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $$
 select jsonb_build_object(
 'Nouveaux dossiers',count(*) filter(where status='open'),
 'En instruction',count(*) filter(where status in ('investigating','awaiting_info')),
 'Résolus',count(*) filter(where status='resolved'),
 'Incidents de livraison',(select count(*) from public.delivery_incidents where created_at>=p_since),
 'Signaux de risque',(select count(*) from public.risk_events where created_at>=p_since),
 'Rapprochements à vérifier',public.trust_reconciliation_count(p_since),
 'Contestations reçues',(select count(*) from public.trust_appeals where created_at>=p_since),
 'Décisions de remboursement approuvées',(select count(*) from public.trust_decisions where decided_at>=p_since and outcome='refund' and state in ('approved','upheld')),
 'Mesures disciplinaires approuvées',(select count(*) from public.trust_decisions where decided_at>=p_since and outcome in ('warning','restriction','suspend','exclude') and state in ('approved','upheld')),
 'Justificatifs en attente actuellement',(select count(*) from public.driver_documents where status='pending'),
 'Justificatifs expirés actuellement',(select count(*) from public.driver_documents where status='expired' or expires_at<=statement_timestamp()),
 'Sous litige actuellement · FCFA',(select coalesce(sum(net),0) from public.trust_lines where hold_tx is not null and resolution_tx is null),
 'Commissions dues actuellement · FCFA',(select coalesce(sum(commission),0) from public.trust_cash_receipts)-(select coalesce(sum(amount),0) from public.trust_cash_settlements)
 ) from public.delivery_disputes where created_at>=p_since
$$;
revoke all on function public.trust_overview(timestamptz) from public,anon,authenticated;
grant execute on function public.trust_overview(timestamptz) to service_role;
commit;
