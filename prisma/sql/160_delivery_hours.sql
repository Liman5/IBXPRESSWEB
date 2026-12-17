begin;
-- Les positions et les alertes restent auditables, sans simuler une transition métier.
create function public.delivery_event_normalize() returns trigger language plpgsql set search_path=public as $$
begin
 if new.event_type::text='LOCATION_REMINDER' then
   perform pg_advisory_xact_lock(hashtextextended(new.delivery_id::text,91));
   if exists(select from delivery_events where delivery_id=new.delivery_id and event_type='LOCATION_REMINDER'
     and created_at>now()-interval '5 minutes') then return null; end if;
 end if;
 if left(new.event_type::text,9)='LOCATION_' and new.status_to is not null and new.status_from=new.status_to then
   new.metadata:=coalesce(new.metadata,'{}'::jsonb)||jsonb_build_object('observedStatus',new.status_to);
   new.status_from:=null; new.status_to:=null;
 end if;
 return new;
end $$;
create trigger delivery_normalize before insert on public.delivery_events for each row execute function public.delivery_event_normalize();

create table public.delivery_hours(
 driver_id uuid primary key references public.delivery_drivers(id),
 zone text not null default 'Africa/Lome',
 automatic boolean not null default false, until_at timestamptz,
 slots jsonb not null default '[]', exceptions jsonb not null default '[]',
 leave_from date,leave_to date,
 urgent boolean not null default false,calls boolean not null default false,
 capacity integer not null default 1 check(capacity between 1 and 50),
 tours boolean not null default false,
 check(jsonb_typeof(slots)='array' and jsonb_array_length(slots)<=42),
 check(jsonb_typeof(exceptions)='array' and jsonb_array_length(exceptions)<=60),
 check((leave_from is null and leave_to is null) or (leave_from is not null and leave_to>=leave_from and leave_to is not null))
);
alter table public.delivery_hours enable row level security;
revoke all on public.delivery_hours from public,anon,authenticated;
grant select,insert,update on public.delivery_hours to service_role;
create function public.delivery_shift(h delivery_hours,at_time timestamptz default now()) returns text
language plpgsql stable set search_path=public as $$
declare t timestamp:=at_time at time zone coalesce(h.zone,'UTC'); mins int:=extract(hour from t)*60+extract(minute from t);
begin
 if t::date between h.leave_from and h.leave_to then return 'En congé'; end if;
 if h.until_at>at_time then return 'Disponible'; end if;
 if coalesce(h.automatic,false)=false then return case when h.until_at is null then 'Disponible' else 'Durée expirée' end; end if;
 if exists(select from jsonb_to_recordset(h.exceptions) e(day date) where day=t::date) then
   if exists(select from jsonb_to_recordset(h.exceptions) e(day date,a int,b int) where day=t::date and mins>=a and mins<b)
   then return 'Disponible'; end if;
 elsif exists(select from jsonb_to_recordset(h.slots) e(day int,a int,b int) where day=extract(isodow from t) and mins>=a and mins<b)
 then return 'Disponible'; end if;
 return 'Hors horaires';
end $$;
create function public.delivery_save_hours(p_driver uuid,p_data jsonb,p_hours int,p_enabled boolean) returns void language plpgsql set search_path=public as $$
declare h delivery_hours;
begin
 perform from delivery_drivers where id=p_driver and status='approved' for update;
 if not found or p_hours not in (0,2,4,8,12,24) or p_enabled is null then raise exception 'indisponible'; end if;
 h:=jsonb_populate_record(null::delivery_hours,p_data);
 if not exists(select from pg_timezone_names where name=h.zone) or exists(
 select from (select *,lag(b) over(partition by day order by a,b) prev from (
 select day::text,a,b from jsonb_to_recordset(h.slots) x(day int,a int,b int)
 union all select day::text,a,b from jsonb_to_recordset(h.exceptions) x(day date,a int,b int)) w) v
 where day is null or (length(day)<10 and day !~ '^[1-7]$') or a is null or b is null or a<0 or b>1440 or a<prev or (a>=b and not(length(day)=10 and a=0 and b=0)))
 then raise exception 'horaires invalides'; end if;
 h.driver_id:=p_driver;
 h.until_at:=case when p_hours>0 then now()+make_interval(hours=>p_hours) end;
 insert into delivery_hours select h.* on conflict(driver_id) do update set zone=h.zone,automatic=h.automatic,
 slots=h.slots,exceptions=h.exceptions,leave_from=h.leave_from,leave_to=h.leave_to,until_at=h.until_at,
 urgent=h.urgent,calls=h.calls,capacity=h.capacity,tours=h.tours;
 update delivery_drivers set is_available=p_enabled where id=p_driver;
end $$;
alter table public.delivery_direct add column urgent boolean not null default false;

create or replace function public.delivery_candidates(p_driver uuid default null,p_id uuid default null)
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


create or replace function public.delivery_target(p_seller uuid,p_id uuid,p_driver uuid,p_action text)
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
 if p_action not in ('offer','urgent') or not exists(select 1 from delivery_connections where seller_id=p_seller
   and driver_id=p_driver and state='accepted')
 then raise exception 'not_connected'; end if;
 if p_action='urgent' then
   if not exists(select from delivery_hours where driver_id=p_driver and urgent and delivery_shift(delivery_hours)='Hors horaires') then raise exception 'not_urgent'; end if;
   perform set_config('delivery.urgent',p_id::text,true);
 end if;
 delete from delivery_direct where delivery_id=p_id;
 if not exists(select 1 from delivery_candidates(p_driver,p_id)) then raise exception 'incompatible'; end if;
 insert into delivery_direct select p_id,p_driver,'pending',now()+make_interval(mins=>response_minutes),p_action='urgent'
 from delivery_network_settings; perform set_config('delivery.urgent','',true);
end $$;


create function public.delivery_people(p_seller uuid,p_tab text,p_query text,p_city text,p_vehicle text,p_available boolean,p_min int,p_page int)
returns setof jsonb language sql stable set search_path=public as $$
 with people as (
 select j,d.id,d.user_id,d.phone,h.calls,h.urgent,h.slots,h.zone,h.automatic,h.until_at,h.tours,
 least(coalesce(h.capacity,1),l.max_active_deliveries)-d.active_deliveries room,
 case when not d.is_available then 'En pause' when d.location_unavailable_at is not null then 'Localisation indisponible'
 when delivery_shift(h)<>'Disponible' then delivery_shift(h)
 when d.active_deliveries>=least(coalesce(h.capacity,1),l.max_active_deliveries) then 'En livraison'
 when (j->>'available')::boolean then 'Disponible' else 'Indisponible' end label
 from delivery_directory(p_seller) j join delivery_drivers d on d.id=(j->>'id')::uuid
 join driver_levels l on l.level=d.level left join delivery_hours h on h.driver_id=d.id
 where d.verification_level>=l.required_verification_level and case p_tab when 'partners' then j->>'state'='accepted' when 'invites' then j->>'state' in ('pending','favorite')
 else (j->>'nearby')::boolean end
 and strpos(lower(concat_ws(' ',j->>'name',j->>'cities')),lower(p_query))>0
 and (p_city='' or exists(select from jsonb_array_elements_text(j->'cities') c where lower(c)=lower(p_city)))
 and (p_vehicle='' or j->'vehicles' ? p_vehicle))
 select j||jsonb_build_object('available',label='Disponible','label',label,'room',greatest(room,0),'urgent',urgent,
 'slots',case when automatic then slots end,'zone',zone,'until',case when until_at>now() then until_at end,'tours',tours,
 'contact',id,'phone',case when calls and j->>'state'='accepted' then phone end)
 from people where (not p_available or label='Disponible') and (p_min=0 or room>=p_min)
 order by (label='Disponible') desc, ((j->>'collaborations')::int>0) desc,
 row_number() over(partition by label,j->>'success' is null order by (j->>'success')::numeric desc nulls last,
 (j->>'rating')::numeric desc nulls last,(j->>'total')::int desc,md5(id::text||current_date::text)),id
 limit 17 offset greatest(0,p_page)*16
$$;
revoke execute on function public.delivery_people,public.delivery_save_hours,public.delivery_shift,public.delivery_event_normalize from public,anon,authenticated;
grant execute on function public.delivery_people,public.delivery_save_hours,public.delivery_shift to service_role;

create table public.delivery_invitation_log(seller_id uuid, driver_id uuid, sent_at timestamptz default now());
create index delivery_invitation_recent on public.delivery_invitation_log(seller_id,sent_at);
alter table public.delivery_invitation_log enable row level security;
revoke all on public.delivery_invitation_log from public,authenticated,anon;
create function public.delivery_limit_invitation() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.state='pending' then
 perform pg_advisory_xact_lock(hashtextextended(new.seller_id::text,76));
 if exists(select from delivery_invitation_log where seller_id=new.seller_id and driver_id=new.driver_id and sent_at>now()-interval '24 hours')
 or (select count(*) from delivery_invitation_log where seller_id=new.seller_id and sent_at>now()-interval '1 hour')>=20 then raise exception 'invitation limitée'; end if;
 insert into delivery_invitation_log(seller_id,driver_id) values(new.seller_id,new.driver_id);
 end if;
 return new;
end $$;
revoke all on function public.delivery_limit_invitation from public,anon,authenticated;
create trigger delivery_limit_invitation before update of state on public.delivery_connections for each row execute function public.delivery_limit_invitation();
-- Le prochain changement est calculé à la demande, sans tâche par livreur.
create function public.delivery_calendar(p_driver uuid) returns jsonb language sql stable set search_path=public as $$
 with pref as (select h as plan, h.zone, h.until_at, h.slots,h.exceptions,h.automatic,
 h.leave_from,h.leave_to,(now() at time zone h.zone)::date today from delivery_hours h where driver_id=p_driver),
 bounds as (
 select until_at t from pref union all select leave_from::timestamp at time zone zone from pref
 union all select (leave_to+1)::timestamp at time zone zone from pref
 union all select (today+i+mins*interval '1 min') at time zone zone from pref
 cross join generate_series(0,7) i cross join lateral (
 select 0 mins union select unnest(array[a,b]) from jsonb_to_recordset(slots) x(day int,a int,b int) where day=extract(isodow from today+i)
 union select unnest(array[a,b]) from jsonb_to_recordset(exceptions) x(day date,a int,b int) where day=today+i
 ) v where automatic)
 select jsonb_build_object('state',delivery_shift(plan),'tours',(plan).tours,'next',(select min(t) from bounds where t>now())) from pref
$$;
revoke execute on function public.delivery_calendar from public,anon,authenticated;
grant execute on function public.delivery_calendar to service_role;

-- Un seul signal par vendeur, sans données client ni positions.
create table public.delivery_seller_signal(user_id uuid primary key references profiles(id), changed_at timestamptz default clock_timestamp());
alter table public.delivery_seller_signal enable row level security;
revoke all on public.delivery_seller_signal from anon,authenticated,public;
grant select on public.delivery_seller_signal to authenticated;
create policy own_delivery_seller on public.delivery_seller_signal for select to authenticated using(user_id=(select auth.uid()));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.delivery_seller_signal;
 end if;
end $$;
create function public.delivery_seller_refresh() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_op='INSERT' or old.status is distinct from new.status then
 insert into delivery_seller_signal(user_id) select user_id from seller_profiles where id=new.seller_id
 on conflict(user_id) do update set changed_at=clock_timestamp();
 end if;
 return new;
end $$;
revoke execute on function public.delivery_seller_refresh from public,anon,authenticated;
create trigger delivery_seller_refresh after insert or update of status on delivery_orders for each row execute function delivery_seller_refresh();
alter table if exists public.conversations add column delivery_contact boolean not null default false;
create table delivery_urgent_log(seller_id uuid,driver_id uuid,sent_at timestamptz default now());
create index delivery_urgent_recent on delivery_urgent_log(seller_id,driver_id,sent_at);
alter table delivery_urgent_log enable row level security;
revoke all on delivery_urgent_log from anon,authenticated,public;
create function delivery_limit_urgent() returns trigger language plpgsql security definer set search_path=public as $$
declare sid uuid;
begin
 if new.urgent then
 select seller_id into sid from delivery_orders where id=new.delivery_id;
 perform pg_advisory_xact_lock(hashtextextended(new.driver_id::text,78));
 if exists(select from delivery_urgent_log where seller_id=sid and driver_id=new.driver_id and sent_at>now()-interval '30 minutes')
 then raise exception 'sollicitation récente'; end if;
 insert into delivery_urgent_log(seller_id,driver_id) values(sid,new.driver_id);
 end if;
 return new;
end $$;
revoke all on function delivery_limit_urgent from public,anon,authenticated;
create trigger delivery_rate_urgent before insert on delivery_direct for each row execute function delivery_limit_urgent();
create function delivery_reset_elapsed() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.is_available and not old.is_available then
 update delivery_hours set until_at=null where driver_id=new.id and until_at<=now();
 end if;
 return new;
end $$;
revoke execute on function delivery_reset_elapsed from public,anon,authenticated;
create trigger delivery_reset_elapsed after update of is_available on delivery_drivers for each row execute function delivery_reset_elapsed();
commit;