begin;

-- Le destinataire ne doit pas pouvoir accepter sa propre livraison.
-- Ce filtre est utilisé par les offres individuelles et les tournées,
-- puis revérifié par la transaction qui attribue la mission.
create or replace function public.delivery_individual(p_driver uuid default null,p_id uuid default null)
returns table(mission_id uuid,driver_id uuid,user_id uuid,direct boolean,shop_name text,expires_at timestamptz)
language sql stable set search_path=public as $$
 select m.id,d.id,d.user_id,x.state='pending',sp.shop_name::text,case when x.state='pending' then x.expires_at end
 from delivery_orders m join delivery_drivers d on d.country_code=m.country_code and d.user_id is distinct from m.buyer_id
 join driver_levels l on l.level=d.level
 join seller_profiles sp on sp.id=m.seller_id and sp.user_id<>d.user_id
 left join delivery_hours h on h.driver_id=d.id left join delivery_coverage c on c.driver_id=d.id
 left join delivery_direct x on x.delivery_id=m.id
 left join delivery_zones z on z.id=m.zone_id
 where (p_driver is null or d.id=p_driver) and (p_id is null or m.id=p_id)
 and m.mode='ibxpress_driver' and (m.status='waiting_for_driver' or (p_id is not null and m.status='created')) and m.driver_id is null
 and (x.state is null or x.state='published' or
 (x.state='pending' and x.driver_id=d.id and x.expires_at>now()))
 and l.is_active and d.status='approved' and d.is_available
 and d.active_deliveries<coalesce(h.capacity,1)
 and (delivery_shift(h)='Disponible' or (h.urgent and delivery_shift(h)='Hors horaires'
 and (x.urgent and x.state='pending' or current_setting('delivery.urgent',true)=m.id::text)
 and exists(select from delivery_connections where driver_id=d.id and seller_id=m.seller_id and state='accepted')))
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

commit;
