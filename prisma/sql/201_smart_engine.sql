-- IBX Smart Engine. Les signaux déclaratifs ne créent jamais de vente.
begin;
create table if not exists public.smart_versions (
 id bigint generated always as identity primary key,actor uuid,at timestamptz default now(),
 action text not null check(action in ('draft','live','stop','restore')),rules jsonb not null);
create index if not exists smart_live on public.smart_versions(id desc) where action<>'draft';
create table if not exists public.smart_consent (
 buyer uuid primary key references public.profiles on delete cascade,
 personal boolean not null default false,alerts boolean not null default false,since timestamptz default now());
create table if not exists public.smart_events (
 buyer uuid references public.profiles on delete cascade not null,
 product uuid references public.products on delete cascade,
 at timestamptz not null default now(), kind text not null check(kind in
 ('search','empty','impression','click','view','favorite','cart','remove','share','ignore','category','coins','coupon','open','ad')),
 term text not null default '' check(length(term)<=40),place text not null, bucket bigint not null);
create unique index if not exists smart_once on public.smart_events(buyer,kind,coalesce(product,'00000000-0000-0000-0000-000000000000'::uuid),term,bucket);
create index if not exists smart_product on public.smart_events(product,at desc);
create index if not exists smart_history on public.smart_events(buyer,at desc);
create index if not exists smart_clicks on smart_events(buyer,product,at desc) where kind='click';
create index if not exists smart_terms on smart_events(buyer,at desc) where kind in ('search','empty');
create index if not exists smart_period on public.smart_events(at);
create table if not exists public.smart_anomalies(day date primary key,ignored bigint not null);
do $$ declare t text;begin
 foreach t in array array['smart_versions','smart_consent','smart_events','smart_anomalies'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to service_role',t);
 end loop;
end $$;
create or replace function public.smart_save(who uuid,op text,base bigint,payload jsonb) returns bigint
language plpgsql security definer set search_path=pg_catalog,public as $$
declare v bigint;
begin
 lock table smart_versions in share row exclusive mode;
 if op<>'stop' and coalesce((select max(id) from smart_versions),0)<>base then raise exception 'STALE';end if;
 insert into smart_versions(actor,action,rules) values(who,op,payload) returning id into v;
 return v;
end $$;
create or replace function public.smart_choice(who uuid,personalize boolean,notify_me boolean,wipe boolean) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into smart_consent(buyer,personal,alerts) values(who,personalize,notify_me and personalize)
 on conflict(buyer) do update set personal=excluded.personal,alerts=excluded.alerts,
 since=case when wipe or not personalize or not smart_consent.personal then now() else smart_consent.since end;
 if wipe or not personalize then delete from smart_events where buyer=who;end if;
end $$;
create or replace function public.smart_ingest(who uuid,items jsonb) returns int
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n int;
begin
 if jsonb_array_length(items)>40 then raise exception 'LIMIT';end if;
 perform from smart_consent where buyer=who and personal for update;
 if not found then return 0;end if;
 insert into smart_events(buyer,product,kind,term,place,bucket)
 select who,x.product,x.kind,coalesce(x.term,''),x.place,floor(extract(epoch from now())/case when x.kind in ('impression','click','ad') then 1800 else 86400 end)
 from jsonb_to_recordset(items) x(product uuid,kind text,term text,place text)
 left join public_products p on p.id=x.product
 where (x.product is null and x.kind in ('search','empty') and length(x.term)>1) or
 (p.id is not null and p.public_stock>0 and not exists(select from seller_profiles s where s.id=p.seller_id and s.user_id=who))
 on conflict do nothing;
 get diagnostics n=row_count;
 if n<jsonb_array_length(items) then insert into smart_anomalies values(current_date,jsonb_array_length(items)-n)
 on conflict(day) do update set ignored=smart_anomalies.ignored+excluded.ignored;end if;
 return n;
end $$;

-- Achats issus des paiements uniquement. L’historique personnel commence après accord.
create or replace view public.smart_paid as
select distinct o.id as receipt,o.user_id buyer,i.product_id product,o.created_at at
from orders o join order_items i on i.order_id=o.id
where o.payment_status::text='paid' and o.status::text not in ('cancelled','returned','refunded') and i.quantity>0;
revoke all on smart_paid from public,anon,authenticated;
grant select on smart_paid to service_role;
create materialized view if not exists public.smart_pool as
with paid as (select product,count(*) sales,count(*) filter(where at>=now()-interval '7 days') recent
 from smart_paid where at>=now()-interval '90 days' group by product),
 verified as (select product_id,avg(rating) stars,count(*) reviews from reviews r where exists(select from smart_paid b where b.buyer=r.user_id and b.product=r.product_id) group by product_id),
 reach as (select product,count(distinct buyer) filter(where kind in ('favorite','view','cart') and exists(select from smart_paid z where z.buyer=smart_events.buyer and z.at<smart_events.at and z.at>=now()-interval '90 days')) intent,count(*) filter(where kind='impression') impressions,max(at) filter(where kind='impression') last_seen
 from smart_events where at>=now()-interval '30 days' group by product)
select p.id,coalesce(reach.intent,0) intent,md5(p.id::text||date_trunc('hour',now())::text) rotation_key,
 to_jsonb(raw)->>'brand' brand,coalesce((to_jsonb(raw)->>'is_sponsored')::boolean,false) and (raw.sponsored_until is null or raw.sponsored_until>now()) sponsored,p.seller_id seller,s.shop_name shop,p.name,p.category,p.subcategory,p.image_url image,p.price,p.public_stock stock,p.old_price,p.created_at,
 p.free_shipping,s.created_at joined,coalesce(paid.sales,0) sales,coalesce(paid.recent,0) recent,
 coalesce(reach.impressions,0) impressions,reach.last_seen,verified.stars,verified.reviews,
 avg(verified.stars) over(partition by p.seller_id) reputation,
 min(p.created_at) over(partition by p.seller_id,lower(trim(p.name))) first_seen,
 percentile.median,now() refreshed
from public_products p join products raw on raw.id=p.id join seller_profiles s on s.id=p.seller_id
left join paid on paid.product=p.id left join verified on verified.product_id=p.id left join reach on reach.product=p.id
left join (select category,percentile_cont(0.5) within group(order by price) median from public_products where price>0 group by category) percentile on percentile.category=p.category
where p.public_stock>0 and p.price>0;
create unique index if not exists smart_lookup on smart_pool(id);
create index if not exists smart_rotation on smart_pool(impressions,last_seen nulls first,rotation_key);
create index if not exists smart_sales on smart_pool(recent desc,id);
create index if not exists smart_new on smart_pool(created_at desc,id);
create index if not exists smart_category on smart_pool(category,sales desc);
create index if not exists smart_search on smart_pool using gin(to_tsvector('simple',name||' '||coalesce(category,'')));
revoke all on smart_pool from public,anon,authenticated;
grant select on smart_pool to service_role;
create or replace function public.smart_maintain() returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb;
begin
 if not pg_try_advisory_xact_lock(201092) then return;end if;
 select rules into cfg from smart_versions where action<>'draft' order by id desc limit 1;
 delete from smart_events where at<now()-make_interval(days=>least(180,coalesce((cfg->>'retention')::int,90)));
 delete from smart_anomalies where day<current_date-90;
 if not exists(select from smart_pool where refreshed>now()-make_interval(mins=>coalesce((cfg->>'refresh')::int,60)) limit 1)
 then refresh materialized view concurrently smart_pool;end if;
end $$;
revoke all on function smart_maintain() from public,anon,authenticated;
grant execute on function smart_maintain() to service_role;
do $$begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('ibx-smart-refresh','*/15 * * * *','select public.smart_maintain()');
 end if;
end$$;

create or replace function public.smart_report(lo timestamptz,hi timestamptz,shop_id uuid default null) returns jsonb
language sql stable security definer set search_path=pg_catalog,public as $$
with signals as (
 select e.buyer,e.at,e.kind,e.product,e.term,e.place from smart_events e where e.at>=lo and e.at<hi
 union all select b.buyer,b.at,'purchase',b.product,'',coalesce(a.place,'direct') from smart_paid b
 left join lateral(select place from smart_events where buyer=b.buyer and product=b.product and kind='click' and at between b.at-interval '24 hours' and b.at order by at desc limit 1)a on true
 where b.at>=lo and b.at<hi),
 data as (select e.buyer,e.at,e.kind,e.product,e.place,coalesce(nullif(e.term,''),a.term) term,p.category,p.seller_id,s.shop_name,p.name,
 case when p.price<5000 then 'Moins de 5 000 F' when p.price<25000 then '5 000 à 24 999 F' when p.price>=25000 then '25 000 F et plus' end price_band,to_jsonb(p)->>'brand' brand
 from signals e left join products p on p.id=e.product left join seller_profiles s on s.id=p.seller_id
 left join lateral(select term from smart_events t where t.buyer=e.buyer and t.kind in ('search','empty') and t.at between e.at-interval '30 minutes' and e.at order by t.at desc limit 1)a on e.place='search' and e.kind in ('click','purchase')
 where shop_id is null or p.seller_id=shop_id),
 metrics as (
 select k.axis,k.label,count(*) volume,count(distinct buyer) visitors,
 count(*) filter(where kind='impression') impressions,count(*) filter(where kind='click') clicks,
 count(*) filter(where kind='ad') ads,count(*) filter(where kind='view') views,count(*) filter(where kind='cart') carts,
 count(*) filter(where kind='favorite') favorites,count(*) filter(where kind in ('search','empty')) searches,
 count(*) filter(where kind='empty') missing,count(*) filter(where kind='purchase') sales,
 count(*) filter(where kind='purchase' and place='recommend') attributed
 from data d cross join lateral (values('total','Tous'),('jour',to_char(at at time zone 'UTC','YYYY-MM-DD')),('produit',name),('boutique',shop_name),('catégorie',category),('recherche',nullif(term,'')),('zone',place),('heure',to_char(at at time zone 'UTC','HH24')),('action',kind),('prix',price_band),('marque',brand)) k(axis,label)
 where label is not null group by k.axis,k.label having k.axis<>'recherche' or count(distinct buyer)>=3),
 ranked as(select *,row_number() over(partition by axis order by volume desc,label) rn from metrics)
 select coalesce(jsonb_agg(to_jsonb(ranked) order by axis,rn),'[]'::jsonb) from ranked where rn<=100
$$;
revoke all on function smart_save(uuid,text,bigint,jsonb),smart_choice(uuid,boolean,boolean,boolean),smart_ingest(uuid,jsonb),smart_report(timestamptz,timestamptz,uuid) from public,anon,authenticated;
grant execute on function smart_save(uuid,text,bigint,jsonb),smart_choice(uuid,boolean,boolean,boolean),smart_ingest(uuid,jsonb),smart_report(timestamptz,timestamptz,uuid) to service_role;
create or replace function smart_notifications(lo timestamptz,hi timestamptz) returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
select jsonb_build_object('generated',count(*),'sent',count(*) filter(where channel='push' and status='sent' and sent_at is not null),
'failed',count(*) filter(where channel='push' and status='failed'),'read',count(*) filter(where channel='in_app' and read_at is not null),
'skipped',count(*) filter(where status='skipped')) from notifications where category='recommendations' and created_at>=lo and created_at<hi
$$;
revoke all on function smart_notifications(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function smart_notifications(timestamptz,timestamptz) to service_role;
commit;
