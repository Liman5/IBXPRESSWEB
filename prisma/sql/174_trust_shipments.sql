begin;
-- Le manifeste du vendeur précise les quantités expédiées quand une boutique prépare plusieurs colis.
create table public.trust_parcels(
 mission uuid references public.delivery_orders, original_item uuid references public.order_items,
 quantity int not null check(quantity>0), author uuid not null, primary key(mission,original_item)
);
create table public.trust_freight(
 mission uuid primary key references public.delivery_orders, source uuid not null references public.ledger_transactions,
 driver_amount bigint not null check(driver_amount>=0), commission bigint not null check(commission>=0),
 sale_percent numeric not null check(sale_percent between 0 and 50),gross bigint not null check(gross=driver_amount+commission), currency text not null check(currency='XOF')
);
create table public.trust_claim_receipts(
 actor uuid not null, reference uuid not null, mission uuid not null references public.delivery_orders,
 selection jsonb not null, category text not null, reason text not null, dispute uuid not null references public.delivery_disputes,
 frozen boolean not null, created_at timestamptz not null default now(),primary key(actor,reference)
);
alter table public.trust_parcels enable row level security;
alter table public.trust_freight enable row level security;
alter table public.trust_claim_receipts enable row level security;
revoke all on public.trust_parcels,public.trust_freight,public.trust_claim_receipts from public,anon,authenticated,service_role;
grant select on public.trust_parcels,public.trust_freight,public.trust_claim_receipts to service_role;
create trigger trust_locked_freight before update or delete on public.trust_freight for each row execute function public.trust_protect();
create trigger trust_locked_claim before update or delete on public.trust_claim_receipts for each row execute function public.trust_protect();
create function public.trust_pack(p_actor uuid,p_mission uuid,p_items jsonb) returns void
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders; o public.orders; piece record;
begin
 select * into strict m from public.delivery_orders where id=p_mission;
 select * into strict o from public.orders where id=m.order_id for update;
 select * into strict m from public.delivery_orders where id=p_mission and order_id=o.id for update;
 if not exists(select from public.seller_profiles where id=m.seller_id and user_id=p_actor and not is_banned and application_status='approved')
 or o.wallet_transaction_id is not null or o.payment_status='paid' or m.status not in ('created','waiting_for_driver')
 or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'PACK_DENIED';end if;
 delete from public.trust_parcels where mission=p_mission;
 for piece in select * from jsonb_to_recordset(p_items) x(id uuid,qty int) order by id loop
  if not exists(select from public.order_items i where id=piece.id and order_id=o.id and seller_id=m.seller_id
   and quantity>=piece.qty+coalesce((select sum(quantity) from public.trust_parcels where original_item=i.id),0))
   then raise exception 'INVALID_QUANTITY';end if;
  insert into public.trust_parcels values(m.id,piece.id,piece.qty,p_actor);
 end loop;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'shipment.pack',jsonb_build_object('mission',m.id,'lines',p_items));
end $$;

-- Le montant payé provient uniquement des lignes de commande, de la remise et des frais serveur.
create function public.trust_purchase(p_actor uuid,p_order uuid,p_expected bigint,p_rate numeric)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders; promo public.seller_promos; m public.delivery_orders; row_item public.order_items;
 x record; gross bigint; net bigint; base bigint; total bigint:=0; eligible bigint:=0; shipping bigint:=0;
 cum numeric:=0; before_discount numeric:=0; discount bigint; part bigint; fees bigint:=0; charged bigint:=0;
 buyer uuid; platform uuid; acct uuid; entries jsonb:='[]'; alloc jsonb:='[]'; tx public.ledger_transactions; src bigint;
begin
 select * into strict o from public.orders where id=p_order and user_id=p_actor for update;
 if o.currency is distinct from 'XOF' or o.total_amount is distinct from p_expected or p_expected<=0 or
 p_rate is null or p_rate not between 0 and 50 or not exists(select from public.trust_order_terms where order_id=o.id)
 then raise exception 'PAYMENT_REVIEW';end if;
 if o.wallet_transaction_id is not null then
  if exists(select from public.ledger_transactions where id=o.wallet_transaction_id and status='posted' and amount=p_expected
    and idempotency_key='TS-BUY-'||o.id::text and created_by=p_actor and order_id=o.id and tx_type='purchase') and exists(select from public.trust_freight where source=o.wallet_transaction_id and sale_percent=p_rate)
   then return o.wallet_transaction_id;end if;
  raise exception 'PURCHASE_CONFLICT';
 end if;
 if o.payment_status::text not in ('unpaid','pending') or o.status::text in ('cancelled','refunded')
  or o.payment_method::text='cash_on_delivery' or o.cod_expected_amount>0 then raise exception 'PAYMENT_STATE';end if;
 perform from public.delivery_orders where order_id=o.id order by id for update;
 perform from public.order_items where order_id=o.id order by id for share;
 if not found then raise exception 'EMPTY_ORDER';end if;
 if o.discount_amount<>trunc(o.discount_amount) then raise exception 'XOF_INTEGER_REQUIRED';end if;
 discount:=coalesce(o.discount_amount,0);
 if discount>0 then
  select * into strict promo from public.seller_promos where upper(code)=upper(o.promo_code) for share;
  select sum(i.total_price) into eligible from public.order_items i where i.order_id=o.id and i.seller_id=promo.seller_id
    and (coalesce(cardinality(promo.product_ids),0)=0 or i.product_id=any(promo.product_ids));
  if eligible is null or eligible<discount then raise exception 'DISCOUNT_MISMATCH';end if;
 end if;
 for m in select * from public.delivery_orders where order_id=o.id order by id loop
  if m.buyer_id<>p_actor or m.currency<>'XOF' or m.status in ('delivered','cancelled','failed','returned_to_seller')
   or m.delivery_fee is null or m.delivery_fee<>trunc(m.delivery_fee) or m.driver_amount is null or m.platform_fee is null
   or m.driver_amount<>trunc(m.driver_amount) or m.platform_fee<>trunc(m.platform_fee)
   or (m.delivery_fee>0 and (m.mode<>'ibxpress_driver' or m.driver_amount+m.platform_fee<>m.delivery_fee))
   or (m.delivery_fee=0 and (m.driver_amount<>0 or m.platform_fee<>0))
   then raise exception 'SHIPPING_REVIEW';end if;
  shipping:=shipping+m.delivery_fee;
  if (select count(*) from public.delivery_orders where order_id=o.id and seller_id=m.seller_id)=1 and
    not exists(select from public.trust_parcels where mission=m.id) then
   insert into public.trust_parcels select m.id,id,quantity,p_actor from public.order_items where order_id=o.id and seller_id=m.seller_id;
  end if;
  if not exists(select from public.trust_parcels where mission=m.id) then raise exception 'PACK_REQUIRED';end if;
 end loop;
 for row_item in select * from public.order_items where order_id=o.id order by id loop
  if row_item.quantity<=0 or row_item.total_price<=0 or row_item.currency is distinct from 'XOF'
   or row_item.total_price<>trunc(row_item.total_price) or row_item.quantity is distinct from
    (select sum(p.quantity) from public.trust_parcels p join public.delivery_orders d on d.id=p.mission
      where p.original_item=row_item.id and d.seller_id=row_item.seller_id and d.order_id=o.id)
   then raise exception 'INCOMPLETE_MANIFEST';end if;
  base:=row_item.total_price;
  if discount>0 and row_item.seller_id=promo.seller_id and
   (coalesce(cardinality(promo.product_ids),0)=0 or row_item.product_id=any(promo.product_ids)) then
   base:=base-(round((before_discount+row_item.total_price)*discount/eligible)-round(before_discount*discount/eligible));
   before_discount:=before_discount+row_item.total_price;
  end if;
  select user_id into strict acct from public.seller_profiles where id=row_item.seller_id and application_status='approved' and not is_banned for share;
  if acct=p_actor then raise exception 'SELF_PURCHASE';end if;
  acct:=public.wallet_account((public.wallet_for_user(acct,'seller','XOF')).id,'pending','XOF');
  cum:=0;
  for x in select * from public.trust_parcels where original_item=row_item.id order by mission loop
   gross:=round((cum+x.quantity)*base/row_item.quantity)-round(cum*base/row_item.quantity);
   part:=round((cum+x.quantity)*row_item.total_price/row_item.quantity)-round(cum*row_item.total_price/row_item.quantity);
   cum:=cum+x.quantity;
   net:=gross-(round((charged+gross)*p_rate/100)-round(charged*p_rate/100));
   if net<x.quantity or gross>part then raise exception 'AMOUNT_REVIEW';end if;
   alloc:=alloc||jsonb_build_object('item',row_item.id,'mission',x.mission,'seller',row_item.seller_id,'account',acct,
      'qty',x.quantity,'gross',gross,'net',net,'discount',part-gross);
   charged:=charged+gross;fees:=fees+gross-net;
  end loop;
  total:=total+row_item.total_price;
 end loop;
 if charged<>total-discount or charged+shipping<>p_expected or jsonb_array_length(alloc)>100 then raise exception 'ORDER_MISMATCH';end if;
 buyer:=public.wallet_account((public.wallet_for_user(p_actor,'customer','XOF')).id,'available','XOF');
 platform:=(public.wallet_for_user(null,'platform','XOF')).id;
 entries:=jsonb_build_array(jsonb_build_object('account_id',buyer,'direction','debit','amount',p_expected));
 for x in select account,sum(y.net) n from jsonb_to_recordset(alloc) y(account uuid,net bigint) group by account order by account loop
  entries:=entries||jsonb_build_object('account_id',x.account,'direction','credit','amount',x.n);
 end loop;
 if fees>0 then entries:=entries||jsonb_build_object('account_id',public.wallet_account(platform,'fee','XOF'),'direction','credit','amount',fees);end if;
 if shipping>0 then entries:=entries||jsonb_build_object('account_id',public.wallet_account(platform,'available','XOF'),'direction','credit','amount',shipping);end if;
 tx:=public.ledger_post('TS-BUY-'||o.id::text,'purchase',p_expected,'XOF','Commande ventilée',entries,p_order_id=>o.id,p_created_by=>p_actor);
 for x in select * from jsonb_to_recordset(alloc) y(item uuid,mission uuid,seller uuid,account uuid,qty int,gross bigint,net bigint,discount bigint) loop
  select id into strict src from public.ledger_entries where transaction_id=tx.id and account_id=x.account and direction='credit';
  insert into public.trust_lines(item_id,original_item,order_id,seller_id,pending,source,quantity,gross,net,mission,allocated,discount)
  values(gen_random_uuid(),x.item,o.id,x.seller,x.account,src,x.qty,x.gross,x.net,x.mission,true,x.discount);
 end loop;
 insert into public.trust_freight select id,tx.id,driver_amount,platform_fee,p_rate,delivery_fee,currency from public.delivery_orders where order_id=o.id;
 update public.orders set payment_method='wallet',payment_status='paid',paid_at=now(),wallet_transaction_id=tx.id where id=o.id;
 return tx.id;
end $$;
-- Scission déterministe, le centime de répartition reste sur le reliquat XOF.
create function public.trust_claim_parts(p_actor uuid,p_mission uuid,p_selection jsonb,p_reason text,p_category text,p_reference uuid)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders; rec public.trust_claim_receipts; l public.trust_lines; part record;
 d uuid; n bigint; g bigint; rebate bigint; v_freeze boolean; preview boolean;
begin
 select * into strict m from public.delivery_orders where id=p_mission and buyer_id=p_actor and status='delivered' for update;
 if p_reference is null or coalesce(length(trim(p_reason)),0) not between 5 and 250 or p_category not in
 ('not_delivered','not_as_described','damaged','late','wrong_amount','driver_conduct','other') or
 jsonb_typeof(p_selection)<>'array' or jsonb_array_length(p_selection) not between 1 and 100 or
 (select count(distinct x->>'id') from jsonb_array_elements(p_selection) x)<>jsonb_array_length(p_selection) then raise exception 'INVALID_CLAIM';end if;
 select * into rec from public.trust_claim_receipts where actor=p_actor and reference=p_reference;
 if found then
  if (rec.mission,rec.selection,rec.category,rec.reason) is distinct from (p_mission,p_selection,p_category,p_reason)
   then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('dispute',rec.dispute,'frozen',rec.frozen);
 end if;
 insert into public.delivery_disputes(delivery_id,opened_by,opener_role,category,subject,status)
 values(m.id,p_actor,'buyer',p_category,trim(p_reason),'open') returning id into d;
 for part in select * from jsonb_to_recordset(p_selection) x(id uuid,qty int) order by id loop
  select * into strict l from public.trust_lines where item_id=part.id and mission=m.id and seller_id=m.seller_id and order_id=m.order_id for update;
  if part.qty is null or part.qty not between 1 and l.quantity or l.dispute is not null or l.delivered_at is null then raise exception 'INVALID_ITEM';end if;
  preview:=l.release_tx is null and clock_timestamp()<l.protected_until;
  if v_freeze is not null and v_freeze<>preview then raise exception 'MIXED_TIMING';end if;
  v_freeze:=preview;
  if v_freeze and part.qty<l.quantity then
   n:=floor(l.net::numeric*part.qty/l.quantity);
   g:=n+floor((l.gross-l.net)::numeric*part.qty/l.quantity);
   rebate:=floor(l.discount::numeric*part.qty/l.quantity);
   insert into public.trust_lines(item_id,original_item,order_id,seller_id,pending,source,quantity,gross,net,discount,mission,
     delivered_at,protected_until,due_at,confirmed_at,allocated)
   values(gen_random_uuid(),l.original_item,l.order_id,l.seller_id,l.pending,l.source,l.quantity-part.qty,l.gross-g,l.net-n,
    l.discount-rebate,m.id,l.delivered_at,l.protected_until,l.due_at,l.confirmed_at,l.allocated);
   update public.trust_lines set quantity=part.qty,net=n,gross=g,discount=rebate where item_id=l.item_id;
  end if;
  if v_freeze then perform public.trust_move_line(l.item_id,d,p_actor);
  else
   update public.trust_lines set dispute=d where item_id=l.item_id;
  end if;
 end loop;
 insert into public.trust_claim_receipts(actor,reference,mission,selection,category,reason,dispute,frozen)
 values(p_actor,p_reference,m.id,p_selection,p_category,p_reason,d,v_freeze);
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'claim.open',jsonb_build_object('case',d,'frozen',v_freeze,'mission',m.id));
 return jsonb_build_object('dispute',d,'frozen',v_freeze);
end $$;
-- Le financement des gains numériques doit exister avant le premier crédit.
create function public.trust_driver_source() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.trust_lines where mission=new.delivery_id and allocated) and
  not exists(select from public.trust_freight f join public.ledger_transactions t on t.id=f.source
  join public.delivery_orders d on d.id=f.mission where f.mission=new.delivery_id and t.status='posted'
  and t.order_id=d.order_id and d.driver_id=new.driver_id and f.driver_amount=new.amount and f.currency=new.currency)
 then raise exception 'UNFUNDED_DRIVER';end if;
 return new;
end $$;
create trigger trust_driver_source before insert or update of amount,driver_id on public.delivery_payouts for each row execute function public.trust_driver_source();
revoke all on function public.trust_purchase(uuid,uuid,bigint,numeric),public.trust_claim_parts(uuid,uuid,jsonb,text,text,uuid),public.trust_pack(uuid,uuid,jsonb),public.trust_driver_source() from public,anon,authenticated;
grant execute on function public.trust_purchase(uuid,uuid,bigint,numeric),public.trust_claim_parts(uuid,uuid,jsonb,text,text,uuid),public.trust_pack(uuid,uuid,jsonb) to service_role;
commit;
