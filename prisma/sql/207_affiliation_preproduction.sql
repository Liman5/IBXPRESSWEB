-- 207 — Programme d'affiliation de préproduction sur les commandes protégées existantes.
-- Aucun versement ni mouvement de portefeuille : l'enregistrement est comptable hors grand livre.
begin;
alter table public.ibx_aff_rules add column if not exists preproduction boolean not null default true;
alter table public.ibx_aff_rules add column if not exists preprod_started_at timestamptz not null default clock_timestamp();
-- Activation financière ultérieure = nouvelle migration explicitement autorisée.
alter table public.ibx_aff_rules drop constraint if exists ibx_aff_rules_preproduction_only;
alter table public.ibx_aff_rules add constraint ibx_aff_rules_preproduction_only check (preproduction);
create table if not exists public.ibx_aff_preprod_sales(
 item uuid primary key references public.order_items, order_id uuid not null references public.orders,
 affiliate uuid not null references public.ibx_aff_members, link uuid not null references public.ibx_aff_links,
 click uuid not null references public.ibx_aff_clicks, product uuid not null, purchase uuid not null references public.ledger_transactions,
 gross bigint not null check(gross>0), actual_fee bigint not null check(actual_fee>=0 and actual_fee<=gross),
 fee bigint not null check(fee>0 and fee<=gross), rate numeric not null check(rate>0 and rate<=50),
 share numeric not null check(share>0 and share<=100), ceiling bigint not null check(ceiling>=0),
 delay_days int not null check(delay_days>=0), rule_version int not null,
 created_at timestamptz not null default clock_timestamp(),
 confirmed_at timestamptz, confirmed_by uuid, confirmed_amount bigint check(confirmed_amount>0 and confirmed_amount<=fee),
 check ((confirmed_at is null)=(confirmed_by is null) and (confirmed_at is null)=(confirmed_amount is null))
);
create index if not exists ibx_aff_preprod_sales_owner on public.ibx_aff_preprod_sales(affiliate,created_at);
alter table public.ibx_aff_preprod_sales enable row level security;
revoke all on public.ibx_aff_preprod_sales from public,anon,authenticated,service_role;
grant select on public.ibx_aff_preprod_sales to service_role;

-- La même commande protégée fournit la preuve d'achat, après remises et hors livraison.
-- Le taux de référence vient de la configuration de l'affiliation, jamais de la commission réelle.
-- Aucun rattrapage d'anciennes commandes ni création de commandes fictives.
create or replace function public.ibx_aff_capture() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_aff_rules;
begin
 if new.wallet_transaction_id is null or new.payment_status::text is distinct from 'paid' or new.currency<>'XOF' then return new;end if;
 select * into r from public.ibx_aff_rules where enabled for share;
 if not found then return new;end if;
 if not r.preproduction then
 insert into public.ibx_aff_sales(item,order_id,affiliate,link,click,product,purchase,gross,fee,rate,share,rate_cap,ceiling,delay_days,rule_version)
 select i.id,new.id,a.affiliate,a.link,a.id,i.product_id,t.id,sum(l.gross),sum(l.gross-l.net),min(f.sale_percent),r.share,r.rate_cap,r.ceiling,r.delay_days,r.version
 from public.order_items i join public.products p on p.id=i.product_id and p.seller_id=i.seller_id
 join public.seller_profiles sp on sp.id=i.seller_id
 join public.trust_lines l on l.original_item=i.id and l.order_id=i.order_id
 join public.ledger_entries e on e.id=l.source and e.transaction_id=new.wallet_transaction_id
 join public.ledger_transactions t on t.id=e.transaction_id and t.tx_type='purchase' and t.status='posted'
   and t.created_by=new.user_id and t.order_id=new.id and t.currency='XOF'
 join public.trust_freight f on f.mission=l.mission and f.source=t.id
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
 having sum(l.gross-l.net)>0 and min(f.sale_percent)>0 and sum(l.quantity)=i.quantity
 on conflict(item) do nothing;
  return new;
 end if;
 if new.created_at<r.preprod_started_at then return new;end if;
 insert into public.ibx_aff_preprod_sales(item,order_id,affiliate,link,click,product,purchase,gross,actual_fee,fee,rate,share,ceiling,delay_days,rule_version)
 select i.id,new.id,a.affiliate,a.link,a.id,i.product_id,t.id,sum(l.gross),sum(l.gross-l.net),
 round(sum(l.gross)*r.rate_cap/100)::bigint,r.rate_cap,r.share,r.ceiling,r.delay_days,r.version
 from public.order_items i join public.products p on p.id=i.product_id and p.seller_id=i.seller_id
 join public.seller_profiles sp on sp.id=i.seller_id
 join public.trust_lines l on l.original_item=i.id and l.order_id=i.order_id
 join public.ledger_entries e on e.id=l.source and e.transaction_id=new.wallet_transaction_id
 join public.ledger_transactions t on t.id=e.transaction_id and t.tx_type='purchase' and t.status='posted'
   and t.created_by=new.user_id and t.order_id=new.id and t.currency='XOF'
 join public.trust_freight f on f.mission=l.mission and f.source=t.id
 join lateral (
  select c.id,c.link,k.affiliate from public.ibx_aff_clicks c join public.ibx_aff_links k on k.id=c.link
  join public.ibx_aff_members m on m.uid=k.affiliate and m.state='active' and m.terms=r.terms
  where c.buyer=new.user_id and k.product=i.product_id and k.affiliate not in (sp.user_id,new.user_id)
   and c.claimed_at<=new.created_at and c.created_at<=new.created_at and c.created_at>=r.preprod_started_at and c.expires>new.created_at
  order by c.created_at desc,c.id desc limit 1
 ) a on true
 where i.order_id=new.id and public.ibx_aff_eligible(r,p.id,p.category)
 group by i.id,a.affiliate,a.link,a.id,t.id
 having sum(l.quantity)=i.quantity and sum(l.gross)>0 and floor(round(sum(l.gross)*r.rate_cap/100)*r.share/100)>0
 and not exists(select 1 from public.ibx_aff_sales s where s.item=i.id)
 on conflict(item) do nothing;
 return new;
end $$;

-- Recalcul sur toutes les fractions de la ligne protégée, y compris les remboursements ultérieurs.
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
 s.fee-round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100)::bigint reversed_fee,
 (o.status::text in ('cancelled','refunded','returned') or o.payment_status::text in ('refunded','cancelled') or coalesce(g.refunded,0)>=s.gross) cancelled,
 (g.actual is distinct from s.gross or g.actual_real_fee is distinct from s.actual_fee
  or coalesce(g.blocked,true) or coalesce(g.reversed_real_fee,-1) not between 0 and s.actual_fee
  or coalesce(g.refunded,-1) not between 0 and s.gross
  or o.wallet_transaction_id is distinct from s.purchase or o.payment_status::text not in ('paid','partially_refunded')) review,
 coalesce(g.cleared,false) cleared,
 least(nullif(s.ceiling,0),floor(round(greatest(0,s.gross-coalesce(g.refunded,0))*s.rate/100)*s.share/100))::bigint due,
 least(nullif(s.ceiling,0),floor(s.fee*s.share/100))::bigint initial
 from public.ibx_aff_preprod_sales s join public.orders o on o.id=s.order_id left join order_ledger g on g.item=s.item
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

-- Ancien versement réel : refus au niveau DB, même si un ancien client l'appelle directement.
create or replace function public.ibx_aff_settle(actor uuid, target uuid, expected bigint)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.ibx_aff_sales; res public.ibx_aff_results; src uuid; dest uuid; tx public.ledger_transactions; w public.wallets;
begin
 perform from public.ibx_aff_rules where preproduction for share;
 if found then raise exception 'PREPRODUCTION_NO_REAL_PAYOUT';end if;
 perform from public.admins where user_id=actor and is_active and (level in ('owner','admin','finance') or 'payouts.manage'=any(permissions)) for share;
 if not found then raise exception 'DENIED';end if;
 select * into strict s from public.ibx_aff_sales where item=target for update;
 if actor=s.affiliate or exists(select from public.orders where id=s.order_id and user_id=actor)
   or exists(select from public.order_items i join public.seller_profiles p on p.id=i.seller_id where i.id=target and p.user_id=actor)
   then raise exception 'CONFLICT';end if;
 if s.credit is not null then
  if s.paid is distinct from expected then raise exception 'STALE';end if;
  return s.credit;
 end if;
 perform from public.ibx_aff_members where uid=s.affiliate and state='active' for share;
 if not found then raise exception 'SUSPENDED';end if;
 perform from public.orders where id=s.order_id for update;
 perform from public.trust_lines where original_item=target order by item_id for update;
 select * into strict res from public.ibx_aff_results where item=target;
 if res.state<>'approved' or res.amount is distinct from expected or expected<=0 then raise exception 'NOT_READY';end if;
 src:=public.wallet_account((public.wallet_for_user(null,'platform','XOF')).id,'fee','XOF');
 w:=public.wallet_for_user(s.affiliate,'customer','XOF');
 perform from public.wallets where id=w.id and status='active' for share;
 if not found then raise exception 'FROZEN';end if;
 dest:=public.wallet_account(w.id,'available','XOF');
 perform from public.wallet_accounts where id in (src,dest) order by id for update;
 if public.wallet_account_balance(src)<expected or not exists(
   select from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id
   where e.transaction_id=s.purchase and e.account_id=src and e.direction='credit' and t.tx_type='purchase' and t.status='posted' and t.order_id=s.order_id
   and e.amount>=(select sum(fee) from public.ibx_aff_sales where purchase=s.purchase)
 ) then raise exception 'FEE_UNAVAILABLE';end if;
 tx:=public.ledger_post('IBX-AFF-'||target,'platform_fee',expected,'XOF','Part affiliée sur commission',
  jsonb_build_array(jsonb_build_object('account_id',src,'direction','debit','amount',expected),
   jsonb_build_object('account_id',dest,'direction','credit','amount',expected)),p_order_id=>s.order_id,p_created_by=>actor);
 if tx.status<>'posted' or tx.amount<>expected or tx.order_id is distinct from s.order_id or tx.tx_type<>'platform_fee'
  or not exists(select from public.ledger_entries where transaction_id=tx.id and account_id=dest and direction='credit' and amount=expected)
  or not exists(select from public.ledger_entries where transaction_id=tx.id and account_id=src and direction='debit' and amount=expected)
 then raise exception 'LEDGER_MISMATCH';end if;
 update public.ibx_aff_sales set credit=tx.id,paid=expected,settled_at=clock_timestamp() where item=target;
 insert into public.ibx_aff_audit(actor,action,subject,detail) values(actor,'credit',target,jsonb_build_object('amount',expected,'ledger',tx.id));
 return tx.id;
end $$;
revoke all on function public.ibx_aff_settle(uuid,uuid,bigint) from public,anon,authenticated,service_role;

-- Validation administrative isolée et idempotente, sans appel wallet/ledger.
create or replace function public.ibx_aff_preprod_confirm(actor uuid,target uuid,expected bigint) returns uuid
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.ibx_aff_preprod_sales; res public.ibx_aff_preprod_results;
begin
 perform from public.ibx_aff_rules where preproduction for share;
 if not found then raise exception 'PREPRODUCTION_INACTIVE';end if;
 perform from public.admins where user_id=actor and is_active
   and (level in ('owner','admin') or coalesce('partners.manage'=any(permissions),false))
   and (level in ('owner','admin','finance') or coalesce('payouts.manage'=any(permissions),false)) for share;
 if not found then raise exception 'DENIED';end if;
 select * into strict s from public.ibx_aff_preprod_sales where item=target for update;
 if actor=s.affiliate or exists(select from public.orders where id=s.order_id and user_id=actor)
   or exists(select from public.order_items i join public.seller_profiles p on p.id=i.seller_id where i.id=target and p.user_id=actor)
 then raise exception 'CONFLICT';end if;
 perform from public.ibx_aff_members where uid=s.affiliate and state='active' for share;
 if not found then raise exception 'SUSPENDED';end if;
 perform from public.orders where id=s.order_id for update;
 perform from public.trust_lines where original_item=target order by item_id for update;
 select * into strict res from public.ibx_aff_preprod_results where item=target;
 if s.confirmed_at is not null then
  if res.state<>'credited' or s.confirmed_amount is distinct from expected or res.amount is distinct from expected then raise exception 'STALE';end if;
  return target;
 end if;
 if res.state<>'approved' or res.amount is distinct from expected or expected<=0 then raise exception 'NOT_READY';end if;
 update public.ibx_aff_preprod_sales set confirmed_at=clock_timestamp(),confirmed_by=actor,confirmed_amount=expected where item=target;
 insert into public.ibx_aff_audit(actor,action,subject,detail) values(actor,'preprod_confirm',target,jsonb_build_object('amount',expected,'withdrawable',false));
 return target;
end $$;
revoke all on function public.ibx_aff_preprod_confirm(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.ibx_aff_preprod_confirm(uuid,uuid,bigint) to service_role;
create or replace function public.ibx_aff_preprod_metrics(member uuid, since_at timestamptz) returns jsonb
 language sql stable security invoker set search_path=pg_catalog,public as $$
 with clicks as (
 select count(*) hits,count(distinct c.visitor) visitors from public.ibx_aff_clicks c
 join public.ibx_aff_links l on l.id=c.link where (member is null or l.affiliate=member) and c.created_at>=greatest(since_at,(select preprod_started_at from public.ibx_aff_rules))
 ), amounts as (
 select count(distinct order_id) orders,count(distinct order_id) filter(where state in ('credited','approved')) validated,
 coalesce(sum(amount) filter(where state in ('pending','review')),0) pending,
 coalesce(sum(amount) filter(where state='approved'),0) approved,
 coalesce(sum(amount) filter(where state='credited'),0) credited,
 coalesce(sum(greatest(0,initial-amount)),0) cancelled from public.ibx_aff_preprod_results
 where (member is null or affiliate=member) and created_at>=since_at
 )
 select to_jsonb(clicks)||to_jsonb(amounts)||jsonb_build_object('conversion',case when hits>0 then round(orders*100.0/hits,2) end,
 'top',coalesce((select jsonb_agg(to_jsonb(s)) from (
 select l.title,count(distinct order_id) sales,sum(amount) total from public.ibx_aff_preprod_results a join public.ibx_aff_links l on l.id=a.link
 where (member is null or a.affiliate=member) and a.created_at>=since_at and a.state in ('credited','approved')
 group by l.product,l.title order by sales desc,total desc limit 8) s),'[]')) from clicks,amounts
$$;
revoke all on function public.ibx_aff_preprod_metrics(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.ibx_aff_preprod_metrics(uuid,timestamptz) to service_role;


create or replace function ibx_aff_preprod_rollup(member uuid,since_at timestamptz) returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with c as (
 select link,count(*) clicks from ibx_aff_clicks c join ibx_aff_links l on c.link=l.id where (member is null or l.affiliate=member) and c.created_at>=greatest(since_at,(select preprod_started_at from public.ibx_aff_rules)) group by link),
 s as (
 select link,count(distinct order_id) filter(where state in ('approved','credited')) sales,
 sum(amount) filter(where state='credited') earnings,count(*) filter(where state='pending') pending,
 sum(gross-refunded) filter(where state in ('approved','credited')) volume,
 sum(fee-reversed_fee-amount) filter(where state in ('approved','credited') ) net
 from ibx_aff_preprod_results where (member is null or affiliate=member) and created_at>=since_at group by link),
 rows as (
 select l.id,l.affiliate,l.product,l.title,coalesce(clicks,0) clicks,coalesce(sales,0) sales,coalesce(earnings,0) earnings,coalesce(pending,0) pending,coalesce(volume,0) volume,coalesce(net,0) net
 from ibx_aff_links l left join c on c.link=l.id left join s on s.link=l.id where (member is null or l.affiliate=member) and (s.link is not null or c.link is not null))
 select jsonb_build_object('lines',coalesce((select jsonb_object_agg(id,to_jsonb(r)-array['net','volume']) from (select * from rows order by clicks desc,id limit 500) r),'{}'::jsonb),
 'members',case when member is null then (select jsonb_object_agg(affiliate,to_jsonb(a)) from (select affiliate,sum(clicks) clicks,sum(sales) sales,sum(earnings) earnings from rows group by affiliate)a) end,
 'pending',coalesce(sum(pending),0),'volume',case when member is null then coalesce(sum(volume),0) end,'net',case when member is null then coalesce(sum(net),0) end) from rows
$$;

revoke all on function public.ibx_aff_preprod_rollup(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.ibx_aff_preprod_rollup(uuid,timestamptz) to service_role;
create or replace function public.ibx_aff_preprod_balance(member uuid) returns bigint
 language sql stable set search_path=pg_catalog,public as $$
 select coalesce(sum(amount),0)::bigint from public.ibx_aff_preprod_results where affiliate=member and state='credited'
$$;
revoke all on function public.ibx_aff_preprod_balance(uuid) from public,anon,authenticated;
grant execute on function public.ibx_aff_preprod_balance(uuid) to service_role;

-- Les migrations 198/206 ne sont pas rejouées après cette migration.
-- Les anciens résultats et données de simulation privée restent intacts et séparés.
commit;