begin;
alter table public.trust_cash_receipts drop constraint trust_cash_receipts_order_id_key;
create index trust_cash_order on public.trust_cash_receipts(order_id);
create or replace function public.trust_cash_collect() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders;
begin
 if new.payment_status is distinct from 'cod_collected' or old.payment_status='cod_collected' then return new;end if;
 if exists(select from public.trust_cash_receipts where order_id=new.id) then
  if old.payment_status is distinct from 'cod_pending' or new.cod_amount is distinct from old.cod_expected_amount
   or new.cod_amount is distinct from (select sum(gross) from public.trust_cash_receipts where order_id=new.id)
   or exists(select from public.delivery_orders m2 where m2.order_id=new.id and m2.status not in ('failed','cancelled','returned_to_seller')
     and not exists(select from public.trust_cash_receipts where delivery_id=m2.id and gross=m2.delivery_fee and driver_id=m2.driver_id))
  then raise exception 'CASH_TOTAL';end if;
  return new;
 end if;
 if not exists(select from public.delivery_orders where order_id=new.id and mode='ibxpress_driver') then return new;end if;
 select * into strict m from public.delivery_orders where order_id=new.id and status not in ('cancelled','failed','returned_to_seller') for update;
 if m.mode<>'ibxpress_driver' or m.status not in ('driver_arrived_delivery','delivery_verification')
  or old.payment_status is distinct from 'cod_pending' or new.currency is distinct from 'XOF' or m.currency is distinct from 'XOF'
  or new.cod_amount is distinct from old.cod_expected_amount or new.cod_amount is distinct from m.delivery_fee
  or new.cod_amount<>trunc(new.cod_amount) or m.platform_fee<>trunc(m.platform_fee) or m.driver_amount<>trunc(m.driver_amount)
  or not exists(select from public.delivery_drivers where id=m.driver_id and user_id=new.cod_collected_by)
 then raise exception 'CASH_REVIEW_REQUIRED';end if;
 perform from public.delivery_drivers where id=m.driver_id for update;
 insert into public.trust_cash_receipts(delivery_id,order_id,driver_id,gross,commission,net,collected_at)
 values(m.id,new.id,m.driver_id,new.cod_amount,m.platform_fee,m.driver_amount,new.cod_collected_at);
 return new;
end $$;

-- Les écarts ne se transforment jamais en paiement ni en crédit.
create table public.trust_cash_incident(
 mission uuid primary key references public.delivery_orders,actor uuid not null,reason text not null check(length(trim(reason)) between 1 and 500),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.trust_cash_incident enable row level security;
revoke all on public.trust_cash_incident from public,anon,authenticated,service_role;
grant select on public.trust_cash_incident to service_role;
create function public.trust_parcel_cash(p_order uuid,p_mission uuid,p_actor uuid default null,p_amount bigint default null,p_reason text default null)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders;m public.delivery_orders;r public.trust_cash_receipts;inc public.trust_cash_incident;
begin
 select * into strict o from public.orders where id=p_order for update;
 perform from public.delivery_orders where order_id=o.id order by id for update;
 select * into strict m from public.delivery_orders where id=p_mission and order_id=o.id and buyer_id=o.user_id;
 if o.payment_status not in ('cod_pending','cod_collected') or o.currency is distinct from 'XOF' or o.cod_incident is not null
  or m.status in ('failed','cancelled','returned_to_seller') or o.cod_expected_amount is null
  or o.cod_expected_amount is distinct from (select sum(delivery_fee) from public.delivery_orders where order_id=o.id and status not in ('failed','cancelled','returned_to_seller'))
  or exists(select from public.delivery_orders u where u.order_id=o.id and u.status not in ('failed','cancelled','returned_to_seller') and
    (u.mode<>'ibxpress_driver' or u.buyer_id<>o.user_id or u.currency<>'XOF' or u.delivery_fee is null or u.delivery_fee<=0 or u.delivery_fee<>trunc(u.delivery_fee)
     or u.platform_fee<>trunc(u.platform_fee) or u.driver_amount<>trunc(u.driver_amount) or u.delivery_fee<>u.platform_fee+u.driver_amount))
  then raise exception 'CASH_MANIFEST';end if;
 select * into r from public.trust_cash_receipts where delivery_id=m.id;
 select * into inc from public.trust_cash_incident where mission=m.id;
 if p_actor is not null then
  perform from public.delivery_drivers where id=m.driver_id and user_id=p_actor for update;
  if not found or (p_amount is null)=(p_reason is null) or (p_amount is not null and p_amount<>m.delivery_fee)
  then raise exception 'CASH_ACTOR_OR_AMOUNT';end if;
  if r.receipt is not null then
   if r.gross is distinct from p_amount or r.driver_id<>m.driver_id then raise exception 'CASH_REPLAY';end if;
  elsif inc.actor is not null then
   if inc.reason is distinct from p_reason or inc.actor<>p_actor then raise exception 'CASH_REPLAY';end if;
  elsif o.payment_status is distinct from 'cod_pending' or m.status not in ('driver_arrived_delivery','delivery_verification') then
   raise exception 'CASH_STAGE';
  elsif p_reason is not null then
   insert into public.trust_cash_incident(mission,actor,reason) values(m.id,p_actor,p_reason) returning * into inc;
   insert into public.delivery_incidents(delivery_id,driver_id,incident_type,description,reported_by,detected_by)
    values(m.id,m.driver_id,'payment_issue',p_reason,p_actor,'driver');
  else
   insert into public.trust_cash_receipts(delivery_id,order_id,driver_id,gross,commission,net,collected_at)
    values(m.id,o.id,m.driver_id,p_amount,m.platform_fee,m.driver_amount,clock_timestamp()) returning * into r;
   if (select sum(gross) from public.trust_cash_receipts where order_id=o.id)=o.cod_expected_amount then
    update public.orders set payment_status='cod_collected',cod_amount=cod_expected_amount,cod_collected_at=r.collected_at,cod_collected_by=case when (select count(distinct driver_id) from public.trust_cash_receipts where order_id=o.id)=1 then p_actor end where id=o.id;
   end if;
  end if;
 end if;
 if o.payment_status='cod_collected' and r.receipt is null then raise exception 'CASH_REVIEW_REQUIRED';end if;
 return jsonb_build_object('id',o.id,'payment_status',case when r.receipt is null then 'cod_pending' else 'cod_collected' end,
 'cod_expected_amount',m.delivery_fee,'currency',m.currency,'cod_amount',r.gross,'cod_collected_at',r.collected_at,'cod_incident',inc.reason);
end $$;
revoke all on function public.trust_parcel_cash(uuid,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.trust_parcel_cash(uuid,uuid,uuid,bigint,text) to service_role;
create function public.trust_cash_identity() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.trust_cash_receipts where delivery_id=old.id) and
 (old.order_id,old.driver_id,old.seller_id,old.buyer_id,old.mode,old.currency,old.delivery_fee,old.platform_fee,old.driver_amount)
 is distinct from (new.order_id,new.driver_id,new.seller_id,new.buyer_id,new.mode,new.currency,new.delivery_fee,new.platform_fee,new.driver_amount)
 then raise exception 'CASH_RECEIPT_IMMUTABLE';end if;
 return new;
end $$;
revoke all on function public.trust_cash_identity() from public,anon,authenticated;
create trigger trust_cash_identity before update on public.delivery_orders for each row execute function public.trust_cash_identity();
commit;
