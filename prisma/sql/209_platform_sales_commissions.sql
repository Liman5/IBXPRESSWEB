-- 209 — Commission commerciale sur les articles vendus (pas les devises ni la livraison).
-- Aucun recalcul des commandes payées, aucun mouvement de caisse lors de la migration.
begin;
create or replace function public.ibx_sale_valid_overrides(v jsonb) returns boolean
language plpgsql immutable set search_path=pg_catalog,public as $$
begin
 if jsonb_typeof(v) is distinct from 'object' then return false;end if;
 if (select count(*) from jsonb_each(v))>120 then return false;end if;
 return not exists(select from jsonb_each(v) j where
   length(trim(j.key)) not between 1 and 100 or j.key<>trim(j.key)
   or case when jsonb_typeof(j.value)<>'number' then true
   else (j.value::text)::numeric not between 0 and 5000
     or (j.value::text)::numeric<>trunc((j.value::text)::numeric) end);
end $$;
create table if not exists public.ibx_sale_commission_policy(
 singleton boolean primary key default true check(singleton),
 version int not null default 1 check(version>0),
 default_bps int not null default 1000 check(default_bps between 0 and 5000),
 category_bps jsonb not null default '{}' check(public.ibx_sale_valid_overrides(category_bps)),
 actor uuid, updated_at timestamptz not null default clock_timestamp()
);
insert into public.ibx_sale_commission_policy(singleton) values(true) on conflict do nothing;
create table if not exists public.ibx_sale_commission_audit(
 version int primary key, actor uuid not null, before_state jsonb not null, after_state jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.ibx_sale_commission_lines(
 item uuid primary key references public.order_items, order_id uuid not null references public.orders,
 purchase uuid not null references public.ledger_transactions, product uuid not null, seller uuid not null,
 category text, rule_version int not null check(rule_version>0), rate_bps int not null check(rate_bps between 0 and 5000),
 currency text not null check(currency='XOF'), quantity int not null check(quantity>0),
 subtotal bigint not null, discount bigint not null, gross bigint not null, fee bigint not null,
 created_at timestamptz not null default clock_timestamp(),
 check(discount>=0 and subtotal=gross+discount and gross>=quantity and fee>=0 and fee<=gross-quantity)
);
create index if not exists ibx_sale_commission_lines_order on public.ibx_sale_commission_lines(order_id);
create index if not exists ibx_sale_commission_lines_purchase on public.ibx_sale_commission_lines(purchase);
do $$ declare n text; begin
 foreach n in array array['ibx_sale_commission_policy','ibx_sale_commission_audit','ibx_sale_commission_lines'] loop
  execute format('alter table public.%I enable row level security',n);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',n);
  execute format('grant select on public.%I to service_role',n);
 end loop;
end $$;
drop trigger if exists ibx_sale_commission_lines_immutable on public.ibx_sale_commission_lines;
create trigger ibx_sale_commission_lines_immutable before update or delete on public.ibx_sale_commission_lines
 for each row execute function public.trust_protect();
drop trigger if exists ibx_sale_commission_audit_immutable on public.ibx_sale_commission_audit;
create trigger ibx_sale_commission_audit_immutable before update or delete on public.ibx_sale_commission_audit
 for each row execute function public.trust_protect();

create or replace function public.ibx_sale_commission_config(actor_id uuid,expected int,default_rate int,overrides jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.ibx_sale_commission_policy; result public.ibx_sale_commission_policy;
begin
 perform from public.admins where user_id=actor_id and is_active
 and (level in ('owner','admin') or coalesce('platform.manage'=any(permissions),false))
 and (level in ('owner','admin','finance') or coalesce('payouts.manage'=any(permissions),false)) for share;
 if not found then raise exception 'DENIED';end if;
 select * into strict p from public.ibx_sale_commission_policy for update;
 if p.version is distinct from expected then raise exception 'STALE';end if;
 if default_rate is null or default_rate not between 0 and 5000 or not public.ibx_sale_valid_overrides(overrides)
 then raise exception 'INVALID_RATE';end if;
 if exists(select from jsonb_object_keys(overrides) c where not (c=any(array[
 'Electronics','Fashion','Cosmetics','Food & Fast Food','Local Products','Home & Furniture','Phones & Accessories','Beauty & Health',
 'Groceries','Sports','Home & Garden','Accessories'])) and not (p.category_bps?c)
 and not exists(select from public.categories where id=c)
 and not exists(select from public.products where category=c))
 then raise exception 'INVALID_CATEGORY';end if;
 if p.default_bps=default_rate and p.category_bps=overrides then return to_jsonb(p);end if;
 update public.ibx_sale_commission_policy set default_bps=default_rate,category_bps=overrides,
 version=version+1,actor=actor_id,updated_at=clock_timestamp() where singleton and version=p.version returning * into result;
 insert into public.ibx_sale_commission_audit(version,actor,before_state,after_state)
 values(result.version,actor_id,to_jsonb(p),to_jsonb(result));
 return to_jsonb(result);
end $$;
revoke all on function public.ibx_sale_commission_config(uuid,int,int,jsonb) from public,anon,authenticated;
grant execute on function public.ibx_sale_commission_config(uuid,int,int,jsonb) to service_role;

-- Les montants ci-dessous sont calculés exclusivement à partir des lignes de commande et de la
-- remise persistée. Le taux est lu sous verrou partagé, une seule version pour l'intégralité du paiement.
create or replace function public.ibx_sale_commission_plan(target uuid,discount_value numeric,invoice_all boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.ibx_sale_commission_policy;o public.orders;promo public.seller_promos;
 i record;eligible bigint:=0; before_discount bigint:=0; rebate bigint; amount_due bigint; bps int; fee bigint;
 rows jsonb:='[]';gross_total bigint:=0;fee_total bigint:=0;
begin
 select * into strict p from public.ibx_sale_commission_policy for share;
 select * into strict o from public.orders where id=target for update;
 if o.currency is distinct from 'XOF' or discount_value is null or discount_value<0 or discount_value<>trunc(discount_value)
 or (not invoice_all and coalesce(o.discount_amount,0) is distinct from discount_value) then raise exception 'SALE_COMMISSION_MISMATCH';end if;
 perform from public.order_items where order_id=target order by id for share;
 if not found then raise exception 'EMPTY_ORDER';end if;
 perform from public.products v join public.order_items q on q.product_id=v.id and q.order_id=target order by v.id for share of v;
 if exists(select from public.order_items q left join public.products v on v.id=q.product_id and v.seller_id=q.seller_id
  where q.order_id=target and (v.id is null or q.quantity<=0 or q.total_price<=0 or q.total_price<>trunc(q.total_price)
    or q.currency is distinct from 'XOF' or q.total_price<q.quantity)) then raise exception 'SALE_COMMISSION_LINE_INVALID';end if;
 if discount_value>0 then
  if invoice_all then
   select sum(total_price) into eligible from public.order_items where order_id=target;
  else
   select * into strict promo from public.seller_promos where upper(code)=upper(o.promo_code) for share;
   select sum(q.total_price) into eligible from public.order_items q where q.order_id=target and q.seller_id=promo.seller_id
    and (coalesce(cardinality(promo.product_ids),0)=0 or q.product_id=any(promo.product_ids));
  end if;
  if eligible is null or discount_value>eligible then raise exception 'DISCOUNT_MISMATCH';end if;
 end if;
 for i in select q.*,v.category as commission_category from public.order_items q join public.products v on v.id=q.product_id and v.seller_id=q.seller_id
  where q.order_id=target order by q.id loop
  rebate:=0;
  if discount_value>0 and (invoice_all or (i.seller_id=promo.seller_id and (coalesce(cardinality(promo.product_ids),0)=0 or i.product_id=any(promo.product_ids)))) then
   rebate:=round((before_discount+i.total_price)*discount_value/eligible)-round(before_discount*discount_value/eligible);
   before_discount:=before_discount+i.total_price;
  end if;
  amount_due:=i.total_price-rebate;
  if amount_due<i.quantity then raise exception 'SALE_COMMISSION_LINE_INVALID';end if;
  bps:=coalesce((p.category_bps->>i.commission_category)::int,p.default_bps);
  fee:=least(round(amount_due::numeric*bps/10000),amount_due-i.quantity);
  rows:=rows||jsonb_build_object('item',i.id,'product',i.product_id,'seller',i.seller_id,'category',i.commission_category,
   'quantity',i.quantity,'subtotal',i.total_price::bigint,'discount',rebate,'gross',amount_due,'fee',fee,'rate_bps',bps);
  gross_total:=gross_total+amount_due;fee_total:=fee_total+fee;
 end loop;
 if (select sum((x->>'discount')::bigint) from jsonb_array_elements(rows)x) is distinct from discount_value then raise exception 'DISCOUNT_MISMATCH';end if;
 return jsonb_build_object('version',p.version,'default_bps',p.default_bps,'lines',rows,'gross',gross_total,'fee',fee_total);
end $$;
revoke all on function public.ibx_sale_commission_plan(uuid,numeric,boolean) from public,anon,authenticated,service_role;

create or replace function public.ibx_sale_commission_snapshot(target uuid,payment uuid,plan jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select from public.ledger_transactions t where t.id=payment and t.order_id=target and t.tx_type='purchase' and t.status='posted' and t.currency='XOF')
 or (select coalesce(sum(e.amount),0) from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id
    join public.wallets w on w.id=a.wallet_id where e.transaction_id=payment and e.direction='credit' and a.kind='fee' and w.wallet_type='platform')
    is distinct from (plan->>'fee')::numeric
 then raise exception 'SALE_COMMISSION_LEDGER_MISMATCH';end if;
 insert into public.ibx_sale_commission_lines(item,order_id,purchase,product,seller,category,rule_version,rate_bps,currency,quantity,subtotal,discount,gross,fee)
 select x.item,target,payment,x.product,x.seller,x.category,(plan->>'version')::int,x.rate_bps,'XOF',x.quantity,x.subtotal,x.discount,x.gross,x.fee
 from jsonb_to_recordset(plan->'lines') x(item uuid,product uuid,seller uuid,category text,rate_bps int,quantity int,subtotal bigint,discount bigint,gross bigint,fee bigint);
 if (select count(*) from public.ibx_sale_commission_lines where order_id=target and purchase=payment)
 is distinct from (select count(*) from public.order_items where order_id=target)
 then raise exception 'SALE_COMMISSION_SNAPSHOT_MISMATCH';end if;
end $$;
revoke all on function public.ibx_sale_commission_snapshot(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

-- L'ancien champ mission.seller_amount est brut avant remise/commission ; pour une vente nouvelle,
-- la libération conserve la part livraison du vendeur existante et soustrait uniquement les montants
-- figés lors de l'achat. Une ancienne commande (sans instantané) conserve exactement son ancien calcul.
create or replace function public.ibx_sale_legacy_net(target uuid,delivery uuid) returns numeric
language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders; o public.orders; deduction bigint; original_subtotal bigint; n int;
begin
 select * into strict m from public.delivery_orders where id=delivery and order_id=target;
 select * into strict o from public.orders where id=target;
 select count(*),sum(discount+fee),sum(subtotal) into n,deduction,original_subtotal from public.ibx_sale_commission_lines where order_id=target;
 if n=0 then return m.seller_amount;end if;
 if n<>(select count(*) from public.order_items where order_id=target)
 or exists(select from public.ibx_sale_commission_lines where order_id=target and (seller<>m.seller_id or purchase is distinct from o.wallet_transaction_id))
 or m.product_amount is distinct from original_subtotal or m.seller_amount<deduction
 then raise exception 'SALE_COMMISSION_RELEASE_REVIEW';end if;
 return m.seller_amount-deduction;
end $$;
revoke all on function public.ibx_sale_legacy_net(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ibx_sale_legacy_net(uuid,uuid) to service_role;

create or replace function public.trust_purchase(p_actor uuid,p_order uuid,p_expected bigint,p_rate numeric)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders; promo public.seller_promos; m public.delivery_orders; row_item public.order_items;
 x record; gross bigint; net bigint; base bigint; total bigint:=0; eligible bigint:=0; shipping bigint:=0;
 cum numeric:=0; before_discount numeric:=0; discount bigint; part bigint; fees bigint:=0; charged bigint:=0;
 buyer uuid; platform uuid; acct uuid; entries jsonb:='[]'; alloc jsonb:='[]'; tx public.ledger_transactions; src bigint; commission_plan jsonb; commission_line jsonb; line_fee bigint;
begin
 select * into strict o from public.orders where id=p_order and user_id=p_actor for update;
 if o.currency is distinct from 'XOF' or o.total_amount is distinct from p_expected or p_expected<=0 or
 not exists(select from public.trust_order_terms where order_id=o.id)
 then raise exception 'PAYMENT_REVIEW';end if;
 if o.wallet_transaction_id is not null then
  if exists(select from public.ledger_transactions where id=o.wallet_transaction_id and status='posted' and amount=p_expected
    and idempotency_key='TS-BUY-'||o.id::text and created_by=p_actor and order_id=o.id and tx_type='purchase') and (exists(select from public.ibx_sale_commission_lines where purchase=o.wallet_transaction_id) or exists(select from public.trust_freight where source=o.wallet_transaction_id and sale_percent=p_rate))
   then return o.wallet_transaction_id;end if;
  raise exception 'PURCHASE_CONFLICT';
 end if;
 if o.payment_status::text not in ('unpaid','pending') or o.status::text in ('cancelled','refunded')
  or o.payment_method::text='cash_on_delivery' or o.cod_expected_amount>0 then raise exception 'PAYMENT_STATE';end if;
 perform from public.delivery_orders where order_id=o.id order by id for update;
 perform from public.order_items where order_id=o.id order by id for share;
 if not found then raise exception 'EMPTY_ORDER';end if;
 commission_plan:=public.ibx_sale_commission_plan(o.id,coalesce(o.discount_amount,0),false); discount:=coalesce(o.discount_amount,0);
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
  select value into strict commission_line from jsonb_array_elements(commission_plan->'lines') where value->>'item'=row_item.id::text;
  base:=(commission_line->>'gross')::bigint; line_fee:=(commission_line->>'fee')::bigint;
  select user_id into strict acct from public.seller_profiles where id=row_item.seller_id and application_status='approved' and not is_banned for share;
  if acct=p_actor then raise exception 'SELF_PURCHASE';end if;
  acct:=public.wallet_account((public.wallet_for_user(acct,'seller','XOF')).id,'pending','XOF');
  cum:=0;
  for x in select * from public.trust_parcels where original_item=row_item.id order by mission loop
   gross:=round((cum+x.quantity)*base/row_item.quantity)-round(cum*base/row_item.quantity);
   part:=round((cum+x.quantity)*row_item.total_price/row_item.quantity)-round(cum*row_item.total_price/row_item.quantity);
   net:=gross-(round((cum+x.quantity)*line_fee/row_item.quantity)-round(cum*line_fee/row_item.quantity));
   cum:=cum+x.quantity;
   if net<x.quantity or gross>part then raise exception 'AMOUNT_REVIEW';end if;
   alloc:=alloc||jsonb_build_object('item',row_item.id,'mission',x.mission,'seller',row_item.seller_id,'account',acct,
      'qty',x.quantity,'gross',gross,'net',net,'discount',part-gross);
   charged:=charged+gross;fees:=fees+gross-net;
  end loop;
  total:=total+row_item.total_price;
 end loop;
 if charged<>(commission_plan->>'gross')::bigint or fees<>(commission_plan->>'fee')::bigint or charged<>total-discount or charged+shipping<>p_expected or jsonb_array_length(alloc)>100 then raise exception 'ORDER_MISMATCH';end if;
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
 insert into public.trust_freight select id,tx.id,driver_amount,platform_fee,(commission_plan->>'default_bps')::numeric/100,delivery_fee,currency from public.delivery_orders where order_id=o.id;
 perform public.ibx_sale_commission_snapshot(o.id,tx.id,commission_plan);
 update public.orders set payment_method='wallet',payment_status='paid',paid_at=now(),wallet_transaction_id=tx.id where id=o.id;
 return tx.id;
end $$;
create or replace function public.wallet_charge_order(p_order_id uuid,p_buyer_id uuid,p_seller_id uuid,p_amount numeric,
 p_platform_fee numeric,p_idempotency_key text,p_currency text default 'XOF')
 returns public.ledger_transactions language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.orders; tx public.ledger_transactions; seller uuid; commission_plan jsonb; actual_fee numeric; shipping numeric;
begin
 select * into strict o from public.orders where id=p_order_id and user_id=p_buyer_id for update;
 if p_currency is distinct from 'XOF' or o.currency is distinct from p_currency or p_amount is distinct from o.total_amount
 or p_amount is null or p_amount<=0 or p_amount<>trunc(p_amount) or p_idempotency_key is distinct from 'ORD-'||o.id
 or exists(select from public.trust_order_terms where order_id=o.id) then raise exception 'ORDER_MISMATCH';end if;
 select user_id into strict seller from public.seller_profiles where id=p_seller_id and user_id<>p_buyer_id and not is_banned and application_status='approved' for share;
 perform from public.order_items where order_id=o.id order by id for share;
 if not found or exists(select from public.order_items where order_id=o.id and seller_id is distinct from p_seller_id)
 then raise exception 'SELLER_MISMATCH';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,123));
 select * into tx from public.ledger_transactions where idempotency_key=p_idempotency_key;
 if found then
  select sum(fee) into actual_fee from public.ibx_sale_commission_lines where purchase=tx.id;
  actual_fee:=coalesce(actual_fee,p_platform_fee);
  if tx.id is distinct from o.wallet_transaction_id or tx.order_id is distinct from o.id or tx.created_by is distinct from p_buyer_id
  or tx.amount<>p_amount or tx.status<>'posted' or tx.tx_type<>'purchase' or tx.currency<>p_currency or not exists(
   select from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id join public.wallets w on w.id=a.wallet_id
   where e.transaction_id=tx.id and w.owner_id=seller and a.kind='pending' and e.direction='credit' and e.amount=p_amount-actual_fee)
  then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return tx;
 end if;
 if o.wallet_transaction_id is not null or coalesce(o.payment_status::text,'') not in ('unpaid','pending')
  or o.status::text in ('cancelled','refunded') or coalesce(o.cod_expected_amount,0)>0 or o.payment_method='cash_on_delivery'
  or exists(select from public.ledger_transactions where order_id=o.id and tx_type='purchase') then raise exception 'PAYMENT_STATE';end if;
 commission_plan:=public.ibx_sale_commission_plan(o.id,coalesce(o.discount_amount,0),false);
 actual_fee:=(commission_plan->>'fee')::numeric;
 if exists(select from public.order_deliveries where order_id=o.id) then
  if exists(select from public.order_deliveries where order_id=o.id and (amount is null or amount<>trunc(amount) or seller_id<>p_seller_id or currency<>p_currency or status not in ('selected','quote_confirmed'))) then raise exception 'ORDER_MISMATCH';end if;
  select coalesce(sum(amount),0) into shipping from public.order_deliveries where order_id=o.id;
 else
  if exists(select from public.delivery_orders where order_id=o.id and (delivery_fee is null or delivery_fee<>trunc(delivery_fee) or seller_id<>p_seller_id or currency<>p_currency)) then raise exception 'ORDER_MISMATCH';end if;
  select coalesce(sum(delivery_fee),0) into shipping from public.delivery_orders where order_id=o.id;
 end if;
 if shipping<0 or shipping<>trunc(shipping) or (commission_plan->>'gross')::numeric+shipping<>p_amount then raise exception 'ORDER_MISMATCH';end if;
 tx:=public.wallet_charge_legacy(o.id,p_buyer_id,p_seller_id,p_amount,actual_fee,p_idempotency_key,p_currency);
 perform public.ibx_sale_commission_snapshot(o.id,tx.id,commission_plan);
 update public.orders set payment_method='wallet',payment_status='paid',paid_at=clock_timestamp(),wallet_transaction_id=tx.id where id=o.id;
 return tx;
end $$;
CREATE OR REPLACE FUNCTION public.pay_chat_invoice_wallet(
  p_invoice_id uuid, p_buyer_id uuid, p_address_id uuid, p_address jsonb, p_fee_percent numeric
)
RETURNS TABLE (order_id uuid, applied boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  inv public.chat_invoices;
  seller_user uuid;
  order_key uuid;
  charge public.ledger_transactions;
  fee numeric;
  cash_fee numeric := 0;
  charge_amount numeric; commission_plan jsonb;
BEGIN
  SELECT * INTO inv FROM public.chat_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF inv.id IS NULL OR inv.buyer_id IS DISTINCT FROM p_buyer_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE';
  END IF;
  IF p_address_id is null or p_address is null THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE';
  END IF;
  IF inv.wallet_transaction_id IS NOT NULL AND inv.order_id IS NOT NULL THEN
    IF inv.delivery_address_id IS DISTINCT FROM p_address_id OR inv.delivery_address IS DISTINCT FROM p_address OR
      NOT EXISTS (SELECT FROM public.trust_invoice_payments p WHERE p.invoice=inv.id AND (p.rate=p_fee_percent or exists(select from public.ibx_sale_commission_lines where purchase=inv.wallet_transaction_id))
        AND p.payment=inv.wallet_transaction_id) THEN RAISE EXCEPTION 'INVOICE_REPLAY_REVIEW'; END IF;
    RETURN QUERY SELECT inv.order_id, false;
    RETURN;
  END IF;
  IF inv.status <> 'sent' OR inv.order_id IS NOT NULL OR inv.expires_at <= now() THEN
    RAISE EXCEPTION 'FACTURE_ETAT';
  END IF;
  IF inv.payment_method = 'cash_on_delivery' THEN
    cash_fee := inv.delivery_fee;
    IF cash_fee IS NULL OR cash_fee <= 0 OR cash_fee >= inv.total_amount THEN
      RAISE EXCEPTION 'FACTURE_INVALIDE';
    END IF;
  END IF;
  charge_amount := inv.total_amount - cash_fee;
  IF inv.total_amount <= 0 THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.addresses WHERE id = p_address_id AND user_id = p_buyer_id) THEN
    RAISE EXCEPTION 'ADRESSE_INTROUVABLE';
  END IF;
  SELECT user_id INTO seller_user FROM public.seller_profiles WHERE id = inv.seller_id;
  IF seller_user IS NULL OR seller_user = p_buyer_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE';
  END IF;

  UPDATE public.chat_invoices
     SET status = 'declared', delivery_address_id = p_address_id, delivery_address = p_address
   WHERE id = inv.id;
  SELECT created.order_id INTO STRICT order_key FROM public.create_invoice_order(inv.id, seller_user) created;

  -- Sérialise les paiements simultanés de factures du même acheteur.
  PERFORM pg_advisory_xact_lock(hashtextextended('chat-invoice-wallet:' || p_buyer_id::text, 0));
  IF inv.currency IS DISTINCT FROM 'XOF' OR charge_amount<=0 OR charge_amount<>trunc(charge_amount)
   OR cash_fee<>trunc(cash_fee) OR inv.total_amount<>inv.product_amount+inv.delivery_fee+inv.additional_fee-inv.discount
   OR inv.product_amount IS DISTINCT FROM (SELECT sum(total_price) FROM public.order_items WHERE order_items.order_id=order_key)
   OR EXISTS(SELECT FROM public.order_items i WHERE i.order_id=order_key AND i.seller_id IS DISTINCT FROM inv.seller_id)
   OR NOT EXISTS(SELECT FROM public.seller_profiles WHERE id=inv.seller_id AND application_status='approved' AND NOT is_banned FOR SHARE)
   OR EXISTS(SELECT FROM public.trust_order_terms t WHERE t.order_id=order_key)
   OR NOT EXISTS(SELECT FROM public.orders o WHERE o.id=order_key AND o.total_amount=charge_amount+cash_fee AND o.wallet_transaction_id IS NULL AND o.user_id=p_buyer_id FOR UPDATE)
   THEN RAISE EXCEPTION 'INVOICE_ALLOCATION_REQUIRED'; END IF;
  -- La commande vient d’être créée dans cette transaction sous verrou de facture.
  -- Ce circuit historique ne peut servir à débiter une commande protégée.
  commission_plan:=public.ibx_sale_commission_plan(order_key,inv.discount,true);
  fee:=(commission_plan->>'fee')::numeric;
  if (commission_plan->>'gross')::numeric<>inv.product_amount-inv.discount then raise exception 'INVOICE_ALLOCATION_REQUIRED';end if;
  charge := public.wallet_charge_legacy(
    order_key, p_buyer_id, inv.seller_id, charge_amount, fee, 'ORD-' || order_key::text, inv.currency
  );
  IF charge.id IS NULL OR charge.order_id IS DISTINCT FROM order_key OR charge.status <> 'posted' THEN
    RAISE EXCEPTION 'FACTURE_TRANSACTION';
  END IF;

  perform public.ibx_sale_commission_snapshot(order_key,charge.id,commission_plan);
  INSERT INTO public.trust_invoice_payments(invoice,payment,rate,charged,cash) VALUES(inv.id,charge.id,(commission_plan->>'default_bps')::numeric/100,charge_amount,cash_fee);
  IF cash_fee > 0 THEN
    UPDATE public.orders SET payment_method = 'cash_on_delivery', payment_status = 'cod_pending',
      cod_expected_amount = cash_fee, wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = order_key;
  ELSE
    UPDATE public.orders SET payment_method = 'wallet', payment_status = 'paid',
      wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = order_key;
  END IF;
  UPDATE public.chat_invoices SET wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = inv.id;
  UPDATE public.conversations SET order_id = order_key WHERE id = inv.conversation_id;
  RETURN QUERY SELECT order_key, true;
END;
$$;
create or replace function public.trust_legacy_check() returns trigger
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
    or (o.payment_method is distinct from 'cash_on_delivery' and public.ibx_sale_legacy_net(o.id,m.id) is distinct from new.amount)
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

create or replace function public.ibx_aff_eligible(r public.ibx_aff_rules,p uuid,cat text) returns boolean
 language sql stable set search_path=pg_catalog,public as $$
 select r.enabled and r.share>0 and r.rate_cap>0 and (r.starts is null or r.starts<=now()) and (r.ends is null or now()<r.ends)
 and not(p=any(r.excluded)) and (cardinality(r.products)=0 or p=any(r.products))
 and (cardinality(r.categories)=0 or cat=any(r.categories))
 and exists(select from public.ibx_sale_commission_policy c where singleton and coalesce((category_bps->>cat)::int,default_bps)>0)
$$;

create or replace function public.ibx_aff_capture() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_aff_rules;
begin
 if new.wallet_transaction_id is null or new.payment_status::text is distinct from 'paid' or new.currency<>'XOF' then return new;end if;
 select * into r from public.ibx_aff_rules where enabled for share;
 if not found then return new;end if;
 if not r.preproduction then
 insert into public.ibx_aff_sales(item,order_id,affiliate,link,click,product,purchase,gross,fee,rate,share,rate_cap,ceiling,delay_days,rule_version)
 select i.id,new.id,a.affiliate,a.link,a.id,i.product_id,t.id,sum(l.gross),sum(l.gross-l.net),min(cs.rate_bps)::numeric/100,r.share,r.rate_cap,r.ceiling,r.delay_days,r.version
 from public.order_items i join public.products p on p.id=i.product_id and p.seller_id=i.seller_id
 join public.seller_profiles sp on sp.id=i.seller_id
 join public.trust_lines l on l.original_item=i.id and l.order_id=i.order_id
 join public.ledger_entries e on e.id=l.source and e.transaction_id=new.wallet_transaction_id
 join public.ledger_transactions t on t.id=e.transaction_id and t.tx_type='purchase' and t.status='posted'
   and t.created_by=new.user_id and t.order_id=new.id and t.currency='XOF'
 join public.trust_freight f on f.mission=l.mission and f.source=t.id
 join public.ibx_sale_commission_lines cs on cs.item=i.id and cs.purchase=t.id
 join lateral (
  select c.id,c.link,k.affiliate from public.ibx_aff_clicks c join public.ibx_aff_links k on k.id=c.link
  join public.ibx_aff_members m on m.uid=k.affiliate and m.state='active' and m.terms=r.terms
  where c.buyer=new.user_id and k.product=i.product_id and k.affiliate not in (sp.user_id,new.user_id)
   and c.claimed_at<=new.created_at and c.created_at<=new.created_at and c.expires>new.created_at
  order by c.created_at desc,c.id desc limit 1
 ) a on true
 where i.order_id=new.id and public.ibx_aff_eligible(r,p.id,p.category)
 and not exists(select 1 from public.ibx_aff_preprod_sales s where s.item=i.id)
 group by i.id,a.affiliate,a.link,a.id,t.id
 having sum(l.gross-l.net)>0 and min(cs.rate_bps)::numeric/100>0 and sum(l.quantity)=i.quantity
 on conflict(item) do nothing;
  return new;
 end if;
 if new.created_at<r.preprod_started_at then return new;end if;
 insert into public.ibx_aff_preprod_sales(item,order_id,affiliate,link,click,product,purchase,gross,actual_fee,fee,rate,share,ceiling,delay_days,rule_version)
 select i.id,new.id,a.affiliate,a.link,a.id,i.product_id,t.id,sum(l.gross),sum(l.gross-l.net),
 least(sum(l.gross-l.net),round(sum(l.gross)*least(r.rate_cap,min(cs.rate_bps)::numeric/100)/100))::bigint,least(r.rate_cap,min(cs.rate_bps)::numeric/100),r.share,r.ceiling,r.delay_days,r.version
 from public.order_items i join public.products p on p.id=i.product_id and p.seller_id=i.seller_id
 join public.seller_profiles sp on sp.id=i.seller_id
 join public.trust_lines l on l.original_item=i.id and l.order_id=i.order_id
 join public.ledger_entries e on e.id=l.source and e.transaction_id=new.wallet_transaction_id
 join public.ledger_transactions t on t.id=e.transaction_id and t.tx_type='purchase' and t.status='posted'
   and t.created_by=new.user_id and t.order_id=new.id and t.currency='XOF'
 join public.trust_freight f on f.mission=l.mission and f.source=t.id
 join public.ibx_sale_commission_lines cs on cs.item=i.id and cs.purchase=t.id
 join lateral (
  select c.id,c.link,k.affiliate from public.ibx_aff_clicks c join public.ibx_aff_links k on k.id=c.link
  join public.ibx_aff_members m on m.uid=k.affiliate and m.state='active' and m.terms=r.terms
  where c.buyer=new.user_id and k.product=i.product_id and k.affiliate not in (sp.user_id,new.user_id)
   and c.claimed_at<=new.created_at and c.created_at<=new.created_at and c.created_at>=r.preprod_started_at and c.expires>new.created_at
  order by c.created_at desc,c.id desc limit 1
 ) a on true
 where i.order_id=new.id and public.ibx_aff_eligible(r,p.id,p.category)
 group by i.id,a.affiliate,a.link,a.id,t.id
 having sum(l.quantity)=i.quantity and sum(l.gross)>0 and floor(least(sum(l.gross-l.net),round(sum(l.gross)*least(r.rate_cap,min(cs.rate_bps)::numeric/100)/100))*r.share/100)>0
 and not exists(select 1 from public.ibx_aff_sales s where s.item=i.id)
 on conflict(item) do nothing;
 return new;
end $$;

create or replace view public.ibx_aff_preprod_results as
with order_ledger as (
 select s.item, sum(l.gross) actual, sum(l.gross-l.net) actual_real_fee,
 sum(case when x.status='confirmed' and d.outcome='refund' then x.amount else 0 end) refunded,
 sum(case when x.status='confirmed' and d.outcome='refund' then x.amount+x.seller_remaining-l.net else 0 end) reversed_real_fee,
 bool_or(l.dispute is not null and (x.status is distinct from 'confirmed' or d.outcome not in ('refund','release'))) blocked,
 bool_and(l.delivered_at is not null and l.protected_until is not null and l.protected_until<=now()
  and l.delivered_at+make_interval(days=>s.delay_days)<=now()
  and ((l.release_tx is not null and l.dispute is null) or (l.resolution_tx is not null and x.status='confirmed'))) cleared
 from public.ibx_aff_preprod_sales s join public.trust_lines l on l.original_item=s.item and l.order_id=s.order_id
 left join public.trust_execution x on x.reservation=l.resolution_tx and x.source=s.purchase
 left join public.trust_decisions d on d.id=x.decision and d.item_id=l.item_id
 group by s.item
), calc as (
 select s.*,coalesce(g.refunded,0) refunded,
 s.fee-(case when cs.item is null then round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100) else least(s.fee,greatest(0,s.actual_fee-coalesce(g.reversed_real_fee,0)),round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100)) end)::bigint reversed_fee,
 (o.status::text in ('cancelled','refunded','returned') or o.payment_status::text in ('refunded','cancelled') or coalesce(g.refunded,0)>=s.gross) cancelled,
 (g.actual is distinct from s.gross or g.actual_real_fee is distinct from s.actual_fee
  or coalesce(g.blocked,true) or coalesce(g.reversed_real_fee,-1) not between 0 and s.actual_fee
  or coalesce(g.refunded,-1) not between 0 and s.gross
  or o.wallet_transaction_id is distinct from s.purchase or o.payment_status::text not in ('paid','partially_refunded')) review,
 coalesce(g.cleared,false) cleared,
 least(nullif(s.ceiling,0),floor((case when cs.item is null then round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100) else least(s.fee,greatest(0,s.actual_fee-coalesce(g.reversed_real_fee,0)),round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100)) end)*s.share/100))::bigint due,
 least(nullif(s.ceiling,0),floor(s.fee*s.share/100))::bigint initial
 from public.ibx_aff_preprod_sales s join public.orders o on o.id=s.order_id left join order_ledger g on g.item=s.item left join public.ibx_sale_commission_lines cs on cs.item=s.item and cs.purchase=s.purchase
)
select calc.*,case when cancelled or due=0 then 'cancelled'
 when review then 'review' when not cleared then 'pending'
 when confirmed_at is not null then 'credited' else 'approved' end state,
 case when cancelled then 0 else greatest(0,due) end amount,
 (confirmed_at is not null and (cancelled or review or not cleared or confirmed_amount<>due)) anomaly,
 confirmed_at settled_at
from calc;
revoke all on public.ibx_aff_preprod_results from public,anon,authenticated,service_role;
grant select on public.ibx_aff_preprod_results to service_role;


commit;
