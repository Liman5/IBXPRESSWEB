begin;
-- Les tables de la migration 14 précèdent les politiques de livraison.
alter table public.driver_documents enable row level security;
alter table public.driver_vehicles enable row level security;
alter table public.driver_scores enable row level security;
alter table public.driver_levels enable row level security;
alter table public.delivery_drivers enable row level security;
revoke all on public.driver_documents,public.driver_vehicles,public.driver_scores,public.driver_levels,public.delivery_drivers from public,anon,authenticated;
grant select on public.driver_levels to authenticated;
create policy driver_level_active on public.driver_levels for select to authenticated using(is_active);
-- Les politiques historiques peuvent identifier le profil de leur propriétaire.
grant select(id,user_id,status) on public.delivery_drivers to authenticated;
create policy trust_own_driver on public.delivery_drivers for select to authenticated using(user_id=auth.uid());
grant select,insert,update,delete on public.driver_documents,public.driver_vehicles,public.driver_scores,public.delivery_drivers,public.driver_levels to service_role;
do $$
declare t regclass;
begin
 for t in select oid::regclass from pg_class where relnamespace='public'::regnamespace and relkind in('r','p') and
  relname ~ '^(trust_|delivery_|driver_|ledger_|wallet|payment_|admin|order|seller_|messages$|conversations$|notifications$|profiles$)'
 loop
  execute format('revoke truncate,references,trigger on %s from public,anon,authenticated',t);
 end loop;
end $$;
create function public.trust_evidence_limit() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform from public.conversations where id=new.thread for update;
 if (select count(*) from public.trust_evidence where thread=new.thread)>=least(20,
  coalesce((select (values_json->>'limitFiles')::int from public.trust_config),20)) then raise exception 'LIMIT_FILES';end if;
 return new;
end $$;
create trigger trust_proof_limit before insert on public.trust_evidence for each row execute function public.trust_evidence_limit();
revoke all on function public.trust_evidence_limit() from public,anon,authenticated;
commit;
