-- Requiert les RPC 65, le pont 72, les missions 157 et les protections 164.
begin;
do $$
declare fn regprocedure;
begin
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('admin_purge_audit','admin_write_off_orders','chat_archive_inactive',
 'delivery_apply_transition','delivery_purge_locations','delivery_purge_notifications','delivery_refresh_driver_load',
 'delivery_release_assignment','delivery_requeue_mission','notifications_purge_expired','refresh_order_status',
 'courier_wallet_owner','seller_wallet_owner','delivery_driver_retake_blocks','delivery_driver_retake_blocked_until')
 loop
  execute format('revoke all on function %s from public,anon,authenticated',fn);
  execute format('grant execute on function %s to service_role',fn);
 end loop;
end $$;
-- Seules les procédures métier peuvent poster dans le journal.
alter function public.ledger_post(text,text,numeric,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,uuid) rename to ledger_post_internal;
revoke all on function public.ledger_post_internal(text,text,numeric,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.ledger_post(
  p_idempotency_key TEXT,
  p_tx_type         TEXT,
  p_amount          NUMERIC,
  p_currency        TEXT,
  p_memo            TEXT,
  p_entries         JSONB,
  p_order_id        UUID DEFAULT NULL,
  p_delivery_id     UUID DEFAULT NULL,
  p_withdrawal_id   UUID DEFAULT NULL,
  p_dispute_id      UUID DEFAULT NULL,
  p_reverses        UUID DEFAULT NULL,
  p_created_by      UUID DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,public
AS $$
declare prior public.ledger_transactions; saved jsonb; requested jsonb;
begin
 if nullif(btrim(p_idempotency_key),'') is null or length(p_idempotency_key)>250 then raise exception 'INVALID_KEY';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,123));
 if upper(p_currency)='XOF' and (p_amount<>trunc(p_amount) or exists(select from jsonb_array_elements(p_entries) e
   where (e->>'amount')::numeric<>trunc((e->>'amount')::numeric))) then raise exception 'XOF_INTEGER_REQUIRED';end if;
 select * into prior from public.ledger_transactions where idempotency_key=p_idempotency_key;
 if found then
  select jsonb_agg(jsonb_build_array(account_id,direction,amount) order by account_id,direction,amount) into saved
   from public.ledger_entries where transaction_id=prior.id;
  select jsonb_agg(jsonb_build_array(a,d,v) order by a,d,v) into requested from
   (select (e->>'account_id')::uuid a,lower(e->>'direction') d,(e->>'amount')::numeric v from jsonb_array_elements(p_entries) e) q;
  if (prior.tx_type,prior.amount,prior.currency,prior.order_id,prior.delivery_id,prior.withdrawal_id,prior.dispute_id,
    prior.reverses_transaction_id,prior.created_by,prior.status,saved) is distinct from
    (p_tx_type,p_amount,upper(p_currency),p_order_id,p_delivery_id,p_withdrawal_id,p_dispute_id,p_reverses,p_created_by,'posted'::text,requested)
    then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return prior;
 end if;
 perform 1 from public.wallet_accounts a where a.id in (select (e->>'account_id')::uuid from jsonb_array_elements(p_entries) e)
 order by a.id for update;
 return public.ledger_post_internal(p_idempotency_key,p_tx_type,p_amount,p_currency,p_memo,p_entries,p_order_id,p_delivery_id,p_withdrawal_id,p_dispute_id,p_reverses,p_created_by);
end $$;
revoke all on function public.ledger_post(text,text,numeric,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke insert,update,delete,truncate on public.wallet_withdrawals,public.wallet_holds,public.wallet_adjustments from public,anon,authenticated;

-- Registre de bénéficiaires fourni exclusivement par une vérification externe.
-- L'empreinte HMAC de la destination et la référence opaque remplacent le numéro.
create table public.trust_beneficiaries(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles,
 method text not null, fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 verified_ref text not null unique, verified_at timestamptz not null,
 available_after timestamptz not null check(available_after>=verified_at),
 revoked_at timestamptz, unique(owner_id,method,fingerprint)
);
create table public.trust_payout_confirmations(
 withdrawal_id uuid primary key references public.wallet_withdrawals,
 provider text not null, external_ref text not null, destination_id uuid not null references public.trust_beneficiaries,
 amount bigint not null check(amount>0), currency text not null check(currency='XOF'), paid boolean not null,
 verified_at timestamptz not null, unique(provider,external_ref)
);
alter table public.trust_beneficiaries enable row level security;
alter table public.trust_payout_confirmations enable row level security;
revoke all on public.trust_beneficiaries,public.trust_payout_confirmations from public,anon,authenticated,service_role;
create trigger trust_payout_immutable before update or delete on public.trust_payout_confirmations for each row execute function public.trust_protect();

create function public.trust_withdraw(p_actor uuid,p_wallet uuid,p_amount bigint,p_method text,p_hint text,p_fingerprint text,p_key text,
 p_score int,p_risk text,p_pin boolean) returns public.wallet_withdrawals
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare w public.wallets; b public.trust_beneficiaries; r public.wallet_withdrawals; reserved record;
 k text:='WD-'||p_actor::text||'-'||p_key;
begin
 if coalesce(p_key,'') !~ '^[a-zA-Z0-9_-]{8,100}$' or p_amount not between 500 and 2000000 or p_amount is null
   or p_pin is not true then raise exception 'WITHDRAWAL_VERIFICATION_REQUIRED';end if;
 select * into strict w from public.wallets where id=p_wallet and owner_id=p_actor and wallet_type in ('seller','courier')
  and currency='XOF' and status='active' for update;
 select * into strict b from public.trust_beneficiaries where owner_id=p_actor and method=p_method and fingerprint=p_fingerprint
  and revoked_at is null and available_after<=clock_timestamp() for share;
 select * into r from public.wallet_withdrawals where idempotency_key=k;
 if found then
  if (r.amount,r.destination_id,r.wallet_id,r.method,r.requested_by) is distinct from
     (p_amount::numeric,b.id,w.id,p_method,p_actor) then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return r;
 end if;
 if w.wallet_type='seller' then
  perform from public.seller_profiles where user_id=p_actor and application_status='approved' and not is_banned for share;
 else
  perform from public.delivery_drivers where user_id=p_actor and status='approved' for share;
 end if;
 if not found then raise exception 'KYC_REQUIRED';end if;
 if (select count(*) from public.wallet_withdrawals where wallet_id=w.id and status in ('pending','processing'))>=3
 or (select count(*) from public.wallet_withdrawals where wallet_id=w.id and status in ('failed','cancelled') and created_at>now()-interval '24 hours')>=3
 then raise exception 'WITHDRAWAL_LIMIT';end if;
 if exists(select from public.ledger_transactions where idempotency_key=k) then raise exception 'RECONCILE_FIRST';end if;
 select * into strict reserved from public.wallet_withdrawal_reserve(w.id,p_amount,k,'Retrait vérifié','XOF');
 insert into public.wallet_withdrawals(reference,wallet_id,requested_by,amount,currency,method,destination_hint,destination_id,
  status,risk_score,risk_level,reauthenticated_at,hold_id,transaction_id,idempotency_key)
 values(public.wallet_next_reference('WD'),w.id,p_actor,p_amount,'XOF',p_method,p_hint,b.id,'pending',p_score,p_risk,
  clock_timestamp(),reserved.hold_id,reserved.transaction_id,k) returning * into r;
 insert into public.wallet_audit_log(actor_id,wallet_id,action,entity_type,entity_id,details)
 values(p_actor,w.id,'withdrawal.request','withdrawal',r.id::text,jsonb_build_object('amount',p_amount,'ledger',reserved.transaction_id));
 return r;
end $$;

create function public.trust_settle(p_id uuid,p_actor uuid,p_state text) returns public.wallet_withdrawals
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.wallet_withdrawals; proof public.trust_payout_confirmations; tx public.ledger_transactions;
begin
 select * into strict r from public.wallet_withdrawals where id=p_id for update;
 if p_state='cancelled' then
  if p_actor is distinct from r.requested_by then raise exception 'NO_ACCESS';end if;
 elsif p_state in ('paid','failed') then
  if p_actor=r.requested_by or not exists(select from public.admins where user_id=p_actor and is_active and
   (level='owner' or 'trust.finance'=any(permissions))) then raise exception 'NO_ACCESS';end if;
  select * into strict proof from public.trust_payout_confirmations where withdrawal_id=p_id and amount=r.amount and currency=r.currency
   and paid=(p_state='paid') and destination_id=r.destination_id and verified_at<=now();
 else raise exception 'INVALID_RESULT';end if;
 if r.status=p_state then return r;end if;
 if (p_state='cancelled' and (r.status<>'pending' or exists(select from public.trust_payout_confirmations where withdrawal_id=p_id)))
  or (p_state<>'cancelled' and r.status<>'processing') then raise exception 'CONFLICTING_RESULT';end if;
 perform from public.wallet_holds where id=r.hold_id and wallet_id=r.wallet_id and kind='withdrawal'
  and status='active' and currency=r.currency and amount=r.amount for update;
 if not found then raise exception 'RESERVATION_MISMATCH';end if;
 if exists(select from public.ledger_transactions where idempotency_key='WD-END-'||p_id::text) then raise exception 'RECONCILE_FIRST';end if;
 tx:=public.wallet_withdrawal_settle(r.wallet_id,r.hold_id,r.amount,p_state='paid','WD-END-'||p_id::text,proof.provider,proof.external_ref,r.currency);
 update public.wallet_withdrawals set status=p_state,provider=proof.provider,provider_reference=proof.external_ref,
  approved_by=p_actor,approved_at=clock_timestamp() where id=p_id returning * into r;
 if p_state='paid' then perform public.wallet_mark_courier_payouts_paid(r.wallet_id,r.amount,proof.external_ref);end if;
 insert into public.wallet_audit_log(actor_id,wallet_id,action,entity_type,entity_id,details) values
 (p_actor,r.wallet_id,'withdrawal.'||p_state,'withdrawal',p_id::text,jsonb_build_object('amount',r.amount,'ledger',tx.id));
 return r;
end $$;
revoke all on function public.wallet_withdrawal_reserve(uuid,numeric,text,text,text),
 public.wallet_withdrawal_settle(uuid,uuid,numeric,boolean,text,text,text,text),
 public.wallet_deposit_topup(uuid,numeric,text,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.trust_withdraw(uuid,uuid,bigint,text,text,text,text,int,text,boolean),public.trust_settle(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.trust_withdraw(uuid,uuid,bigint,text,text,text,text,int,text,boolean),public.trust_settle(uuid,uuid,text) to service_role;
commit;
