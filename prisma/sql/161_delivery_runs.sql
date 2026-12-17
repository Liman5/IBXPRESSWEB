begin;
alter table public.delivery_network_settings add column run_limit int not null default 4 check(run_limit between 2 and 8);
create table public.delivery_runs(
 id uuid primary key default gen_random_uuid(),seller_id uuid not null references seller_profiles,
 stops uuid[] not null check(cardinality(stops) between 2 and 8),
 target uuid references delivery_drivers,driver_id uuid references delivery_drivers,
 state text not null default 'pending' check(state in ('pending','accepted','cancelled','closed')),
 expires_at timestamptz not null, km numeric,minutes integer, declined uuid[] not null default '{}'
);
create index delivery_runs_pending on public.delivery_runs using gin(stops) where state='pending';
create index delivery_runs_driver on public.delivery_runs(driver_id);
alter table public.delivery_runs enable row level security;
revoke all on public.delivery_runs from public,anon,authenticated;
grant select on public.delivery_runs to service_role;
create or replace function public.delivery_individual(p_driver uuid default null,p_id uuid default null)
returns table(mission_id uuid,driver_id uuid,user_id uuid,direct boolean,shop_name text,expires_at timestamptz)
language sql stable set search_path=public as $$
 select m.id,d.id,d.user_id,x.state='pending',sp.shop_name::text,case when x.state='pending' then x.expires_at end
 from delivery_orders m join delivery_drivers d on d.country_code=m.country_code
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



-- N'afficher aucune offre individuelle pendant le délai de réponse.
create or replace function public.delivery_candidates(p_driver uuid default null,p_id uuid default null)
returns table(mission_id uuid,driver_id uuid,user_id uuid,direct boolean,shop_name text,expires_at timestamptz)
language sql stable set search_path=public as $$
 select c.* from delivery_individual(p_driver,p_id) c where not exists(
 select from delivery_runs r where r.state='pending' and r.expires_at>now() and r.stops @> array[c.mission_id])
$$;
create function public.delivery_run_candidates(r delivery_runs,p_driver uuid)
returns table(did uuid,uid uuid) language sql stable set search_path=public as $$
 select d.id,d.user_id from delivery_drivers d join delivery_hours h on h.driver_id=d.id
 join driver_levels l on l.level=d.level
 where r.state='pending' and r.expires_at>now() and h.tours and d.active_deliveries=0
 and not d.id=any(r.declined) and (p_driver is null or d.id=p_driver)
 and (r.target is null or (d.id=r.target and exists(select from delivery_connections where seller_id=r.seller_id and driver_id=d.id and state='accepted')))
 and least(h.capacity,l.max_active_deliveries)>=cardinality(r.stops)
 and exists(select from driver_vehicles v where v.driver_id=d.id and v.is_active and v.capacity_weight_kg>=(select sum(parcel_weight_kg) from delivery_orders where id=any(r.stops)))
 and not exists(select from unnest(r.stops) a where not exists(select from delivery_individual(d.id,a)))
$$;
create function public.delivery_make_run(p_seller uuid,p_ids uuid[],p_target uuid,p_km numeric,p_minutes int,p_drafts uuid[] default '{}')
returns table(run_id uuid,recipient uuid) language plpgsql security definer set search_path=public as $$
declare r delivery_runs; mid uuid;
begin
 perform from delivery_orders where id=any(p_ids) order by id for update;
 if cardinality(p_ids)>(select run_limit from delivery_network_settings) or
 (select count(*) from delivery_orders m where m.id=any(p_ids) and ((m.status='waiting_for_driver' and not m.id=any(p_drafts))
 or (m.status='created' and m.id=any(p_drafts) and m.delivery_fee is not null and not exists(select from delivery_direct where delivery_id=m.id)))
 and m.seller_id=p_seller and m.driver_id is null and mode='ibxpress_driver' and m.parcel_weight_kg>0
 and m.driver_amount is not null and pickup_lat is not null and pickup_lng is not null and dropoff_lat is not null and dropoff_lng is not null
 and not exists(select from delivery_direct where delivery_id=m.id and state<>'published')
 and not exists(select from delivery_runs where state='pending' and expires_at>now() and stops @> array[m.id]))<>cardinality(p_ids)
 or (select count(distinct (pickup_lat,pickup_lng,pickup_address,currency)) from delivery_orders where id=any(p_ids))<>1
 then raise exception 'incompatible'; end if;
 insert into delivery_runs(seller_id,stops,target,expires_at,km,minutes)
 select p_seller,p_ids,p_target,now()+make_interval(mins=>response_minutes),p_km,p_minutes from delivery_network_settings returning * into r;
 -- La réservation existe déjà. Aucun signal de mission individuelle ne peut sortir.
 for mid in select id from delivery_orders where id=any(p_ids) and status='created' loop
 perform delivery_apply_transition(mid,'created','waiting_for_driver','DELIVERY_CONFIRMED','seller',
 (select user_id from seller_profiles where id=p_seller),
 (select jsonb_build_object('runId',r.id,'deliveryFee',delivery_fee,'driverAmount',driver_amount,'mode',mode) from delivery_orders where id=mid),true);
 end loop;
 if p_target is not null then
 insert into delivery_direct(delivery_id,driver_id,state,expires_at,urgent)
 select id,p_target,'pending',r.expires_at,false from delivery_orders where id=any(p_ids)
 on conflict(delivery_id) do update set driver_id=p_target,state='pending',expires_at=r.expires_at,urgent=false;
 end if;
 return query select r.id,c.uid from delivery_run_candidates(r,null) c;
 if not found then raise exception 'no_candidates'; end if;
 if p_target is null then foreach mid in array p_ids loop perform delivery_signal_refresh(mid); end loop;end if;
end $$;
create function public.delivery_answer_run(p_id uuid,p_driver uuid,p_accept bool) returns void
language plpgsql security definer set search_path=public as $$
declare r delivery_runs; mid uuid;
begin
 select * into r from delivery_runs where id=p_id;
 perform from delivery_orders where id=any(r.stops) order by id for update;
 select * into r from delivery_runs where id=p_id for update;
 perform from delivery_drivers where id=p_driver for update;
 perform from delivery_hours where driver_id=p_driver for update;
 if not exists(select from delivery_run_candidates(r,p_driver)) then raise exception 'unavailable'; end if;
 if not p_accept then
 update delivery_runs set declined=array_append(declined,p_driver),state=case when target is null then 'pending' else 'cancelled' end where id=p_id;
 if r.target is not null then update delivery_direct set state='declined' where delivery_id=any(r.stops) and driver_id=p_driver and state='pending';end if;
 return;
 end if;
 update delivery_runs set state='accepted',driver_id=p_driver where id=p_id;
 foreach mid in array r.stops loop perform delivery_accept_mission(mid,p_driver); end loop;
end $$;
create function public.delivery_run_change() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_table_name='delivery_direct' then
 if exists(select from delivery_runs where state='pending' and expires_at>now() and stops @> array[new.delivery_id] and (target is distinct from new.driver_id or new.state<>'pending' or expires_at is distinct from new.expires_at)) then raise exception 'run_pending'; end if;
 elsif new.status in ('delivered','cancelled','failed','returned_to_seller') and old.driver_id is not null then
 update delivery_runs r set state='closed' where state='accepted' and driver_id=old.driver_id and stops @> array[new.id]
 and not exists(select from delivery_orders m where m.id=any(r.stops) and m.driver_id=r.driver_id and m.status not in ('delivered','cancelled','failed','returned_to_seller'));
 elsif old.status='waiting_for_driver' and old.status<>new.status then
 update delivery_runs set state='cancelled' where state='pending' and stops @> array[new.id];
 end if;
 return new;
end $$;
create trigger delivery_run_order after update of status on delivery_orders for each row execute function delivery_run_change();
create trigger delivery_run_direct before insert or update on delivery_direct for each row execute function delivery_run_change();
create function public.delivery_run_list(p_driver uuid) returns setof jsonb language sql stable set search_path=public as $$
 select jsonb_build_object('id',r.id,'active',r.state='accepted','km',km,'minutes',minutes,'expires',expires_at,
 'from',min(m.pickup_city),'kg',sum(m.parcel_weight_kg),'amount',sum(m.driver_amount),'currency',min(m.currency),
 'stops',jsonb_agg(jsonb_build_object('city',m.dropoff_city,'id',case when r.driver_id=p_driver and m.driver_id=p_driver then m.id end,
 'status',m.status,'fragile',m.parcel_is_fragile) order by array_position(r.stops,m.id)))
 from delivery_runs r join delivery_orders m on m.id=any(r.stops)
 where (r.state='accepted' and r.driver_id=p_driver and m.driver_id=p_driver)
 or (r.state='pending' and r.expires_at>now() and exists(select from delivery_run_candidates(r,p_driver)))
 group by r.id having bool_or(m.status not in ('cancelled','failed','delivered','returned_to_seller'))
 limit 30
$$;
revoke all on function public.delivery_run_change,public.delivery_run_list,public.delivery_individual,public.delivery_run_candidates,public.delivery_make_run,public.delivery_answer_run from public,anon,authenticated;
grant execute on function public.delivery_run_list,public.delivery_individual,public.delivery_run_candidates,public.delivery_make_run,public.delivery_answer_run to service_role;
commit;