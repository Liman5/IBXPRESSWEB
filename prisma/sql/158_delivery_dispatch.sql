begin;
-- Une ancienne définition de la RPC peut avoir des colonnes OUT différentes.
-- Préserver l'OID et les dépendances lorsque la signature de 156 est déjà en place.
do $upgrade$
begin
 if exists (
   select 1 from pg_catalog.pg_proc p
   where p.oid=to_regprocedure('public.delivery_candidates(uuid,uuid)')
   and (
     p.proargnames is distinct from array['p_driver','p_id','mission_id','driver_id','user_id','direct','shop_name','expires_at']::text[]
     or p.proallargtypes is distinct from array['uuid','uuid','uuid','uuid','uuid','boolean','text','timestamptz']::regtype[]::oid[]
     or p.proargmodes is distinct from array['i','i','t','t','t','t','t','t']::"char"[]
     or not p.proretset
   )
 ) then
   drop function public.delivery_candidates(uuid,uuid) restrict;
 end if;
end $upgrade$;
create or replace function public.delivery_candidates(p_driver uuid default null,p_id uuid default null)
returns table(mission_id uuid,driver_id uuid,user_id uuid,direct boolean,shop_name text,expires_at timestamptz)
language sql stable set search_path=public as $$
 select m.id,d.id,d.user_id,x.state='pending',sp.shop_name::text,case when x.state='pending' then x.expires_at end
 from delivery_orders m join delivery_drivers d on d.country_code=m.country_code
 join driver_levels l on l.level=d.level
 join seller_profiles sp on sp.id=m.seller_id and sp.user_id<>d.user_id
 left join delivery_coverage c on c.driver_id=d.id
 left join delivery_direct x on x.delivery_id=m.id
 left join delivery_zones z on z.id=m.zone_id
 where (p_driver is null or d.id=p_driver) and (p_id is null or m.id=p_id)
 and m.mode='ibxpress_driver' and (m.status='waiting_for_driver' or (p_id is not null and m.status='created')) and m.driver_id is null
 and (x.state is null or x.state='published' or
 (x.state='pending' and x.driver_id=d.id and x.expires_at>now()))
 and l.is_active and d.status='approved' and d.is_available
 and exists(select 1 from profiles p where p.id=d.user_id and nullif(trim(p.avatar_url),'') is not null)
 and d.location_unavailable_at is null
 and d.verification_level>=l.required_verification_level
 and d.active_deliveries<l.max_active_deliveries and m.parcel_value<=l.max_parcel_value
 and (l.max_weight_kg is null or m.parcel_weight_kg is null or m.parcel_weight_kg<=l.max_weight_kg)
 and (not m.parcel_is_fragile or (d.level>=3 and l.can_handle_fragile))
 and (coalesce(cardinality(l.allowed_zones),0)=0 or z.zone_code=any(l.allowed_zones))
 and m.dropoff_country_code=d.country_code
 and (lower(trim(m.pickup_city))=lower(trim(m.dropoff_city)) or c.intercity)
 and not exists(select 1 from unnest(array[m.pickup_city,m.dropoff_city]) city
   where not exists(select 1 from unnest(coalesce(c.cities,array[d.city])) a
     where lower(trim(a))=lower(trim(city)) and trim(a)<>''))
 and exists(select 1 from driver_vehicles v where v.driver_id=d.id and v.is_active
   and (v.capacity_weight_kg is null or m.parcel_weight_kg is null or v.capacity_weight_kg>=m.parcel_weight_kg+coalesce((select sum(a.parcel_weight_kg) from delivery_orders a where a.driver_id=d.id and a.id<>m.id and a.status in ('driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup','pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification')),0)))
 and delivery_driver_retake_blocked_until(m.id,d.id) is null
$$;

-- Une fonction recréée reçoit par défaut EXECUTE pour PUBLIC.
revoke execute on function public.delivery_candidates(uuid,uuid) from public,anon,authenticated;
grant execute on function public.delivery_candidates(uuid,uuid) to service_role;

-- État courant par destinataire. Aucune adresse, coordonnée, preuve ou identité client.
create table public.delivery_signal(
 user_id uuid not null references public.profiles(id) on delete cascade,
 mission_id uuid not null references public.delivery_orders(id) on delete cascade,
 revision bigint not null default 1, kind text not null check(kind in ('offer','direct','active','remove','snapshot')),
 expires_at timestamptz, changed_at timestamptz not null default clock_timestamp(),
 primary key(user_id,mission_id));
create index delivery_signal_mission on public.delivery_signal(mission_id) where kind<>'remove';
alter table public.delivery_signal enable row level security;
revoke all on public.delivery_signal from anon,authenticated,public;
grant select on public.delivery_signal to authenticated;
create policy own_delivery_signals on public.delivery_signal for select to authenticated using(user_id=(select auth.uid()));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.delivery_signal;
 end if;
end $$;
-- Un livreur peut devenir éligible après publication (zones ou disponibilité).
-- Inscription silencieuse pour recevoir le retrait des cartes déjà synchronisées.
create function public.delivery_watch(p_driver uuid,p_ids uuid[]) returns void
language plpgsql security definer set search_path=public as $$
begin
 insert into delivery_signal as t(user_id,mission_id,kind,expires_at)
 select c.user_id,c.mission_id,'snapshot',c.expires_at from delivery_candidates(p_driver,null) c
 where c.mission_id=any(p_ids)
 on conflict(user_id,mission_id) do update set revision=t.revision+1,kind='snapshot',changed_at=clock_timestamp(),expires_at=excluded.expires_at
 where t.kind='remove';
end $$;
revoke all on function public.delivery_watch(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.delivery_watch(uuid,uuid[]) to service_role;
create function public.delivery_signal_refresh(mid uuid) returns void language plpgsql security definer set search_path=public as $$
declare m delivery_orders;
begin
 select * into m from delivery_orders where id=mid;
 if m.mode is distinct from 'ibxpress_driver' then return; end if;
 with audience as materialized (
   select distinct user_id,case when direct then 'direct' else 'offer' end kind,expires_at from delivery_candidates(null,mid)
   where m.status='waiting_for_driver'
   union all
   select user_id,'active',null::timestamptz from delivery_drivers where id=m.driver_id
     and m.status in ('driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup','pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification')
 ), recipients as (
   select user_id,kind,expires_at from audience
   union all select s.user_id,'remove',null from delivery_signal s where s.mission_id=mid and s.kind<>'remove'
     and not exists(select from audience a where a.user_id=s.user_id)
 )
 insert into delivery_signal as t(user_id,mission_id,kind,expires_at)
 select user_id,mid,kind,expires_at from recipients
 on conflict(user_id,mission_id) do update set revision=t.revision+1,kind=excluded.kind,expires_at=excluded.expires_at,changed_at=clock_timestamp();
end $$;
create function public.delivery_emit_change() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_table_name='delivery_direct' then perform delivery_signal_refresh(new.delivery_id);
 else perform delivery_signal_refresh(new.id); end if;
 return new;
end $$;
revoke all on function public.delivery_signal_refresh(uuid),public.delivery_emit_change() from public,anon,authenticated;
create trigger delivery_order_signal after insert or update of status,driver_id on public.delivery_orders for each row execute function public.delivery_emit_change();
create trigger delivery_direct_signal after insert or update of state,expires_at on public.delivery_direct for each row execute function public.delivery_emit_change();
-- Inscrire les destinataires déjà en attente pour recevoir les futurs retraits.
do $$ declare mid uuid; begin
 for mid in select id from delivery_orders where mode='ibxpress_driver' and status in ('waiting_for_driver','driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup','pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification')
 loop perform delivery_signal_refresh(mid); end loop;
end $$;
create or replace function public.delivery_activity(p_driver uuid) returns jsonb language sql stable
set search_path=public set timezone='UTC' as $$
with periods(label,since) as (
 values ('Jour',current_date::timestamptz),('Semaine',date_trunc('week',now())),('Mois',date_trunc('month',now()))
), closed as (
 select status,delivered_at,case when status='delivered' then delivered_at when status='cancelled' then cancelled_at else updated_at end ended from delivery_orders where driver_id=p_driver
 and status in ('delivered','cancelled','returned_to_seller','failed')
), offers as (
 select round(100.0*count(*) filter(where status='accepted')/nullif(count(*),0)) rate
 from delivery_offers where driver_id=p_driver and status in ('accepted','declined')
)
select jsonb_build_object('total',count(*) filter(where status='delivered'),
 'today',count(*) filter(where status='delivered' and delivered_at>=current_date),
 'month',count(*) filter(where status='delivered' and delivered_at>=date_trunc('month',now())),
 'cancelled',count(*) filter(where status='cancelled'),
 'success',round(100.0*count(*) filter(where status='delivered')/nullif(count(*),0)),
 'acceptance',(select rate from offers),
 'cancellationRate',round(100.0*count(*) filter(where status='cancelled')/nullif(count(*),0)),
 'periods',(select jsonb_agg(jsonb_build_object('label',p.label,'delivered',a.n,'success',a.success,'cancellation',a.cancelled,'acceptance',r.rate) order by p.since desc,p.label)
 from periods p cross join lateral (
  select count(*) filter(where status='delivered') n,
   round(100.0*count(*) filter(where status='delivered')/nullif(count(*),0)) success,
   round(100.0*count(*) filter(where status='cancelled')/nullif(count(*),0)) cancelled
  from closed where ended>=p.since) a
 cross join lateral (select round(100.0*count(*) filter(where status='accepted')/nullif(count(*),0)) rate
 from delivery_offers where driver_id=p_driver and status in ('accepted','declined') and responded_at>=p.since) r),
 'earnings',(select coalesce(jsonb_agg(e),'[]') from (
 select currency,coalesce(sum(amount) filter(where created_at>=current_date),0) as today,
 coalesce(sum(amount) filter(where created_at>=date_trunc('week',now())),0) as week,
 coalesce(sum(amount) filter(where created_at>=date_trunc('month',now())),0) as month
 from delivery_payouts where driver_id=p_driver and status in ('pending','available','paid')
 group by currency) e)) from closed
$$;
create or replace function public.delivery_directory(p_seller uuid) returns setof jsonb language sql stable set search_path=public as $$
 with local as (
 select d.id,d.user_id,d.full_name,(d.is_available and exists(select 1 from profiles where id=d.user_id and nullif(trim(avatar_url),'') is not null) and d.location_unavailable_at is null and d.active_deliveries<l.max_active_deliveries and d.verification_level>=l.required_verification_level) is_available,d.level,d.rating_avg,d.rating_count,
 (select avatar_url from profiles where id=d.user_id) photo,
 coalesce(c.cities,array_remove(array[d.city],null)) cities,r.state,
 exists(select 1 from seller_pickup_points p where p.seller_id=p_seller and p.is_active and p.country_code=d.country_code
 and exists(select 1 from unnest(coalesce(c.cities,array[d.city])) a where lower(trim(a))=lower(trim(p.city)))) nearby
 from delivery_drivers d join driver_levels l on l.level=d.level and l.is_active left join delivery_coverage c on c.driver_id=d.id
 left join delivery_connections r on r.driver_id=d.id and r.seller_id=p_seller
 where d.status='approved' and not exists(select 1 from seller_profiles sp where sp.id=p_seller and sp.user_id=d.user_id)
 ), ranked as (
 select l.*,a.total,a.success,a.collaborations,v.vehicles from local l
 cross join lateral (select count(*) filter(where status='delivered') total,
 round(100.0*count(*) filter(where status='delivered')/nullif(count(*),0)) success,
 count(*) filter(where seller_id=p_seller and status='delivered') collaborations
 from delivery_orders where driver_id=l.id and status in ('delivered','failed','cancelled','returned_to_seller')) a
 cross join lateral (select array_agg(vehicle_type) vehicles from driver_vehicles where driver_id=l.id and is_active) v
 where l.state is not null or (l.nearby and nullif(trim(l.photo),'') is not null)
 )
 select jsonb_build_object('id',id,'name',full_name,'available',is_available,'cities',cities,
 'photo',photo,'state',state,'nearby',nearby,'total',total,'success',success,'rating',case when rating_count>0 then rating_avg end,
 'level',level,'vehicles',vehicles,'collaborations',collaborations,'contact',case when state='accepted' then user_id end)
 from (select ranked.*,row_number() over(
 partition by is_available,success is null order by success desc nulls last,
 rating_avg desc nulls last,total desc,level desc,md5(id::text||current_date::text)) pos
 from ranked) rotation
 order by is_available desc,pos,success desc nulls last
$$;
commit;
