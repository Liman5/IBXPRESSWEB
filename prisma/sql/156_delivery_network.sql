-- Exécuter après 155, avant la publication des clients.
begin;
revoke execute on function public.delivery_last_location,public.delivery_record_location,public.delivery_declare_location_unavailable from public,anon,authenticated;
grant execute on function public.delivery_last_location,public.delivery_record_location,public.delivery_declare_location_unavailable to service_role;
create table public.delivery_network_settings (
 singleton boolean primary key default true check(singleton),
 banner text, response_minutes integer not null default 15 check(response_minutes between 1 and 1440)
);
insert into public.delivery_network_settings default values;
create table public.delivery_coverage (
 driver_id uuid primary key references public.delivery_drivers(id) on delete cascade,
 cities text[] not null check(cardinality(cities) between 1 and 50),
 intercity boolean not null default false
);
create table public.delivery_connections (
 seller_id uuid references public.seller_profiles(id) on delete cascade,
 driver_id uuid references public.delivery_drivers(id) on delete cascade,
 state text not null check(state in ('favorite','pending','accepted','declined','ended')),
 updated_at timestamptz not null default now(), primary key(seller_id,driver_id)
);
create index on public.delivery_connections(driver_id);
create table public.delivery_direct (
 delivery_id uuid primary key references public.delivery_orders(id) on delete cascade,
 driver_id uuid not null references public.delivery_drivers(id),
 state text not null check(state in ('pending','accepted','declined','cancelled','published')),
 expires_at timestamptz not null
);
alter table public.delivery_network_settings enable row level security;
alter table public.delivery_coverage enable row level security;
alter table public.delivery_connections enable row level security;
alter table public.delivery_direct enable row level security;

-- Dates UTC, historique complet sans limite de pagination.
create function public.delivery_activity(p_driver uuid) returns jsonb language sql stable
set search_path=public set timezone='UTC' as $$
with closed as (
 select status,delivered_at from delivery_orders where driver_id=p_driver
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
 'earnings',(select coalesce(jsonb_agg(e),'[]') from (
 select currency,coalesce(sum(amount) filter(where created_at>=current_date),0) as today,
 coalesce(sum(amount) filter(where created_at>=date_trunc('week',now())),0) as week,
 coalesce(sum(amount) filter(where created_at>=date_trunc('month',now())),0) as month
 from delivery_payouts where driver_id=p_driver and status in ('pending','available','paid')
 group by currency) e)) from closed
$$;

-- Même ordre de verrous que delivery_verify_code. La version attendue empêche
-- un double clic ou une requête rejouée de consommer une génération.
create function public.delivery_issue_pickup(p_id uuid,p_driver uuid,p_actor uuid,
 p_expected int,p_hash text,p_cipher text,p_attempts int) returns public.delivery_codes
language plpgsql set search_path=public as $$
declare m delivery_orders; c delivery_codes;
begin
 select * into m from delivery_orders where id=p_id for update;
 if m.driver_id is distinct from p_driver or m.status not in ('driver_arrived_pickup','pickup_verification')
 or not exists(select 1 from delivery_drivers where id=p_driver and user_id=p_actor and status='approved') or exists(select 1 from seller_profiles where id=m.seller_id and user_id=p_actor)
 then raise exception 'pickup_unavailable'; end if;
 select * into c from delivery_codes where delivery_id=p_id and purpose='pickup' for update;
 if c.consumed_at is not null then raise exception 'pickup_consumed'; end if;
 if c.id is not null and (p_expected is null or p_expected<>c.issue_count) then return c; end if;
 if c.code_hash=p_hash then raise exception 'pickup_repeat';end if;
 if coalesce(c.issue_count,0)>=5 then raise exception 'pickup_limit'; end if;
 insert into delivery_codes(delivery_id,purpose,code_hash,code_cipher,max_attempts,expires_at,issued_by)
 values(p_id,'pickup',p_hash,p_cipher,p_attempts,now()+interval '30 minutes',p_actor)
 on conflict(delivery_id,purpose) do update set code_hash=p_hash,code_cipher=p_cipher,
 attempts=0,issue_count=delivery_codes.issue_count+1,expires_at=excluded.expires_at,
 issued_by=p_actor,issued_at=now() returning * into c;
 insert into delivery_events(delivery_id,order_id,event_type,actor_type,actor_id,status_from,status_to,source,metadata)
 values(p_id,m.order_id,'PICKUP_CODE_ISSUED','driver',p_actor,m.status,m.status,'api',
 jsonb_build_object('issueCount',c.issue_count,'expiresAt',c.expires_at));
 return c;
end $$;
revoke execute on function public.delivery_issue_pickup,public.delivery_activity from public,anon,authenticated;
grant execute on function public.delivery_issue_pickup,public.delivery_activity to service_role;

-- Même sélection pour le radar, les notifications et la décision sous verrou.
create function public.delivery_candidates(p_driver uuid default null,p_id uuid default null)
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
   and (v.capacity_weight_kg is null or m.parcel_weight_kg is null or v.capacity_weight_kg>=m.parcel_weight_kg))
 and delivery_driver_retake_blocked_until(m.id,d.id) is null
$$;

create function public.delivery_target(p_seller uuid,p_id uuid,p_driver uuid,p_action text)
returns void language plpgsql set search_path=public as $$
declare m delivery_orders; x delivery_direct;
begin
 select * into m from delivery_orders where id=p_id and seller_id=p_seller for update;
 if m.id is null or m.mode<>'ibxpress_driver' or m.driver_id is not null or m.status not in ('created','waiting_for_driver')
 then raise exception 'mission_unavailable'; end if;
 select * into x from delivery_direct where delivery_id=p_id for update;
 if p_action='cancel' then
   update delivery_direct set state='cancelled' where delivery_id=p_id and state='pending';
   return;
 end if;
 if x.state='pending' and x.expires_at>now() then
   if m.status='created' and p_action='offer' and x.driver_id=p_driver then return; end if;
   raise exception 'pending';
 end if;
 if p_action='publish' then
   update delivery_direct set state='published' where delivery_id=p_id;
   return;
 end if;
 if p_action<>'offer' or not exists(select 1 from delivery_connections where seller_id=p_seller
   and driver_id=p_driver and state in ('favorite','accepted','pending'))
 then raise exception 'not_connected'; end if;
 delete from delivery_direct where delivery_id=p_id;
 if not exists(select 1 from delivery_candidates(p_driver,p_id)) then raise exception 'incompatible'; end if;
 insert into delivery_direct select p_id,p_driver,'pending',now()+make_interval(mins=>response_minutes)
 from delivery_network_settings;
end $$;

create function public.delivery_guard_assignment() returns trigger language plpgsql set search_path=public as $$
begin
 if old.mode='ibxpress_driver' and old.status='waiting_for_driver' and new.status='driver_assigned' then
   if new.driver_id is null or not exists(select 1 from delivery_candidates(new.driver_id,old.id))
   then raise exception 'CONFLIT_LIVRAISON: Proposition indisponible ou trajet incompatible.'; end if;
   update delivery_direct set state='accepted' where delivery_id=old.id and state='pending';
 elsif old.mode='ibxpress_driver' and old.driver_id is not null and new.driver_id is null then
   update delivery_direct set state='cancelled' where delivery_id=old.id and state='accepted';
   update delivery_codes set expires_at=now() where delivery_id=old.id and purpose='pickup' and consumed_at is null;
 end if;
 return new;
end $$;
create trigger guard_delivery_assignment before update of driver_id on public.delivery_orders
 for each row execute function public.delivery_guard_assignment();
create function public.delivery_guard_refusal() returns trigger language plpgsql set search_path=public as $$
begin
 if new.status='declined' then
   update delivery_direct set state='declined' where delivery_id=new.delivery_id and driver_id=new.driver_id
     and state='pending' and expires_at>now();
 end if;
 return new;
end $$;
create trigger guard_delivery_refusal after insert or update on public.delivery_offers
 for each row execute function public.delivery_guard_refusal();

revoke execute on function public.delivery_target,public.delivery_candidates,public.delivery_accept_mission,
 public.delivery_decline_mission,public.delivery_verify_code from public,anon,authenticated;
grant execute on function public.delivery_target,public.delivery_candidates,public.delivery_accept_mission,
 public.delivery_decline_mission,public.delivery_verify_code to service_role;

create function public.delivery_directory(p_seller uuid) returns setof jsonb language sql stable set search_path=public as $$
 with local as (
 select d.id,d.user_id,d.full_name,(d.is_available and d.location_unavailable_at is null and d.active_deliveries<l.max_active_deliveries and d.verification_level>=l.required_verification_level) is_available,d.level,d.rating_avg,d.rating_count,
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
 where l.state is not null or l.nearby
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
revoke execute on function public.delivery_directory from public,anon,authenticated;
grant execute on function public.delivery_directory to service_role;
-- Ne jamais reprendre la dernière position d’un précédent livreur.
create or replace function public.delivery_last_location(p_delivery_id uuid)
returns table(lat numeric,lng numeric,accuracy_m numeric,recorded_at timestamptz)
language sql security definer set search_path=public as $$
 select l.lat,l.lng,l.accuracy_m,l.recorded_at from delivery_locations l
 join delivery_orders m on m.id=l.delivery_id and m.driver_id=l.driver_id
 where l.delivery_id=p_delivery_id and l.recorded_at>=m.assigned_at
 order by l.recorded_at desc limit 1
$$;

-- Une seule alerte de proximité par trajet et livreur, sans historique GPS supplémentaire.
create table public.delivery_approaches (
 delivery_id uuid references public.delivery_orders(id) on delete cascade,
 driver_id uuid references public.delivery_drivers(id) on delete cascade,
 leg text check(leg in ('pickup','dropoff')), primary key(delivery_id,driver_id,leg)
);
alter table public.delivery_approaches enable row level security;
create function public.delivery_approach(p_id uuid,p_driver uuid) returns jsonb
language plpgsql set search_path=public as $$
declare m delivery_orders; point record; x numeric; y numeric; segment text; recipient uuid;
begin
 select * into m from delivery_orders where id=p_id and driver_id=p_driver;
 if m.status='driver_en_route_to_pickup' then
  x:=m.pickup_lat; y:=m.pickup_lng; segment:='pickup';
  select user_id into recipient from seller_profiles where id=m.seller_id;
 elsif m.status='in_transit' then
  x:=m.dropoff_lat; y:=m.dropoff_lng; segment:='dropoff'; recipient:=m.buyer_id;
 else return null; end if;
 if recipient is null or x is null or y is null or (x=0 and y=0) then return null; end if;
 select * into point from delivery_last_location(p_id);
 if point.recorded_at is null or point.recorded_at<now()-interval '30 seconds'
    or point.accuracy_m is null or point.accuracy_m>50 then return null; end if;
 if 111320*sqrt(power(point.lat-x,2)+power((point.lng-y)*cos(radians(x)),2))>150 then return null; end if;
 insert into delivery_approaches values(p_id,p_driver,segment) on conflict do nothing;
 if not found then return null; end if;
 return jsonb_build_object('leg',segment,'recipient',recipient);
end $$;
revoke execute on function public.delivery_approach from public,anon,authenticated;
grant execute on function public.delivery_approach to service_role;
commit;
