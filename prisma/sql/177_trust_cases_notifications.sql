begin;
-- Une entrée par destinataire et par événement. La cloche et son accusé sont écrits dans la même transaction.
create table public.trust_notices(
 event text not null, recipient uuid not null, audience text not null, title text not null, link text not null,
 scheduled timestamptz not null default clock_timestamp(), sent timestamptz, primary key(event,recipient)
);
alter table public.trust_notices enable row level security;
revoke all on public.trust_notices from public,anon,authenticated,service_role;
create index trust_notices_waiting on public.trust_notices(scheduled) where sent is null;
alter table public.delivery_disputes add column response_due timestamptz,add column trust_stage text;
create function public.trust_update_case(p_actor uuid,p_case uuid,p_stage text,p_reason text,p_before text) returns void
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.delivery_disputes; a public.admins; next_status text;
begin
 select * into strict d from public.delivery_disputes where id=p_case for update;
 select * into strict a from public.admins where user_id=p_actor and is_active for share;
 if not exists(select from public.trust_active_members where dispute_id=p_case and user_id=p_actor and role='mediator')
 or coalesce(length(trim(p_reason)),0) not between 10 and 500 or p_before is distinct from coalesce(d.trust_stage,d.status)
 then raise exception 'CASE_REVIEW';end if;
 if p_stage in ('reject','resolve','close','reopen') and not (a.level='owner' or 'trust.supervise'=any(a.permissions)) then raise exception 'SUPERVISOR';end if;
 if p_stage='reopen' and d.status in ('resolved','closed','rejected') then next_status:='investigating';
 elsif p_stage='close' and d.status in ('resolved','rejected') then next_status:='closed';
 elsif d.status in ('open','investigating','awaiting_info') and p_stage in ('review','escalate','risk','mediation','answer','evidence','reject','resolve') then
  next_status:=case p_stage when 'answer' then 'awaiting_info' when 'evidence' then 'awaiting_info' when 'reject' then 'rejected' when 'resolve' then 'resolved' else 'investigating' end;
 else raise exception 'CASE_TRANSITION';end if;
 if next_status in ('closed','resolved','rejected') and (
  exists(select from public.trust_lines where dispute=d.id and hold_tx is not null and resolution_tx is null)
  or exists(select from public.trust_decisions b left join public.trust_execution x on x.decision=b.id where b.dispute_id=d.id and
    (b.state in ('proposed','appealed') or (b.state in ('approved','upheld') and (b.appeal_by>clock_timestamp() or x.status not in ('confirmed','active','restored'))))))
 then raise exception 'UNFINISHED_CASE';end if;
 update public.delivery_disputes set status=next_status,trust_stage=p_stage,
  response_due=case when next_status='awaiting_info' then clock_timestamp()+make_interval(hours=>coalesce((select (values_json->>'response')::int from public.trust_config),48)) end,
  resolution=case when next_status in ('resolved','rejected') then p_reason when next_status='closed' then resolution end,
  resolved_by=case when next_status in ('resolved','rejected') then p_actor when next_status='closed' then resolved_by end,
  resolved_at=case when next_status in ('resolved','rejected') then clock_timestamp() when next_status='closed' then resolved_at end where id=d.id;
 if p_stage='risk' then
  insert into public.trust_notices(event,recipient,audience,title,link)
   select 'risk:'||d.id||':'||gen_random_uuid(),user_id,'admin','Signalement confidentiel à examiner','/admin/trust/review?id='||d.id
   from public.admins where is_active and (level='owner' or 'trust.supervise'=any(permissions)) and public.trust_mediator(user_id);
 end if;
 insert into public.trust_audit(actor,action,before_state,after_state) values(p_actor,'case.'||p_stage,jsonb_build_object('stage',p_before),jsonb_build_object('case',d.id,'reason',p_reason));
end $$;
create function public.trust_notice() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cid uuid; tid uuid; u uuid; code text; label text; target uuid; seller uuid; m public.delivery_orders;
begin
 if tg_table_name='trust_claim_receipts' then
  select * into strict m from public.delivery_orders where id=new.mission;
  select user_id into strict seller from public.seller_profiles where id=m.seller_id;
  cid:=new.dispute;
  insert into public.conversations(dispute_id) values(cid) returning id into tid;
  insert into public.trust_members(thread,user_id,role,added_by) values(tid,m.buyer_id,'buyer',new.actor),(tid,seller,'seller',new.actor);
  code:='case:'||cid;label:='Réclamation enregistrée';
  insert into public.trust_notices(event,recipient,audience,title,link)
   select code,user_id,'admin','Nouveau dossier à examiner','/trust/mediation?id='||cid from public.admins where is_active and public.trust_mediator(user_id)
    and user_id not in (seller,m.buyer_id) on conflict do nothing;
 elsif tg_table_name='trust_decisions' then
  if new.state='proposed' then return new;end if;
  cid:=new.dispute_id;target:=new.subject_user;code:='decision:'||new.id||':'||new.state;label:='Décision de médiation actualisée';
 elsif tg_table_name='trust_execution' then
  select dispute_id,subject_user into strict cid,target from public.trust_decisions where id=new.decision;
  code:='execution:'||new.decision||':'||new.revision;label:='Suivi de votre décision actualisé';
 elsif tg_table_name='delivery_disputes' then
  cid:=new.id;code:='progress:'||cid||':'||gen_random_uuid();label:='État de votre dossier actualisé';
 elsif tg_table_name='trust_lines' then
  select user_id into strict u from public.seller_profiles where id=new.seller_id;
  insert into public.trust_notices(event,recipient,audience,title,link) values('release:'||new.release_tx,u,'seller','Fonds de vente disponibles','/trust/protection') on conflict do nothing;
  return new;
 else
  if new.receipt is not null then
   insert into public.trust_notices(event,recipient,audience,title,link)
    select 'cash:'||r.receipt,shipment.buyer_id,'buyer','Paiement en espèces enregistré','/trust/protection?order='||r.order_id
    from public.trust_cash_receipts r join public.delivery_orders shipment on shipment.id=r.delivery_id where r.receipt=new.receipt on conflict do nothing;
  end if;
  select user_id into strict u from public.delivery_drivers where id=new.driver_id;
  insert into public.trust_notices(event,recipient,audience,title,link) values('commission:'||new.id,u,'driver','Relevé de commissions actualisé','/trust/protection') on conflict do nothing;
  return new;
 end if;
 insert into public.trust_notices(event,recipient,audience,title,link)
 select code,user_id,case when role='mediator' then 'admin' else role end,label,'/trust/mediation?id='||cid
 from public.trust_active_members where dispute_id=cid and (role='mediator' or user_id=target or (target is null and role in ('buyer','seller'))) on conflict do nothing;
 return new;
end $$;
create trigger trust_notify_case after insert on public.trust_claim_receipts for each row execute function public.trust_notice();
create trigger trust_notify_decision after update of state on public.trust_decisions for each row execute function public.trust_notice();
create trigger trust_notify_execution after update of status on public.trust_execution for each row execute function public.trust_notice();
create trigger trust_notify_progress after update of trust_stage on public.delivery_disputes for each row execute function public.trust_notice();
create trigger trust_notify_sale after update of release_tx on public.trust_lines for each row when(new.release_tx is not null and old.release_tx is null) execute function public.trust_notice();
create trigger trust_notify_cash after insert on public.trust_commission_entries for each row execute function public.trust_notice();

create function public.trust_tick() returns int language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.trust_notices; total int:=0; cfg jsonb;
begin
 select values_json into cfg from public.trust_config;
 insert into public.trust_notices(event,recipient,audience,title,link)
 select distinct 'legal:'||v.id,a.user_id,'buyer','Nouvelle version d’un règlement','/trust?id='||v.id
 from public.trust_current v join public.trust_versions old on old.slug=v.slug and old.version<v.version
 join public.trust_acceptances a on a.version_id=old.id
 where not exists(select from public.trust_acceptances cur where cur.version_id=v.id and cur.user_id=a.user_id) on conflict do nothing;
 insert into public.trust_notices(event,recipient,audience,title,link)
 select 'renew:'||x.id||':'||extract(epoch from x.expires_at),d.user_id,'driver','Justificatif à renouveler','/trust'
 from public.driver_documents x join public.delivery_drivers d on d.id=x.driver_id
 where x.status='approved' and x.expires_at<now()+make_interval(days=>coalesce((cfg->>'renewal')::int,30)) on conflict do nothing;
 insert into public.trust_notices(event,recipient,audience,title,link)
 select 'reminder:'||d.id||':'||extract(epoch from d.response_due),m.user_id,m.role,'Réponse attendue dans votre dossier','/trust/mediation?id='||d.id
 from public.delivery_disputes d join public.trust_active_members m on m.dispute_id=d.id and m.role in ('buyer','seller')
 where d.status='awaiting_info' and d.response_due<=now()+make_interval(hours=>coalesce((cfg->>'reminder')::int,12)) on conflict do nothing;
 for r in select * from public.trust_notices where sent is null and scheduled<=clock_timestamp() order by scheduled,event,recipient limit 100 for update skip locked loop
  if (r.audience<>'admin' or public.trust_mediator(r.recipient)) and exists(select from public.profiles where id=r.recipient) then
   insert into public.notifications(user_id,audience,notification_type,channel,status,title,body,payload,deep_link,category,priority,level,event_key,sent_at)
   values(r.recipient,r.audience,'trust.update','in_app','sent',r.title,'Ouvrez votre espace sécurisé pour consulter les détails.',
    jsonb_build_object('deepLink',r.link),r.link,'support','high','transactional','trust.update',clock_timestamp());
   total:=total+1;
  end if;
  update public.trust_notices set sent=clock_timestamp() where event=r.event and recipient=r.recipient;
 end loop;
 return total;
end $$;
revoke all on function public.trust_tick(),public.trust_notice(),public.trust_update_case(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.trust_tick(),public.trust_update_case(uuid,uuid,text,text,text) to service_role;
commit;
