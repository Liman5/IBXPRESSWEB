-- Le chemin historique de 113 et 116 ne sait traiter que la vente entière.
-- Une seule sortie possible par achat, même avec des clés de requête différentes.
begin;
create table public.trust_legacy_outcomes(
 order_id uuid primary key references public.orders,
 purchase uuid not null unique references public.ledger_transactions,
 result uuid not null unique references public.ledger_transactions,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.trust_legacy_outcomes enable row level security;
revoke all on public.trust_legacy_outcomes from public,anon,authenticated,service_role;
grant select on public.trust_legacy_outcomes to service_role;
create trigger trust_legacy_locked before update or delete on public.trust_legacy_outcomes for each row execute function public.trust_protect();

create function public.trust_legacy_check() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders; sale public.ledger_transactions; m public.delivery_orders; original public.ledger_entries;
begin
 if new.order_id is null then raise exception 'ORDER_REQUIRED';end if;
 if exists(select from public.trust_order_terms where order_id=new.order_id) then
  if new.tx_type='refund' then
   if exists(select from public.trust_execution x join public.trust_lines l on l.resolution_tx=x.reservation
    where x.posting=new.id and x.status='confirmed' and x.amount=new.amount and x.route='original'
    and l.order_id=new.order_id and l.hold_tx is not null and new.currency='XOF' and new.status='posted') then return new;end if;
  end if;
  if new.tx_type<>'sale_release' or not exists(select from public.trust_lines where order_id=new.order_id
    and release_tx=new.id and net=new.amount and hold_tx is null)
   then raise exception 'USE_PROTECTED_LINES';end if;
  return new;
 end if;
 select * into strict o from public.orders where id=new.order_id for update;
 select * into strict sale from public.ledger_transactions where id=o.wallet_transaction_id and order_id=o.id
   and tx_type='purchase' and status='posted' and currency=new.currency and created_by=o.user_id for share;
 if new.status<>'posted' or new.amount<=0 or new.amount>sale.amount or exists(
   select from public.ledger_transactions where id<>new.id and order_id=o.id
   and tx_type in ('sale_release','refund','dispute_hold','dispute_release','correction'))
  then raise exception 'RECONCILE_FIRST';end if;
 insert into public.trust_legacy_outcomes(order_id,purchase,result) values(o.id,sale.id,new.id);
 if new.tx_type='refund' then
  if new.amount<>sale.amount or exists(
    select account_id from public.ledger_entries where transaction_id in(sale.id,new.id)
    group by account_id having sum(case when direction='debit' then amount else -amount end)<>0)
   or (select sum(amount) from public.ledger_entries where transaction_id=new.id and direction='credit') is distinct from sale.amount
   then raise exception 'INVALID_REVERSAL';end if;
 else
  select * into strict m from public.delivery_orders where order_id=o.id for update;
  if m.status<>'delivered' or m.delivered_at is null or m.buyer_id is distinct from o.user_id
    or m.currency<>new.currency or o.payment_status is null or o.payment_status not in ('paid','cod_collected')
    or not exists(select from public.order_items where order_id=o.id)
    or exists(select from public.order_items where order_id=o.id and seller_id is distinct from m.seller_id)
    or exists(select from public.delivery_disputes where delivery_id=m.id and status in ('open','investigating','awaiting_info'))
    or exists(select from public.delivery_incidents where delivery_id=m.id and status not in ('resolved','rejected','closed'))
    or exists(select from public.delivery_returns where delivery_id=m.id and status<>'cancelled')
   then raise exception 'SALE_REVIEW_REQUIRED';end if;
  select e.* into strict original from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id
   join public.wallets w on w.id=a.wallet_id join public.seller_profiles s on s.user_id=w.owner_id
   where e.transaction_id=sale.id and e.direction='credit' and a.kind='pending' and w.wallet_type='seller' and s.id=m.seller_id;
  if new.amount>original.amount or (o.payment_method='cash_on_delivery' and new.amount<>original.amount)
    or (o.payment_method is distinct from 'cash_on_delivery' and m.seller_amount is distinct from new.amount)
    or (select count(*) from public.ledger_entries where transaction_id=new.id)<>2
    or not exists(select from public.ledger_entries where transaction_id=new.id and account_id=original.account_id
        and amount=new.amount and direction='debit')
    or not exists(select from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id
        join public.wallet_accounts b on b.wallet_id=a.wallet_id and b.currency=a.currency
        where b.id=original.account_id and e.transaction_id=new.id and a.kind='available' and e.amount=new.amount and e.direction='credit')
   then raise exception 'INVALID_SELLER_RELEASE';end if;
 end if;
 return new;
end $$;
create constraint trigger trust_legacy_outcome after insert on public.ledger_transactions deferrable initially deferred
 for each row when(new.tx_type in ('sale_release','refund')) execute function public.trust_legacy_check();
revoke all on function public.trust_legacy_check() from public,anon,authenticated;
commit;
