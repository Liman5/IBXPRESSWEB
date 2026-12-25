-- 198 · Affiliation. Les seuls flux éligibles sont les achats protégés ventilés en XOF.
begin;
create table if not exists public.ibx_aff_rules(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false, auto_accept boolean not null default false,
 terms text not null default '' check(length(terms)<=6000), version int not null default 1,
 window_days int not null default 7 check(window_days between 1 and 90),
 delay_days int not null default 7 check(delay_days between 0 and 180),
 rate_cap numeric not null default 10 check(rate_cap between 0 and 50),
 share numeric not null default 50 check(share between 0 and 100),
 ceiling bigint not null default 0 check(ceiling between 0 and 1000000000),
 products uuid[] not null default '{}', categories text[] not null default '{}', excluded uuid[] not null default '{}',
 starts timestamptz, ends timestamptz, updated_at timestamptz not null default now(),
 check(ends is null or starts is null or ends>starts),check(not enabled or length(trim(terms))>=20)
);
insert into public.ibx_aff_rules(singleton) values(true) on conflict do nothing;
create table if not exists public.ibx_aff_members(
 uid uuid primary key references public.profiles, state text not null check(state in ('review','active','suspended','disabled','rejected')),
 accepted_at timestamptz not null default now(), terms text not null, version int not null, updated_at timestamptz not null default now()
);
create table if not exists public.ibx_aff_links(
 id uuid primary key default gen_random_uuid(), affiliate uuid not null references public.ibx_aff_members,
 product uuid not null, saved boolean not null default false, title text not null, image text,
 created_at timestamptz not null default now(), unique(affiliate,product)
);
create table if not exists public.ibx_aff_clicks(
 id uuid primary key default gen_random_uuid(), link uuid not null references public.ibx_aff_links,
 visitor uuid not null, buyer uuid, created_at timestamptz not null default clock_timestamp(),
 expires timestamptz not null, claimed_at timestamptz, day date not null default (now() at time zone 'UTC')::date,
 unique(link,visitor,day)
);
create index if not exists ibx_aff_click_buyer on public.ibx_aff_clicks(buyer,created_at desc);
create table if not exists public.ibx_aff_sales(
 item uuid primary key references public.order_items, order_id uuid not null references public.orders,
 affiliate uuid not null references public.ibx_aff_members, link uuid not null references public.ibx_aff_links,
 click uuid not null references public.ibx_aff_clicks, product uuid not null,
 purchase uuid not null references public.ledger_transactions,
 gross bigint not null, fee bigint not null, rate numeric not null, share numeric not null, rate_cap numeric not null,
 ceiling bigint not null, delay_days int not null, rule_version int not null,
 created_at timestamptz not null default clock_timestamp(),
 credit uuid unique references public.ledger_transactions, paid bigint check(paid>0 and paid<=fee), settled_at timestamptz,
 check((credit is null)=(paid is null))
);
create index if not exists ibx_aff_sales_owner on public.ibx_aff_sales(affiliate,created_at);
create table if not exists public.ibx_aff_audit(
 id bigint generated always as identity primary key, actor uuid, action text not null, subject uuid,
 detail jsonb not null default '{}', created_at timestamptz not null default clock_timestamp()
);
do $$ declare n text; begin
 foreach n in array array['ibx_aff_rules','ibx_aff_members','ibx_aff_links','ibx_aff_clicks','ibx_aff_sales','ibx_aff_audit'] loop
  execute format('alter table public.%I enable row level security',n);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',n);
  execute format('grant select on public.%I to service_role',n);
 end loop;
end $$;
create or replace function public.ibx_aff_eligible(r public.ibx_aff_rules,p uuid,cat text) returns boolean
 language sql stable set search_path=pg_catalog,public as $$
 select r.enabled and r.share>0 and r.rate_cap>0 and (r.starts is null or r.starts<=now()) and (r.ends is null or now()<r.ends)
 and not(p=any(r.excluded)) and (cardinality(r.products)=0 or p=any(r.products))
 and (cardinality(r.categories)=0 or cat=any(r.categories))
$$;
create or replace function public.ibx_aff_action(actor uuid,op text,args jsonb) returns jsonb
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_aff_rules; m public.ibx_aff_members; l public.ibx_aff_links; offer public.ibx_offers;
 c public.ibx_aff_clicks; target uuid; newstate text; admin public.admins; v uuid;
begin
 if actor is null and op<>'click' then raise exception 'AUTH';end if;
 if op in ('rules','review') then
  select * into strict admin from public.admins where user_id=actor and is_active for share;
  if admin.level not in ('admin','owner') and not coalesce('partners.manage'=any(admin.permissions),false)
    and not (op='review' and admin.level='operations') then raise exception 'DENIED';end if;
 end if;
 if op='rules' then
  if admin.level not in ('admin','owner') and not coalesce('platform.manage'=any(admin.permissions),false) then raise exception 'DENIED';end if;
  select * into strict r from public.ibx_aff_rules for update;
  if r.version is distinct from (args->>'version')::int then raise exception 'STALE';end if;
  update public.ibx_aff_rules set enabled=(args->>'enabled')::boolean, auto_accept=(args->>'auto_accept')::boolean,
   terms=trim(args->>'terms'),version=version+1,window_days=(args->>'window_days')::int,
   delay_days=(args->>'delay_days')::int,rate_cap=(args->>'rate_cap')::numeric,share=(args->>'share')::numeric,
   ceiling=(args->>'ceiling')::bigint, products=array(select jsonb_array_elements_text(args->'products')::uuid),
   excluded=array(select jsonb_array_elements_text(args->'excluded')::uuid), categories=array(select jsonb_array_elements_text(args->'categories')),
   starts=nullif(args->>'starts','')::timestamptz,ends=nullif(args->>'ends','')::timestamptz, updated_at=clock_timestamp();
  insert into public.ibx_aff_audit(actor,action,detail) values(actor,op,jsonb_build_object('before',to_jsonb(r),'after',args));
  return '{}'::jsonb;
 end if;
 select * into strict r from public.ibx_aff_rules for share;
 if op='review' then
  target:=(args->>'uid')::uuid;
  if target=actor or length(trim(coalesce(args->>'reason','')))<5 then raise exception 'DENIED';end if;
  select * into strict m from public.ibx_aff_members where uid=target for update;
  newstate:=args->>'state';
  if newstate not in ('active','rejected','suspended','disabled') or newstate=m.state
    or (newstate='active' and m.terms<>r.terms) then raise exception 'STATE';end if;
  update public.ibx_aff_members set state=newstate,updated_at=clock_timestamp() where uid=target;
  insert into public.ibx_aff_audit(actor,action,subject,detail) values(actor,op,target,args||jsonb_build_object('before',m.state));
  return '{}'::jsonb;
 end if;
 if op='apply' then
  if not r.enabled or r.version is distinct from (args->>'version')::int or (args->'accepted') is distinct from 'true'::jsonb then raise exception 'TERMS';end if;
  insert into public.ibx_aff_members(uid,state,terms,version)
   values(actor,case when r.auto_accept then 'active' else 'review' end,r.terms,r.version)
   on conflict(uid) do update set terms=r.terms,version=r.version,accepted_at=now(),updated_at=now()
    where ibx_aff_members.terms<>r.terms and ibx_aff_members.state in ('active','review');
  if not found then raise exception 'STATE';end if;
  insert into public.ibx_aff_audit(actor,action,subject,detail) values(actor,op,actor,jsonb_build_object('version',r.version));
  return '{}'::jsonb;
 end if;
 if op in ('claim','click') then
  v:=(args->>'visitor')::uuid;
  select * into strict l from public.ibx_aff_links where id=(args->>'link')::uuid and product=(args->>'product')::uuid;
  select * into strict m from public.ibx_aff_members where uid=l.affiliate and state='active' and terms=r.terms for share;
  select * into strict offer from public.ibx_offers where id=l.product and public_stock>0 and public.ibx_aff_eligible(r,id,category);
  if actor=l.affiliate or exists(select from public.seller_profiles where id=offer.seller_id and user_id in (actor,l.affiliate)) then
   insert into public.ibx_aff_audit(actor,action,subject) values(actor,'self_blocked',l.id);return '{}'::jsonb;
  end if;
  if op='click' then
   insert into public.ibx_aff_clicks(link,visitor,expires) values(l.id,v,clock_timestamp()+make_interval(days=>r.window_days))
    on conflict(link,visitor,day) do nothing;
   select * into strict c from public.ibx_aff_clicks where link=l.id and visitor=v and day=(now() at time zone 'UTC')::date;
   return jsonb_build_object('receipt',c.id,'expires',c.expires);
  end if;
  update public.ibx_aff_clicks set buyer=actor,claimed_at=coalesce(claimed_at,clock_timestamp())
   where id=(args->>'receipt')::uuid and visitor=v and link=l.id and expires>clock_timestamp() and (buyer is null or buyer=actor);
  if not found then raise exception 'RECEIPT';end if;
  return '{}'::jsonb;
 end if;
 select * into strict m from public.ibx_aff_members where uid=actor and state='active' and terms=r.terms for share;
 if op='remove' then
  update public.ibx_aff_links set saved=false where affiliate=actor and product=(args->>'product')::uuid;
  return '{}'::jsonb;
 end if;
 if op not in ('link','save') or op is null then raise exception 'OP';end if;
 select * into strict offer from public.ibx_offers where id=(args->>'product')::uuid and public_stock>0 and public.ibx_aff_eligible(r,id,category);
 if exists(select from public.seller_profiles where id=offer.seller_id and user_id=actor) then raise exception 'SELF';end if;
 insert into public.ibx_aff_links(affiliate,product,saved,title,image) values(actor,offer.id,op='save',offer.name,offer.image)
  on conflict(affiliate,product) do update set saved=ibx_aff_links.saved or excluded.saved,title=excluded.title,image=excluded.image returning * into l;
 return jsonb_build_object('link',l.id);
end $$;

-- Capture dans la même transaction que trust_purchase, après allocation des remises.
create or replace function public.ibx_aff_capture() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.ibx_aff_rules;
begin
 if new.wallet_transaction_id is null or new.payment_status::text is distinct from 'paid' or new.currency<>'XOF' then return new;end if;
 select * into r from public.ibx_aff_rules where enabled for share;
 if not found then return new;end if;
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
 group by i.id,a.affiliate,a.link,a.id,t.id
 having sum(l.gross-l.net)>0 and min(f.sale_percent)>0 and sum(l.quantity)=i.quantity
 on conflict(item) do nothing;
 return new;
end $$;
drop trigger if exists ibx_aff_payment on public.orders;
create trigger ibx_aff_payment after update of wallet_transaction_id,payment_status on public.orders
 for each row when(new.wallet_transaction_id is not null and old.wallet_transaction_id is null)
 execute function public.ibx_aff_capture();

-- Les litiges peuvent scinder une ligne. Reconstituer toutes ses fractions avant un paiement.
create or replace view public.ibx_aff_results as
with ledger as (
 select s.item, sum(l.gross) actual, sum(l.gross-l.net) actual_fee,
 sum(case when x.status='confirmed' and d.outcome='refund' then x.amount else 0 end) refunded,
 sum(case when x.status='confirmed' and d.outcome='refund' then x.amount+x.seller_remaining-l.net else 0 end) reversed_fee,
 bool_or(l.dispute is not null and (x.status is distinct from 'confirmed' or d.outcome not in ('refund','release'))) blocked,
 bool_and(l.delivered_at is not null and l.protected_until is not null and l.protected_until<=now()
  and l.delivered_at+make_interval(days=>s.delay_days)<=now()
  and ((l.release_tx is not null and l.dispute is null) or (l.resolution_tx is not null and x.status='confirmed'))) cleared
 from public.ibx_aff_sales s join public.trust_lines l on l.original_item=s.item and l.order_id=s.order_id
 left join public.trust_execution x on x.reservation=l.resolution_tx and x.source=s.purchase
 left join public.trust_decisions d on d.id=x.decision and d.item_id=l.item_id
 group by s.item
), calc as (
 select s.*,g.refunded,g.reversed_fee,
 (o.status::text in ('cancelled','refunded','returned') or o.payment_status::text in ('refunded','cancelled') or g.refunded>=s.gross) cancelled,
 (g.actual is distinct from s.gross or g.actual_fee is distinct from s.fee or g.blocked or g.reversed_fee not between 0 and s.fee
  or o.wallet_transaction_id is distinct from s.purchase or o.payment_status::text not in ('paid','partially_refunded')) review,
 g.cleared,
 least(nullif(s.ceiling,0),floor(least(s.fee-g.reversed_fee,round((s.gross-g.refunded)*s.rate_cap/100))*s.share/100))::bigint due,
 least(nullif(s.ceiling,0),floor(least(s.fee,round(s.gross*s.rate_cap/100))*s.share/100))::bigint initial
 from public.ibx_aff_sales s join public.orders o on o.id=s.order_id left join ledger g on g.item=s.item
)
select calc.*,case when credit is not null then 'credited' when cancelled or due=0 then 'cancelled'
 when review then 'review' when cleared then 'approved' else 'pending' end as state,
 case when credit is not null then paid when cancelled then 0 else greatest(0,due) end as amount,
 (credit is not null and (cancelled or review or paid<>due)) as anomaly
from calc;
revoke all on public.ibx_aff_results from public,anon,authenticated;
grant select on public.ibx_aff_results to service_role;
-- Validation financière explicite par un tiers. Aucun changement du montant vendeur.
create or replace function public.ibx_aff_settle(actor uuid, target uuid, expected bigint)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.ibx_aff_sales; res public.ibx_aff_results; src uuid; dest uuid; tx public.ledger_transactions; w public.wallets;
begin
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
revoke all on function public.ibx_aff_action(uuid,text,jsonb),public.ibx_aff_eligible(public.ibx_aff_rules,uuid,text),public.ibx_aff_capture(),public.ibx_aff_settle(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.ibx_aff_action(uuid,text,jsonb),public.ibx_aff_settle(uuid,uuid,bigint) to service_role;

create or replace function public.ibx_aff_metrics(member uuid, since_at timestamptz) returns jsonb
 language sql stable security invoker set search_path=pg_catalog,public as $$
 with clicks as (
 select count(*) hits,count(distinct c.visitor) visitors from public.ibx_aff_clicks c
 join public.ibx_aff_links l on l.id=c.link where (member is null or l.affiliate=member) and c.created_at>=since_at
 ), amounts as (
 select count(distinct order_id) orders,count(distinct order_id) filter(where state in ('credited','approved')) validated,
 coalesce(sum(amount) filter(where state in ('pending','review')),0) pending,
 coalesce(sum(amount) filter(where state='approved'),0) approved,
 coalesce(sum(amount) filter(where state='credited'),0) credited,
 coalesce(sum(greatest(0,initial-amount)),0) cancelled from public.ibx_aff_results
 where (member is null or affiliate=member) and created_at>=since_at
 )
 select to_jsonb(clicks)||to_jsonb(amounts)||jsonb_build_object('conversion',case when hits>0 then round(orders*100.0/hits,2) end,
 'top',coalesce((select jsonb_agg(to_jsonb(s)) from (
 select l.title,count(distinct order_id) sales,sum(amount) total from public.ibx_aff_results a join public.ibx_aff_links l on l.id=a.link
 where (member is null or a.affiliate=member) and a.created_at>=since_at and a.state in ('credited','approved')
 group by l.product,l.title order by sales desc,total desc limit 8) s),'[]')) from clicks,amounts
$$;
revoke all on function public.ibx_aff_metrics(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.ibx_aff_metrics(uuid,timestamptz) to service_role;
commit;
