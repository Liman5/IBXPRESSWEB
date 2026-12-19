begin;
-- Le routage du dossier ne modifie aucun droit financier.
alter table public.delivery_disputes add column trust_assignee uuid, add column trust_priority int not null default 0 check(trust_priority between 0 and 2),
 add column trust_routing int not null default 0;
create function public.trust_triage() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb; urgency int;
begin
 select values_json into cfg from public.trust_config;
 if tg_table_name='delivery_disputes' then
  new.trust_priority:=coalesce((cfg->>('case_'||new.category))::int,0);
 else
  urgency:=coalesce((cfg->>('incident_'||new.incident_type))::int,0);
  if urgency=2 then new.severity:='high';
  elsif urgency=1 and new.severity='low' then new.severity:='medium';end if;
 end if;
 return new;
end $$;
revoke all on function public.trust_triage() from public,anon,authenticated;
create trigger trust_rank_claim before insert on public.delivery_disputes for each row execute function public.trust_triage();
create trigger trust_rank_incident before insert on public.delivery_incidents for each row execute function public.trust_triage();

create function public.trust_assign(p_actor uuid,p_case uuid,p_agent uuid,p_priority int,p_revision int,p_reason text)
 returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare rec public.delivery_disputes;m public.delivery_orders;owner_id uuid;tid uuid;
begin
 select * into strict rec from public.delivery_disputes where id=p_case for update;
 select * into strict m from public.delivery_orders where id=rec.delivery_id;
 select user_id into strict owner_id from public.seller_profiles where id=m.seller_id;
 if rec.status in ('closed','rejected','resolved') or rec.trust_routing is distinct from p_revision or
 coalesce(length(trim(p_reason)),0) not between 10 and 500 or p_actor in (owner_id,m.buyer_id) or p_agent in (owner_id,m.buyer_id)
 or exists(select from public.delivery_drivers where id=m.driver_id and user_id in(p_actor,p_agent))
 or not exists(select from public.admins where user_id=p_actor and is_active and (level='owner' or 'trust.supervise'=any(permissions)))
 or not public.trust_mediator(p_agent) then raise exception 'ASSIGNMENT_DENIED';end if;
 select id into tid from public.conversations where dispute_id=rec.id;
 if tid is null then
  insert into public.conversations(dispute_id) values(rec.id) returning id into tid;
  insert into public.trust_members(thread,user_id,role,added_by) values(tid,m.buyer_id,'buyer',p_actor),(tid,owner_id,'seller',p_actor);
 end if;
 insert into public.trust_members(thread,user_id,role,added_by) values(tid,p_agent,'mediator',p_actor)
 on conflict(thread,user_id) do nothing;
 update public.delivery_disputes set trust_assignee=p_agent,trust_priority=p_priority,trust_routing=trust_routing+1 where id=rec.id;
 insert into public.trust_audit(actor,action,before_state,after_state) values(p_actor,'case.assign',
  jsonb_build_object('agent',rec.trust_assignee,'priority',rec.trust_priority),
  jsonb_build_object('agent',p_agent,'case',rec.id,'priority',p_priority,'reason',p_reason));
 insert into public.trust_notices(event,recipient,audience,title,link) values('assign:'||rec.id||':'||rec.trust_routing,p_agent,'admin','Dossier attribué','/trust/mediation?id='||rec.id);
end $$;
revoke all on function public.trust_assign(uuid,uuid,uuid,int,int,text) from public,anon,authenticated;
grant execute on function public.trust_assign(uuid,uuid,uuid,int,int,text) to service_role;
commit;
