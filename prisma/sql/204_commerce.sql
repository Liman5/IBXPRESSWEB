-- Préserve la transaction create_order installée, refuse toute version inconnue.
begin;
create table if not exists ibx_preview_flags(singleton boolean primary key default true check(singleton), checkout boolean not null default false, pushes boolean not null default false);
insert into ibx_preview_flags default values on conflict do nothing;
alter table ibx_preview_flags enable row level security;
revoke all on ibx_preview_flags from public,anon,authenticated;
grant select on ibx_preview_flags to service_role;
alter table seller_promos add column if not exists coin_offer uuid references ibx_coin_offers;
alter table seller_promos add column if not exists coin_units bigint check(coin_units>0);
alter table ibx_aff_rules alter column window_days set default 30;
update ibx_aff_rules set window_days=30 where not enabled and version=1 and window_days=7 and not exists(select from ibx_aff_clicks);
create index if not exists ibx_aff_product_click on ibx_aff_clicks(buyer,created_at desc) where claimed_at is not null;
create or replace function public.ibx_coin_voucher(actor uuid,product uuid,expected bigint,units bigint) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare a ibx_coin_authority;p ibx_offers;f ibx_coin_offers;code_new text;cut bigint;
begin
 if not exists(select from ibx_preview_flags where checkout) then raise exception 'CLOSED';end if;
 select * into strict a from ibx_coin_authority where approved and not paused and platform_percent=0 and unit>0 and per_order>0 and budget is not null;
 select * into strict p from ibx_offers where id=product and public_stock>0 and discount=0;
 select x.* into strict f from ibx_coin_offers x where x.seller_id=p.seller_id and x.is_active and x.phase='published' and current_date between x.start_on and x.end_date and product=any(x.product_ids) and x.used<x.max_uses
 order by least(floor(p.price*x.discount/100),x.cap,x.budget-x.spent) desc,x.id limit 1;
 cut:=least(floor(p.price*f.discount/100),f.cap,f.budget-f.spent,a.per_order,floor(ibx_coin_balance(actor)::numeric*a.unit/1000));
 if cut is distinct from expected or cut<=0 or cut>=p.price or units is distinct from ceil(cut::numeric*1000/a.unit) then raise exception 'REQUOTE';end if;
 code_new:='CX'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,14));
 insert into seller_promos(seller_id,label,promo_type,discount,code,visibility,phase,max_uses,targets,benefit_actor,product_ids,fixed,coin_offer,coin_units,expires_at,stack,is_active)
 values(p.seller_id,'IBX Coins · '||units||' pièces','coupon',1,code_new,'targeted','published',1,array[actor],actor,array[product],cut,f.id,units,now()+interval '15 minutes',false,true);
 return code_new;
end $$;
revoke all on function ibx_coin_voucher(uuid,uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function ibx_coin_voucher(uuid,uuid,bigint,bigint) to service_role;

create or replace function ibx_order_discount(p seller_promos,target uuid,actor uuid,eligible numeric) returns numeric language plpgsql security definer set search_path=pg_catalog,public as $$
declare cut numeric; line uuid;
begin
 if p.fixed is null and p.cap is null and p.coin_offer is null then return round(eligible*p.discount/100,2);end if;
 if not exists(select from ibx_preview_flags where checkout) or p.issuer<>'seller' or p.phase<>'published' then raise exception 'CLOSED';end if;
 cut:=least(coalesce(p.fixed,round(eligible*p.discount/100,2)),p.cap,eligible);
 if p.coin_offer is not null then
  if p.visibility<>'targeted' or p.targets<>array[actor] or p.expires_at<=now() or not exists(select from ibx_coin_authority where platform_percent=0 and approved and not paused for update) then raise exception 'STALE';end if;
  select id into strict line from order_items where order_id=target and product_id=any(p.product_ids) and quantity=1;
  if cut is distinct from ibx_coin_reserve(actor,line,p.coin_offer) then raise exception 'REQUOTE';end if;
  if not exists(select from ibx_coin_holds where item=line and coins=p.coin_units and platform=0) then raise exception 'REQUOTE';end if;
 end if;
 if cut<=0 or cut>=eligible or cut<>trunc(cut) then raise exception 'CODE_PROMO_INVALIDE';end if;
 return cut;
end $$;
revoke all on function ibx_order_discount(seller_promos,uuid,uuid,numeric) from public,anon,authenticated;
do $$declare src text; old_part text:='v_discount := ROUND(v_eligible * COALESCE(v_promo.discount, 0) / 100.0, 2);';
begin
 src:=pg_get_functiondef('public.create_order(uuid,jsonb,uuid,text,text,text,text)'::regprocedure);
 if strpos(src,'ibx_order_discount')=0 then
  if strpos(src,old_part)=0 or strpos(src,'SELECT * INTO v_promo')=0 then raise exception 'CHECKOUT_INCONNU';end if;
  execute replace(src,old_part,'v_discount := public.ibx_order_discount((select sp from public.seller_promos sp where sp.id=v_promo_id),v_order_id,p_user_id,v_eligible);');
 end if;
end$$;
create or replace function ibx_settle_coins() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare line uuid;
begin
 for line in select h.item from ibx_coin_holds h join order_items i on i.id=h.item where i.order_id=new.id and h.status<>'released' loop
 if new.payment_status::text='paid' then update ibx_coin_holds set status='spent' where item=line;
 elsif new.payment_status::text in ('failed','refunded','cancelled','partially_refunded') or (new.status::text='cancelled' and new.payment_status::text<>'paid') then perform ibx_coin_reconcile(line);end if;
 end loop;return new;
end$$;
drop trigger if exists ibx_apply_coin_status on orders;
create trigger ibx_apply_coin_status after update of status,payment_status on orders for each row execute function ibx_settle_coins();
create or replace function public.ibx_coupon_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op<>'INSERT' and old.promo_type='coupon' then
  if old.coin_offer is not null then raise exception 'COMMITTED';end if;
  if exists(select from public.live_coupon_redemptions where promo_id=old.id) or exists(select from public.ibx_benefit_events where action='coupon_return' and detail->>'promo_id'=old.id::text) or exists(select from public.ibx_collect where promo=old.id) then
   if tg_op='DELETE' or (to_jsonb(old)-array['updated_at','is_active','phase','benefit_actor']) is distinct from (to_jsonb(new)-array['updated_at','is_active','phase','benefit_actor'])
    then raise exception 'COMMITTED';end if;
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 if new.promo_type='coupon' then
  if new.phase='published' and new.is_active and not exists(
    select from public.seller_profiles s where s.id=new.seller_id and s.application_status='approved' and not coalesce(s.is_banned,false)
  ) then raise exception 'SHOP_INACTIVE';end if;
  if new.phase='published' and new.is_active and (new.visibility='targeted' and cardinality(new.targets)=0) then raise exception 'TARGETS';end if;
  if new.is_active and (((new.cap is not null or new.fixed is not null) and not exists(select from ibx_preview_flags where checkout)) or new.issuer<>'seller' or new.phase in ('draft','paused')) then raise exception 'PREVIEW_ONLY';end if;
  if tg_op='INSERT' or new.code is distinct from old.code or old.promo_type<>'coupon' then
   perform pg_advisory_xact_lock(hashtextextended(upper(new.code),1));
   if exists(select from public.seller_promos where upper(code)=upper(new.code) and id<>new.id) then raise exception 'DUPLICATE_CODE';end if;
  end if;
 end if;
 return new;
end $$;
create or replace function public.ibx_checkout_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.seller_promos;
begin
 select * into strict p from public.seller_promos where id=new.promo_id for update;
 if not p.is_active or p.start_on>current_date or p.expires_at<=now() or p.end_date<current_date
 or not exists(select from public.seller_profiles s where s.id=p.seller_id and s.application_status='approved' and not coalesce(s.is_banned,false))
 or (p.phase='published' and new.discount_amount<>trunc(new.discount_amount))
 or (p.visibility='targeted' and not(new.buyer_id=any(p.targets)))
 or not exists(select from public.orders o where o.id=new.order_id and o.user_id=new.buyer_id and upper(o.promo_code)=upper(p.code) and o.discount_amount=new.discount_amount)
 or (not p.stack and exists(select from public.order_items i join public.products v on v.id=i.product_id where i.order_id=new.order_id and i.seller_id=p.seller_id
 and (cardinality(p.product_ids)=0 or i.product_id=any(p.product_ids)) and v.old_price>v.price))
 or (p.coin_offer is null and exists(select from public.ibx_coin_holds h join public.order_items i on i.id=h.item where i.order_id=new.order_id and h.status<>'released')) or (p.coin_offer is not null and not exists(select from ibx_coin_holds h join order_items i on i.id=h.item where i.order_id=new.order_id and h.offer=p.coin_offer and h.buyer=new.buyer_id and h.rebate=new.discount_amount and h.coins=p.coin_units and h.status<>'released'))
 then raise exception 'CODE_PROMO_INVALIDE';end if;
 return new;
end $$;
commit;
