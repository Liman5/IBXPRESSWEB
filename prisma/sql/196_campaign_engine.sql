-- IBX Campaign Engine. Prérequis 130_public_products, 96 et 97.
begin;
create table if not exists public.ibx_assets(
 id uuid primary key default gen_random_uuid(), name text not null,
 kind text not null check(kind in ('launch','popup','festive','widget','shared')),
 object_key text unique not null check(object_key like 'campaigns/%'),
 url text not null check(url like 'https://%'), width int not null check(width>0),
 height int not null check(height>0), bytes int not null check(bytes>0),
 actor uuid not null, created_at timestamptz not null default now()
);
create table if not exists public.ibx_campaigns(
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('launch','popup','festive','widget')),
 published boolean not null default false, enabled boolean not null default false,
 starts timestamptz, ends timestamptz, priority int not null default 0,
 pages text[] not null, config jsonb not null, image uuid references public.ibx_assets(id) on delete restrict,
 art uuid references public.ibx_assets(id) on delete restrict, actor uuid not null,
 revision int not null default 1, updated_at timestamptz not null default now(),
 check(starts is null or ends is null or starts<ends), check(not enabled or published),
 check(jsonb_typeof(config)='object' and octet_length(config::text)<16384)
);
create index if not exists ibx_schedule on public.ibx_campaigns(kind,priority desc,ends,starts) where enabled and published;
create index if not exists ibx_image_ref on public.ibx_campaigns(image);
create index if not exists ibx_art_ref on public.ibx_campaigns(art);
create table if not exists public.ibx_campaign_log(
 campaign_id uuid not null, revision int not null, actor uuid not null, snapshot jsonb not null,
 created_at timestamptz not null default now(), primary key(campaign_id,revision)
);
create index if not exists ibx_history on public.ibx_campaign_log(created_at desc);
create or replace function public.ibx_campaign_audit() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.kind<>old.kind then raise exception 'Type immuable'; end if;
  new.revision:=old.revision+1;
 end if;
 new.updated_at:=now();
 insert into public.ibx_campaign_log(campaign_id,revision,actor,snapshot) values(new.id,new.revision,new.actor,to_jsonb(new));
 return new;
end $$;
drop trigger if exists ibx_audit on public.ibx_campaigns;
create trigger ibx_audit before insert or update on public.ibx_campaigns for each row execute function public.ibx_campaign_audit();
alter table public.ibx_assets enable row level security;
alter table public.ibx_campaigns enable row level security;
alter table public.ibx_campaign_log enable row level security;
revoke all on public.ibx_assets,public.ibx_campaigns,public.ibx_campaign_log from public,anon,authenticated;
grant select,insert,delete on public.ibx_assets to service_role;
grant select,insert,update on public.ibx_campaigns to service_role;
grant select,insert on public.ibx_campaign_log to service_role;

-- Le prix encaissable est products.price. Une annonce flash ne modifie jamais ce prix.
create or replace view public.ibx_offers as
select p.id,p.seller_id,p.name,p.category,p.created_at,p.sold,p.public_stock,
 p.price,greatest(p.old_price,p.price) as original,
 case when p.old_price>p.price then 100*(p.old_price-p.price)/p.old_price else 0 end as discount,
 coalesce(m.images[1],p.image_url) as image,
 (exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_active is not false)
  or cardinality(array(select distinct u from unnest(coalesce(m.images,'{}')||coalesce(p.images,'{}')||array[p.image_url]) u where u is not null and u<>''))>1) as choice,
 f.deadline, f.begins
from public.public_products p
left join lateral (
 select array_agg(pm.public_url order by pm.position,pm.id) as images from public.product_media pm
 where pm.product_id=p.id and pm.media_type='image' and pm.public_url like 'https://%'
) m on true
left join lateral (
 select q.* from (
 select least(s.expires_at, (s.end_date+1)::timestamp at time zone 'UTC') as deadline,
 coalesce((to_jsonb(s)->>'start_date')::timestamptz,s.created_at) as begins
 from public.seller_promos s where s.seller_id=p.seller_id and s.is_active and s.promo_type='flash'
 and s.min_order=0 and s.discount between 1 and 100 and s.live_id is null and s.max_uses is null
 and nullif(trim(s.code),'') is null and (cardinality(s.product_ids)=0 or p.id=any(s.product_ids))
 and p.old_price>p.price and round(100*(p.old_price-p.price)/nullif(p.old_price,0))=s.discount
 ) q where q.begins<=now() and q.deadline>now() order by q.deadline limit 1
) f on true
where p.price>0 and p.currency='XOF' and coalesce(m.images[1],p.image_url) like 'https://%';
revoke all on public.ibx_offers from public,anon,authenticated;
grant select on public.ibx_offers to service_role;
commit;
