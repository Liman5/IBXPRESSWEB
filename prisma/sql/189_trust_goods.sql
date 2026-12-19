begin;
alter table public.delivery_orders add column trust_goods text check(trust_goods in ('standard','fragile','perishable','regulated'));
-- Conserver la signature et les vérifications logistiques existantes.
alter function public.trust_eligible(uuid,public.delivery_orders) rename to trust_base_eligible;
create function public.trust_eligible(p_driver uuid,m public.delivery_orders) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare reason text; cfg jsonb; lvl int; minimum int;
begin
 reason:=public.trust_base_eligible(p_driver,m);
 if reason is distinct from 'OK' then return reason;end if;
 select values_json into cfg from public.trust_config;
 if m.trust_goods is null and (cfg->>'declareGoods')::int=1 then return 'GOODS_REQUIRED';end if;
 if m.trust_goods is null or m.trust_goods='standard' then return 'OK';end if;
 minimum:=coalesce((cfg->>('goods_'||m.trust_goods))::int,0);
 select level into strict lvl from public.delivery_drivers where id=p_driver for share;
 if minimum not between 1 and 4 or lvl is null or lvl<minimum then return 'GOODS_LEVEL';end if;
 if m.trust_goods='regulated' and not exists(select from public.driver_documents where driver_id=p_driver and doc_type='authorization'
   and status='approved' and expires_at>clock_timestamp()) then return 'GOODS_AUTHORIZATION';end if;
 return 'OK';
end $$;
revoke all on function public.trust_eligible(uuid,public.delivery_orders) from public,anon,authenticated,service_role;
create function public.trust_pack_goods(p_actor uuid,p_mission uuid,p_items jsonb,p_goods text)
 returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_goods is null or p_goods not in ('standard','fragile','perishable','regulated') then raise exception 'GOODS_REQUIRED';end if;
 perform public.trust_pack(p_actor,p_mission,p_items);
 update public.delivery_orders set trust_goods=p_goods where id=p_mission and driver_id is null;
 if not found then raise exception 'PACK_DENIED';end if;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'goods.declared',jsonb_build_object('mission',p_mission,'category',p_goods));
end $$;
revoke all on function public.trust_pack_goods(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.trust_pack_goods(uuid,uuid,jsonb,text) to service_role;
create function public.trust_goods_lock() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.trust_goods is distinct from new.trust_goods and (old.driver_id is not null or new.driver_id is not null
  or old.status not in ('created','waiting_for_driver') or exists(select from public.trust_freight where mission=old.id))
 then raise exception 'PACK_DENIED';end if;
 return new;
end $$;
create trigger trust_goods_lock before update of trust_goods on public.delivery_orders for each row execute function public.trust_goods_lock();
revoke all on function public.trust_goods_lock() from public,anon,authenticated;
commit;
