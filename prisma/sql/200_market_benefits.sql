-- Le registre de coupons reste seller_promos. Les codes antérieurs sont privés par défaut.
begin;
alter table public.seller_promos
 add column if not exists visibility text not null default 'private' check(visibility in ('private','public','targeted')),
 add column if not exists issuer text not null default 'seller' check(issuer in ('seller','platform','event')),
 add column if not exists description text not null default '',
 add column if not exists start_on date,
 add column if not exists stack boolean not null default true,
 add column if not exists targets uuid[] not null default '{}',
 add column if not exists cap bigint check(cap>0),
 add column if not exists fixed bigint check(fixed>0),
 add column if not exists phase text not null default 'legacy' check(phase in ('legacy','draft','paused','published'));
-- Lecture des codes uniquement par les API. Les bandeaux flash restent disponibles.
drop policy if exists seller_promos_public_read on public.seller_promos;
create policy seller_promos_public_read on public.seller_promos for select using(promo_type<>'coupon');
drop policy if exists seller_promos_owner_write on public.seller_promos;
create policy seller_promos_owner_write on public.seller_promos for all to authenticated
 using(promo_type<>'coupon' and seller_id in (select id from public.seller_profiles where user_id=auth.uid()))
 with check(promo_type<>'coupon' and seller_id in (select id from public.seller_profiles where user_id=auth.uid()));

create table if not exists public.ibx_collect(
 buyer uuid not null references public.profiles, promo uuid not null references public.seller_promos,
 at_time timestamptz not null default now(),primary key(buyer,promo));
create index if not exists ibx_collect_stats on public.ibx_collect(promo);
create table if not exists public.ibx_benefit_events(id bigint generated always as identity primary key,actor uuid, action text not null,detail jsonb not null,created_at timestamptz default now());
create table if not exists public.ibx_benefit_settings(
 kind text primary key check(kind in ('cards','settings')), version int not null default 1,
 payload jsonb, actor uuid,updated_at timestamptz not null default now());
insert into public.ibx_benefit_settings(kind) values('cards'),('settings') on conflict do nothing;
create table if not exists public.ibx_card_media(asset uuid primary key references public.ibx_assets on delete restrict);
create table if not exists public.ibx_coin_offers(
 id uuid primary key default gen_random_uuid(),seller_id uuid not null references public.seller_profiles,
 label text not null,description text,category text, product_ids uuid[] not null,discount integer not null check(discount between 1 and 100),
 cap bigint not null check(cap>0),budget bigint not null check(budget>0),max_uses integer not null check(max_uses>0),
 start_on date not null,end_date date not null check(end_date>=start_on),phase text not null check(phase in ('draft','published','paused')),
 is_active boolean not null default false,spent bigint not null default 0 check(spent between 0 and budget),
 used integer not null default 0 check(used between 0 and max_uses),updated_at timestamptz default now());
-- Aucune API de gestion ne peut approuver ce financement. Les paramètres du studio restent des simulations.
create table if not exists public.ibx_coin_authority(
 singleton boolean primary key default true check(singleton), approved boolean not null default false,
 unit bigint check(unit>0),week int[] check(cardinality(week)=7),maximum bigint check(maximum>0),
 expiry int check(expiry>0),budget bigint check(budget>=0),per_order bigint check(per_order>0),
 platform_percent int check(platform_percent between 0 and 100),issued_limit bigint check(issued_limit>=0));
insert into public.ibx_coin_authority default values on conflict do nothing;
create table if not exists public.ibx_coin_ledger(
 id uuid primary key default gen_random_uuid(),buyer uuid not null references public.profiles,amount bigint not null check(amount<>0),
 reason text not null check(reason in ('daily','hold','return')),ref text not null,expires timestamptz not null,
 created_at timestamptz not null default now(),unique(buyer,reason,ref));
create table if not exists public.ibx_coin_holds(
 item uuid primary key references public.order_items,offer uuid not null references public.ibx_coin_offers,buyer uuid not null references public.profiles,
 coins bigint not null,rebate bigint not null,platform bigint not null,quantity int not null,returned bigint not null default 0,
 status text not null default 'held' check(status in ('held','spent','released')),parts jsonb not null,created_at timestamptz default now());
do $$ declare k text;begin
 foreach k in array array['ibx_collect','ibx_benefit_events','ibx_benefit_settings','ibx_card_media','ibx_coin_offers','ibx_coin_authority','ibx_coin_ledger','ibx_coin_holds'] loop
 execute format('alter table public.%I enable row level security',k);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',k);
 execute format('grant select on public.%I to service_role',k);
 end loop;
end $$;
grant insert,update on public.ibx_coin_offers,public.ibx_benefit_settings to service_role;
grant insert on public.ibx_benefit_events to service_role;
grant usage on sequence public.ibx_benefit_events_id_seq to service_role;
create or replace function public.ibx_benefit_log() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_table_name='ibx_benefit_settings' then
  if new.kind='cards' then
   delete from public.ibx_card_media;
   insert into public.ibx_card_media select distinct (x->>'image')::uuid from jsonb_array_elements(new.payload) x where x->>'image'<>'';
  end if;
  insert into public.ibx_benefit_events(actor,action,detail) values(new.actor,new.kind,to_jsonb(new));
 else
  insert into public.ibx_benefit_events(actor,action,detail) values((to_jsonb(new)->>'benefit_actor')::uuid,tg_table_name,to_jsonb(new));
 end if;return new;
end $$;
alter table public.seller_promos add column if not exists benefit_actor uuid;
alter table public.ibx_coin_offers add column if not exists benefit_actor uuid;
drop trigger if exists ibx_benefit_log on public.ibx_benefit_settings;
create trigger ibx_benefit_log after update on public.ibx_benefit_settings for each row execute function public.ibx_benefit_log();
drop trigger if exists ibx_offer_log on public.ibx_coin_offers;
create trigger ibx_offer_log after insert or update on public.ibx_coin_offers for each row execute function public.ibx_benefit_log();
drop trigger if exists ibx_coupon_log on public.seller_promos;
create trigger ibx_coupon_log after insert or update on public.seller_promos for each row when(new.promo_type='coupon') execute function public.ibx_benefit_log();

create or replace function public.ibx_coupon_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op<>'INSERT' and old.promo_type='coupon' then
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
  if new.is_active and (new.cap is not null or new.fixed is not null or new.issuer<>'seller' or new.phase in ('draft','paused')) then raise exception 'PREVIEW_ONLY';end if;
  if tg_op='INSERT' or new.code is distinct from old.code or old.promo_type<>'coupon' then
   perform pg_advisory_xact_lock(hashtextextended(upper(new.code),1));
   if exists(select from public.seller_promos where upper(code)=upper(new.code) and id<>new.id) then raise exception 'DUPLICATE_CODE';end if;
  end if;
 end if;
 return new;
end $$;
drop trigger if exists ibx_coupon_guard on public.seller_promos;
create trigger ibx_coupon_guard before insert or update or delete on public.seller_promos for each row execute function public.ibx_coupon_guard();

create or replace view public.ibx_promo_overview as
select p.*,s.shop_name shop,coalesce(c.collected,0) collected,coalesce(r.used,0) used,
 coalesce(r.savings,0) savings,coalesce(r.revenue,0) revenue,
 case when p.phase='draft' then 'Brouillon'
 when p.end_date<current_date or p.expires_at<=now() then 'Expiré'
 when not p.is_active or s.application_status<>'approved' or coalesce(s.is_banned,false) then 'Suspendu' when p.start_on>current_date then 'Programmé'
 when coalesce(r.used,0)>=p.max_uses then 'Épuisé' else 'Actif' end status
from public.seller_promos p join public.seller_profiles s on s.id=p.seller_id
left join (select promo,count(*) collected from public.ibx_collect group by promo)c on c.promo=p.id
left join (select a.promo_id,count(*) used,
 sum(a.discount_amount) filter(where o.payment_status::text='paid') savings,
 sum((select sum(i.total_price) from public.order_items i where i.order_id=a.order_id and i.seller_id=a.seller_id)-a.discount_amount) filter(where o.payment_status::text='paid') revenue
 from public.live_coupon_redemptions a join public.orders o on o.id=a.order_id group by a.promo_id)r on r.promo_id=p.id
where p.promo_type='coupon';
revoke all on public.ibx_promo_overview from public,anon,authenticated;
grant select on public.ibx_promo_overview to service_role;
create or replace function public.ibx_tickets(actor uuid) returns table(ticket jsonb)
language sql stable security definer set search_path=pg_catalog,public as $$
 select (to_jsonb(p)-array['targets','benefit_actor','revenue','savings','collected','used','updated_at'])||
 jsonb_build_object('reserved',p.visibility='targeted','saved',c.buyer is not null,'used',u.n>0,
 'expired',p.status='Expiré','available',p.status='Actif' and u.n<coalesce(p.max_uses_per_buyer,1),
 'status',case when u.n>=coalesce(p.max_uses_per_buyer,1) then 'Utilisé' else p.status end)
 from public.ibx_promo_overview p
 left join public.ibx_collect c on c.promo=p.id and c.buyer=actor
 cross join lateral (select count(*) n from public.live_coupon_redemptions r where r.buyer_id=actor and r.promo_id=p.id)u
 where actor is not null and p.live_id is null and p.code is not null and p.phase<>'draft' and
 ((p.visibility='public' or (p.visibility='targeted' and actor=any(p.targets))) and
 (p.status='Actif' or c.buyer is not null or u.n>0)
 or (p.visibility='private' and u.n>0))
 order by p.updated_at desc
$$;
create or replace function public.ibx_ticket_count(actor uuid) returns bigint
language sql stable security definer set search_path=pg_catalog,public as $$
 select count(*) from public.ibx_tickets(actor) where ticket->>'available'='true'
$$;
revoke all on function public.ibx_ticket_count(uuid) from public,anon,authenticated;
grant execute on function public.ibx_ticket_count(uuid) to service_role;
create or replace function public.ibx_collect_ticket(actor uuid,target uuid) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform from public.seller_promos where id=target for update;
 if not exists(select from public.ibx_tickets(actor) where ticket->>'id'=target::text and ticket->>'available'='true' and ticket->>'visibility'<>'private') then raise exception 'UNAVAILABLE';end if;
 insert into public.ibx_collect values(actor,target,now()) on conflict do nothing;
 return true;
end $$;
-- Une annulation définitive libère le quota, en conservant le reçu dans le journal.
create or replace function public.ibx_cancel_ticket() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare rec public.live_coupon_redemptions;
begin
 if (new.status::text='cancelled' and new.payment_status::text in ('unpaid','cancelled','failed','refunded')) or new.payment_status::text='refunded' then
  for rec in select r.* from public.live_coupon_redemptions r join public.seller_promos p on p.id=r.promo_id
    where r.order_id=new.id and p.phase<>'legacy' and p.live_id is null for update of p,r loop
    insert into public.ibx_benefit_events(actor,action,detail) values(new.user_id,'coupon_return',to_jsonb(rec));
    delete from public.live_coupon_redemptions where id=rec.id;
  end loop;
 end if;
 return new;
end $$;
revoke all on function public.ibx_cancel_ticket() from public,anon,authenticated;
drop trigger if exists ibx_cancel_ticket on public.orders;
create trigger ibx_cancel_ticket after update of status,payment_status on public.orders for each row
 when (new.promo_code is not null) execute function public.ibx_cancel_ticket();
-- Le verrou du code dans create_order reste la source d’autorité pour les quotas.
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
 or exists(select from public.ibx_coin_holds h join public.order_items i on i.id=h.item where i.order_id=new.order_id and h.status<>'released')
 then raise exception 'CODE_PROMO_INVALIDE';end if;
 return new;
end $$;
drop trigger if exists ibx_checkout_guard on public.live_coupon_redemptions;
create trigger ibx_checkout_guard before insert on public.live_coupon_redemptions for each row execute function public.ibx_checkout_guard();
create or replace function public.ibx_daily(actor uuid) returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_coin_authority;today date:=(now() at time zone 'UTC')::date;n bigint;earned bigint;
begin
 select * into strict r from public.ibx_coin_authority where approved for update;
 select amount into earned from public.ibx_coin_ledger where buyer=actor and reason='daily' and ref=today::text;
 if found then return earned;end if;
 select coalesce(sum(amount),0) into n from public.ibx_coin_ledger where buyer=actor and expires>now();
 earned:=least(r.week[extract(isodow from today)::int],r.maximum-n,r.issued_limit);
 if r.week is null or r.week[extract(isodow from today)::int] is null or r.maximum is null or r.issued_limit is null or earned<=0 or r.expiry is null then raise exception 'CLOSED';end if;
 insert into public.ibx_coin_ledger(buyer,amount,reason,ref,expires) values(actor,earned,'daily',today::text,now()+make_interval(days=>r.expiry));
 update public.ibx_coin_authority set issued_limit=issued_limit-earned;
 return earned;
end $$;

-- Réservation par le futur orchestrateur de paiement. Aucune route ni permission client.
create or replace function public.ibx_coin_reserve(actor uuid,target uuid,deal uuid) returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_coin_authority;f public.ibx_coin_offers;i public.order_items;o public.orders;h public.ibx_coin_holds;lot record;
 n bigint;cut bigint;take bigint;subsidy bigint;leftover bigint;portion bigint;parts jsonb:='[]';
begin
 select * into strict r from public.ibx_coin_authority where approved and unit>0 and per_order>0 and budget is not null and platform_percent is not null for update;
 select * into strict i from public.order_items where id=target for update;
 select * into strict o from public.orders where id=i.order_id and user_id=actor and currency='XOF' for update;
 select * into h from public.ibx_coin_holds where item=target for update;
 if found then
  if h.offer<>deal or h.status='released' then raise exception 'STALE';end if;
  return h.rebate;
 end if;
 if coalesce(o.discount_amount,0)<>0 or o.promo_code is not null or o.payment_status::text not in ('pending','unpaid')
 or o.status::text in ('cancelled','refunded','returned')
 or exists(select from public.ibx_coin_holds z join public.order_items j on j.id=z.item where j.order_id=o.id and z.status<>'released')
 or not exists(select from public.ibx_offers p where p.id=i.product_id and p.price=i.unit_price and p.seller_id=i.seller_id and i.quantity>0 and i.total_price=i.quantity*p.price and p.discount=0)
 then raise exception 'INCOMPATIBLE';end if;
 select * into strict f from public.ibx_coin_offers where id=deal and seller_id=i.seller_id and is_active and phase='published' and current_date between start_on and end_date and i.product_id=any(product_ids) and used<max_uses for update;
 select coalesce(sum(amount),0) into n from public.ibx_coin_ledger where buyer=actor and expires>now();
 cut:=least(floor(i.total_price*f.discount/100),f.cap,r.per_order,floor(n::numeric*r.unit/1000),
 case when r.platform_percent>0 then floor(r.budget::numeric*100/r.platform_percent) end,
 case when r.platform_percent<100 then floor((f.budget-f.spent)::numeric*100/(100-r.platform_percent)) end);
 take:=ceil(cut::numeric*1000/r.unit);subsidy:=floor(cut::numeric*r.platform_percent/100);
 if cut<1 or take<1 or take>n then raise exception 'BALANCE';end if;
 leftover:=take;
 for lot in select expires,sum(amount) available from public.ibx_coin_ledger where buyer=actor and expires>now() group by expires having sum(amount)>0 order by expires loop
  portion:=least(lot.available,leftover);
  insert into public.ibx_coin_ledger(buyer,amount,reason,ref,expires) values(actor,-portion,'hold',target::text||':'||leftover,lot.expires);
  parts:=parts||jsonb_build_object('n',portion,'expires',lot.expires);leftover:=leftover-portion;
  exit when leftover=0;
 end loop;
 if leftover<>0 then raise exception 'BALANCE';end if;
 update public.ibx_coin_authority set budget=budget-subsidy;
 update public.ibx_coin_offers set spent=spent+cut-subsidy,used=used+1 where id=f.id;
 insert into public.ibx_coin_holds(item,offer,buyer,coins,rebate,platform,quantity,parts) values(target,deal,actor,take,cut,subsidy,i.quantity,parts);
 return cut;
end $$;
-- Remboursement cumulé vérifié via les écritures de protection. Restitution dans les lots à leur échéance d’origine.
create or replace function public.ibx_coin_reconcile(target uuid) returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare h public.ibx_coin_holds;o public.orders;part jsonb;paid bigint;gross bigint;before_n bigint;after_n bigint;portion bigint;k int:=0;prior bigint;
begin
 perform from public.ibx_coin_authority for update;
 select z.* into strict o from public.order_items i join public.orders z on z.id=i.order_id where i.id=target for update of z;
 select * into strict h from public.ibx_coin_holds where item=target for update;
 if h.status='released' then return h.coins;end if;
 select sum(l.gross),coalesce(sum(x.amount) filter(where x.status='confirmed' and d.outcome='refund'),0)
 into gross,paid from public.trust_lines l left join public.trust_execution x on x.reservation=l.resolution_tx and x.source=o.wallet_transaction_id
 left join public.trust_decisions d on d.id=x.decision and d.item_id=l.item_id where l.original_item=target;
 if o.payment_status::text in ('failed','refunded','cancelled') or (o.status::text='cancelled' and o.payment_status::text<>'paid') then gross:=1;paid:=1;
 elsif o.payment_status::text in ('paid','partially_refunded') then update public.ibx_coin_holds set status='spent' where item=target;
 else return h.returned;end if;
 if coalesce(gross,0)<=0 or paid>gross then raise exception 'REVIEW';end if;
 after_n:=floor(h.coins::numeric*paid/gross);before_n:=h.returned;
 if after_n<=before_n then return before_n;end if;
 prior:=0;
 for part in select value from jsonb_array_elements(h.parts) loop
  k:=k+1;portion:=greatest(0,least(prior+(part->>'n')::bigint,after_n)-greatest(prior,before_n));
  if portion>0 then
   insert into public.ibx_coin_ledger(buyer,amount,reason,ref,expires) values(h.buyer,portion,'return',target::text||':'||after_n||':'||k,(part->>'expires')::timestamptz);
  end if;
  prior:=prior+(part->>'n')::bigint;
 end loop;
 update public.ibx_coin_authority set budget=budget+floor(h.platform::numeric*after_n/h.coins)-floor(h.platform::numeric*before_n/h.coins);
 update public.ibx_coin_offers set used=used-case when after_n=h.coins then 1 else 0 end,
 spent=spent-floor((h.rebate-h.platform)::numeric*after_n/h.coins)+floor((h.rebate-h.platform)::numeric*before_n/h.coins) where id=h.offer;
 update public.ibx_coin_holds set returned=after_n,status=case when after_n=h.coins then 'released' else status end where item=target;
 return after_n;
end $$;
revoke all on function public.ibx_daily(uuid),public.ibx_tickets(uuid),public.ibx_collect_ticket(uuid,uuid),public.ibx_coin_reserve(uuid,uuid,uuid),public.ibx_coin_reconcile(uuid),public.ibx_coupon_guard(),public.ibx_benefit_log(),public.ibx_checkout_guard() from public,anon,authenticated,service_role;
grant execute on function public.ibx_daily(uuid),public.ibx_tickets(uuid),public.ibx_collect_ticket(uuid,uuid) to service_role;
do $$ begin
if to_regclass('public.ibx_ai_tool_catalog') is not null then
 insert into public.ibx_ai_tool_catalog(name,label,kind,credits,requires_approval)
 values ('benefits.prepare','Offres, sélection et simulation','read',0,false) on conflict(name) do nothing;
end if;
end $$;
create or replace function public.ibx_coin_balance(actor uuid) returns bigint language sql stable security invoker set search_path=pg_catalog,public as $$
select coalesce(sum(amount),0)::bigint from public.ibx_coin_ledger where buyer=actor and expires>now()
$$;
revoke all on function public.ibx_coin_balance(uuid) from public,anon,authenticated;
grant execute on function public.ibx_coin_balance(uuid) to service_role;
create or replace view public.ibx_benefit_alerts as
 select item::text subject,'Réservation de pièces depuis plus de 24 h'::text reason from public.ibx_coin_holds
 where status='held' and created_at<now()-interval '24 hours'
 union all select buyer::text,'Solde négatif' from public.ibx_coin_ledger where expires>now() group by buyer having sum(amount)<0
 union all select buyer_id::text,'Cinq codes ou plus dans la dernière heure' from public.live_coupon_redemptions
 where created_at>now()-interval '1 hour' group by buyer_id having count(distinct promo_id)>=5
 union all select upper(code),'Code en doublon' from public.seller_promos where code is not null and promo_type='coupon' group by upper(code) having count(*)>1;
revoke all on public.ibx_benefit_alerts from public,anon,authenticated;
grant select on public.ibx_benefit_alerts to service_role;
commit;
