begin;
-- Le contrôle indépendant ne justifie jamais un crédit sans source.
revoke all on function public.wallet_adjustment_apply(uuid,uuid,text) from public,anon,authenticated,service_role;
alter table public.driver_documents drop constraint driver_documents_doc_type_check;
alter table public.driver_documents add constraint driver_documents_doc_type_check check(doc_type in
 ('id_card','selfie','driver_license','vehicle_registration','insurance','vehicle_photo','criminal_record',
 'address_proof','owner_consent','commercial','authorization','other'));
alter table public.delivery_orders add column parcel_volume_litres numeric(12,3) check(parcel_volume_litres>0);
create function public.trust_restricted(p_user uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select from public.trust_decisions d join public.trust_execution e on e.decision=d.id
 where d.subject_user=p_user and e.status='active' and d.outcome in ('suspend','restriction','exclude')
 and (e.due_at is null or e.due_at>statement_timestamp()))
$$;
create function public.trust_eligible(p_driver uuid,m public.delivery_orders)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.delivery_drivers; v jsonb; n int; kg numeric; litres numeric; amount numeric;
 vehicle public.driver_vehicles; category text; code text; lvl text; kyc boolean:=false;
begin
 select * into strict d from public.delivery_drivers where id=p_driver for update;
 if public.trust_restricted(d.user_id) then return 'MEASURE_ACTIVE';end if;
 select values_json into v from public.trust_config;
 if v is null then return 'OK';end if;
 if d.status<>'approved' or d.level not between 1 and 4 then return 'KYC_STATUS';end if;
 lvl:=d.level::text;
 select count(*),coalesce(sum(parcel_weight_kg),0),coalesce(sum(parcel_volume_litres),0),coalesce(sum(greatest(parcel_value,product_amount)),0)
 into n,kg,litres,amount from public.delivery_orders a where driver_id=d.id and a.id<>m.id and status in
 ('driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup','pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification');
 if n>=coalesce((v->>('capacity'||lvl))::int,0) or greatest(m.parcel_value,m.product_amount)>coalesce((v->>('parcel'||lvl))::int,0)
 or amount+greatest(m.parcel_value,m.product_amount)>coalesce((v->>('total'||lvl))::int,0) then return 'LEVEL_LIMIT';end if;
 if m.parcel_weight_kg is null or m.parcel_volume_litres is null then return 'MEASUREMENTS_REQUIRED';end if;
 kg:=kg+m.parcel_weight_kg;litres:=litres+m.parcel_volume_litres;
 if kg>coalesce((v->>('weight'||lvl))::int,0) or litres>coalesce((v->>('volume'||lvl))::int,0) then return 'PARCEL_CAPACITY';end if;
 perform from public.driver_documents where driver_id=d.id for share;
 for vehicle in select * from public.driver_vehicles where driver_id=d.id and is_active for share loop
  category:=case when vehicle.vehicle_type in ('pieton','velo') then 'cycle' when vehicle.vehicle_type in ('camionnette','camion') then 'carrier' else 'driver' end;
  if category<>'cycle' and nullif(trim(vehicle.plate_number),'') is null then continue;end if;
  if not exists(select from public.driver_documents where driver_id=d.id and doc_type='id_card' and status='approved'
    and (expires_at is null or expires_at>clock_timestamp())) then continue;end if;
  if exists(select from jsonb_each_text(v) e where starts_with(e.key,category||'_') and e.value='1'
   and not exists(select from public.driver_documents x where x.driver_id=d.id and x.doc_type=substr(e.key,length(category)+2)
    and x.status='approved' and (x.expires_at>clock_timestamp() or (x.expires_at is null and x.doc_type not in ('insurance','driver_license','authorization'))))) then continue;end if;
  kyc:=true;
  if vehicle.capacity_weight_kg>=kg and vehicle.capacity_volume_m3*1000>=litres then return 'OK';end if;
 end loop;
 return case when kyc then 'VEHICLE_CAPACITY' else 'KYC_DOCUMENTS' end;
end $$;
create function public.trust_assignment() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders; reason text; shop_user uuid;
begin
 if tg_table_name='delivery_orders' then
  if tg_op='UPDATE' and new.driver_id is not distinct from old.driver_id and
   not (new.status='driver_accepted' and old.status in ('created','waiting_for_driver','driver_assigned')) then return new;end if;
  m:=new;
 elsif tg_table_name='delivery_direct' then
  if new.state<>'pending' then return new;end if;
  select * into strict m from public.delivery_orders where id=new.delivery_id;
 else
  if new.status<>'offered' then return new;end if;
  select * into strict m from public.delivery_orders where id=new.delivery_id;
 end if;
 select user_id into shop_user from public.seller_profiles where id=m.seller_id;
 if public.trust_restricted(shop_user) or public.trust_restricted(m.buyer_id) then raise exception 'MEASURE_ACTIVE';end if;
 if new.driver_id is not null and m.mode='ibxpress_driver' then
  reason:=public.trust_eligible(new.driver_id,m);
  if reason<>'OK' then raise exception '%',reason;end if;
 end if;
 return new;
end $$;
create trigger trust_verify_assignment before insert or update of driver_id,status on public.delivery_orders for each row execute function public.trust_assignment();
create trigger trust_verify_direct before insert or update of driver_id,state on public.delivery_direct for each row execute function public.trust_assignment();
create trigger trust_verify_offer before insert or update of driver_id,status on public.delivery_offers for each row execute function public.trust_assignment();
revoke all on function public.trust_restricted(uuid),public.trust_eligible(uuid,public.delivery_orders),public.trust_assignment() from public,anon,authenticated,service_role;
commit;
