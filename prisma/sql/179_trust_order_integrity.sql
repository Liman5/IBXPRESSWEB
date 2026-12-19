begin;
-- Maintien de la signature historique. Le verrou de commande couvre aussi la mise à jour de son état.
alter function public.wallet_charge_order(uuid,uuid,uuid,numeric,numeric,text,text) rename to wallet_charge_legacy;
revoke all on function public.wallet_charge_legacy(uuid,uuid,uuid,numeric,numeric,text,text) from public,anon,authenticated,service_role;
create function public.wallet_charge_order(p_order_id uuid,p_buyer_id uuid,p_seller_id uuid,p_amount numeric,
 p_platform_fee numeric,p_idempotency_key text,p_currency text default 'XOF')
 returns public.ledger_transactions language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders; tx public.ledger_transactions; seller uuid;
begin
 select * into strict o from public.orders where id=p_order_id and user_id=p_buyer_id for update;
 if p_currency is distinct from 'XOF' or o.currency is distinct from p_currency or p_amount is distinct from o.total_amount
 or p_amount is null or p_amount<=0 or p_amount<>trunc(p_amount) or p_platform_fee is null or p_platform_fee<>trunc(p_platform_fee)
 or p_platform_fee<0 or p_platform_fee>=p_amount or p_idempotency_key is distinct from 'ORD-'||o.id
 or exists(select from public.trust_order_terms where order_id=o.id) then raise exception 'ORDER_MISMATCH';end if;
 select user_id into strict seller from public.seller_profiles where id=p_seller_id and user_id<>p_buyer_id and not is_banned and application_status='approved' for share;
 perform from public.order_items where order_id=o.id order by id for share;
 if not found or exists(select from public.order_items where order_id=o.id and seller_id is distinct from p_seller_id)
 then raise exception 'SELLER_MISMATCH';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,123));
 select * into tx from public.ledger_transactions where idempotency_key=p_idempotency_key;
 if found then
  if tx.id is distinct from o.wallet_transaction_id or tx.order_id is distinct from o.id or tx.created_by is distinct from p_buyer_id
  or tx.amount<>p_amount or tx.status<>'posted' or tx.tx_type<>'purchase' or tx.currency<>p_currency or not exists(
   select from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id join public.wallets w on w.id=a.wallet_id
   where e.transaction_id=tx.id and w.owner_id=seller and a.kind='pending' and e.direction='credit' and e.amount=p_amount-p_platform_fee)
  then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return tx;
 end if;
 if o.wallet_transaction_id is not null or coalesce(o.payment_status::text,'') not in ('unpaid','pending')
  or o.status::text in ('cancelled','refunded') or coalesce(o.cod_expected_amount,0)>0 or o.payment_method='cash_on_delivery'
  or exists(select from public.ledger_transactions where order_id=o.id and tx_type='purchase') then raise exception 'PAYMENT_STATE';end if;
 tx:=public.wallet_charge_legacy(o.id,p_buyer_id,p_seller_id,p_amount,p_platform_fee,p_idempotency_key,p_currency);
 update public.orders set payment_method='wallet',payment_status='paid',paid_at=clock_timestamp(),wallet_transaction_id=tx.id where id=o.id;
 return tx;
end $$;
revoke all on function public.wallet_charge_order(uuid,uuid,uuid,numeric,numeric,text,text) from public,anon,authenticated;
grant execute on function public.wallet_charge_order(uuid,uuid,uuid,numeric,numeric,text,text) to service_role;
create function public.trust_withdrawal_limits() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb;
begin
 select values_json into cfg from public.trust_config;
 if cfg is not null and (new.amount>coalesce((cfg->>'maxWithdrawal')::int,0) or not exists(select from public.trust_beneficiaries b
  where b.id=new.destination_id and b.owner_id=new.requested_by and b.revoked_at is null
  and b.verified_at+make_interval(hours=>(cfg->>'cooldown')::int)<=clock_timestamp())) then raise exception 'WITHDRAWAL_LIMIT';end if;
 return new;
end $$;
create trigger trust_limit_withdraw before insert on public.wallet_withdrawals for each row execute function public.trust_withdrawal_limits();
revoke all on function public.trust_withdrawal_limits() from public,anon,authenticated;
commit;
