begin;
-- Une autorisation n’ouvre ni les anciens messages ni les autres pièces.
create table public.trust_redisclosures(
 proof uuid references public.trust_evidence, author uuid not null, recipient uuid not null,
 dispute uuid not null references public.delivery_disputes, routing int not null, joined_at timestamptz not null,
 shared_at timestamptz not null default clock_timestamp(), primary key(proof,recipient,routing)
);
alter table public.trust_redisclosures enable row level security;
revoke all on public.trust_redisclosures from public,anon,authenticated,service_role;
create trigger trust_share_lock before update or delete on public.trust_redisclosures for each row execute function public.trust_protect();
create function public.trust_renew_evidence(p_actor uuid,p_case uuid,p_id uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.delivery_disputes; r public.trust_redisclosures;
begin
 select * into strict d from public.delivery_disputes where id=p_case and status not in ('closed','rejected','resolved') for update;
 insert into public.trust_redisclosures(proof,author,recipient,dispute,routing,joined_at)
 select e.id,e.author,a.user_id,d.id,d.trust_routing,a.joined_at from public.trust_evidence e
 join public.trust_active_members a on a.thread=e.thread and a.user_id=d.trust_assignee and a.role='mediator'
 join public.trust_active_members b on b.thread=e.thread and b.user_id=p_actor and b.role<>'mediator'
 where a.dispute_id=p_case and e.id=p_id and e.author=p_actor and e.created_at>=b.joined_at and e.created_at<a.joined_at
 on conflict do nothing returning * into r;
 if not found then raise exception 'SHARE_DENIED';end if;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'evidence.renew',to_jsonb(r));
 insert into public.trust_notices(event,recipient,audience,title,link)
 values('renew:'||p_id||':'||d.trust_routing,r.recipient,'admin','Une pièce vous a été présentée','/admin/trust/review?id='||d.id);
end $$;
create function public.trust_shared_proofs(p_actor uuid,p_case uuid) returns table(id uuid,created_at timestamptz)
 language sql stable security definer set search_path=pg_catalog,public as $$
 select g.proof,g.shared_at from public.trust_redisclosures g join public.delivery_disputes d on d.id=g.dispute and d.trust_routing=g.routing
 join public.trust_active_members a on a.dispute_id=d.id and a.role='mediator' and a.user_id=g.recipient and a.joined_at=g.joined_at
 where g.recipient=p_actor and g.dispute=p_case and d.trust_assignee=p_actor and d.status not in ('closed','rejected','resolved')
$$;
revoke all on function public.trust_renew_evidence(uuid,uuid,uuid),public.trust_shared_proofs(uuid,uuid) from public,anon,authenticated;
grant execute on function public.trust_renew_evidence(uuid,uuid,uuid),public.trust_shared_proofs(uuid,uuid) to service_role;

create or replace function public.trust_mediate(p_actor uuid,p_case uuid,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.delivery_disputes; m public.delivery_orders; tid uuid; side text; invited uuid; seller uuid;
 msg text:=trim(p_input->>'body'); evidence public.trust_evidence; event uuid; recipients jsonb; now_at timestamptz;
begin
 select * into strict d from public.delivery_disputes where id=p_case for update;
 select * into strict m from public.delivery_orders where id=d.delivery_id;
 select user_id into strict seller from public.seller_profiles where id=m.seller_id;
 select id into tid from public.conversations where dispute_id=d.id;
 if d.status in ('resolved','rejected','closed') and p_action not in ('view','note') then raise exception 'closed';end if;
 if p_action='start' then
  if not public.trust_mediator(p_actor) or p_actor in (seller,m.buyer_id) or
   exists(select from public.delivery_drivers where id=m.driver_id and user_id=p_actor) then raise exception 'forbidden';end if;
  if tid is null then
   insert into public.conversations(dispute_id) values(d.id) returning id into tid;
   insert into public.trust_members(thread,user_id,role,added_by) values(tid,m.buyer_id,'buyer',p_actor),(tid,seller,'seller',p_actor);
  end if;
  insert into public.trust_members(thread,user_id,role,added_by) values(tid,p_actor,'mediator',p_actor) on conflict do nothing;
  if not found then return jsonb_build_object('thread',tid);end if;
  msg:='Un médiateur a rejoint le dossier.';
 elsif tid is null then raise exception 'missing';
 end if;
 select role into strict side from public.trust_active_members where thread=tid and user_id=p_actor;
 if p_action in ('driver','revoke','note','request') and side<>'mediator' then raise exception 'forbidden';end if;
 if p_action='revoke' then
  if length(trim(coalesce(p_input->>'reason',''))) not between 5 and 500 then raise exception 'REASON_REQUIRED';end if;
  update public.trust_members set revoked_at=clock_timestamp() where thread=tid and role='driver' and revoked_at is null;
  if not found then raise exception 'NO_DRIVER';end if;
  insert into public.trust_audit(actor,action,after_state) values(p_actor,'member.revoke',jsonb_build_object('case',p_case,'reason',p_input->>'reason'));
  msg:='L’accès du livreur au dossier a été retiré.';
 elsif p_action='driver' then
  select user_id into strict invited from public.delivery_drivers where id=m.driver_id;
  insert into public.trust_members(thread,user_id,role,added_by) values(tid,invited,'driver',p_actor)
    on conflict(thread,user_id) do update set revoked_at=null,joined_at=clock_timestamp(),added_by=p_actor
    where trust_members.role='driver' and trust_members.revoked_at is not null;
  if not found then return jsonb_build_object('thread',tid);end if;
  msg:='Le livreur de cette expédition a rejoint le dossier.';
 elsif p_action='note' then
  insert into public.trust_internal_notes(thread,author,body,reason) values(tid,p_actor,msg,p_input->>'reason');
  return jsonb_build_object('thread',tid);
 elsif p_action='evidence' then
  if (select count(*) from public.trust_evidence where thread=tid)>=least(20,coalesce((select (values_json->>'limitFiles')::int from public.trust_config),20)) or
    p_input->>'key' not like 'disputes/'||d.id::text||'/%' then raise exception 'invalid evidence';end if;
  insert into public.trust_evidence(thread,author,object_key,mime,bytes,sha256)
   values(tid,p_actor,p_input->>'key',p_input->>'mime',(p_input->>'bytes')::int,p_input->>'hash') returning * into evidence;
  msg:='Une pièce justificative a été ajoutée.';
 elsif p_action='view' then
  select e.* into strict evidence from public.trust_evidence e join public.trust_active_members a on e.thread=a.thread
    where e.thread=tid and a.user_id=p_actor and (e.created_at>=a.joined_at or e.id in (select id from public.trust_shared_proofs(p_actor,p_case))) and e.id=(p_input->>'id')::uuid;
  insert into public.trust_audit(actor,action,after_state) values(p_actor,'evidence.view',jsonb_build_object('id',evidence.id,'case',d.id));
  return jsonb_build_object('key',evidence.object_key);
 elsif p_action not in ('start','message','request') then raise exception 'invalid action';
 end if;
 if msg is null or length(msg) not between 1 and 4000 then raise exception 'body';end if;
 now_at:=clock_timestamp();
 insert into public.messages(conversation_id,sender_id,sender_role,type,body,metadata,created_at)
 values(tid,p_actor,case when side in('buyer','seller') then side else 'system' end,
 case when p_action in ('start','driver','request','evidence','revoke') then 'system' else 'text' end,msg,
 jsonb_build_object('role',side,'action',p_action,'evidence',evidence.id),now_at) returning id into event;
 select jsonb_agg(jsonb_build_object('userId',user_id,'audience',case when role='mediator' then 'admin' else role end))
 into recipients from public.trust_active_members where thread=tid and user_id<>p_actor;
 return jsonb_build_object('thread',tid,'event',event,'recipients',recipients);
end $$;
create or replace function public.trust_review(p_actor uuid,p_action text,p_case uuid,p_input jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.trust_decisions; prior jsonb; part public.trust_active_members; staff public.admins;
 target uuid; txt text:=trim(p_input->>'reason'); mission public.delivery_orders; deadline timestamptz;
begin
 perform from public.delivery_disputes where id=p_case for update;
 select m.* into strict mission from public.delivery_orders m join public.delivery_disputes b on b.delivery_id=m.id where b.id=p_case;
 select * into part from public.trust_active_members where user_id=p_actor and dispute_id=p_case;
 select * into staff from public.admins where user_id=p_actor and is_active for share;
 if txt is null or length(txt) not between 5 and 1500 then raise exception 'REASON_REQUIRED';end if;
 if p_action is null then raise exception 'INVALID_ACTION';end if;
 if p_action<>'appeal' and (staff.user_id is null or part.role is distinct from 'mediator'
  or mission.buyer_id=p_actor or exists(select from public.seller_profiles where id=mission.seller_id and user_id=p_actor)
  or exists(select from public.delivery_drivers where id=mission.driver_id and user_id=p_actor))
 then raise exception 'STAFF_CONFLICT';end if;

 if p_action='propose' then
  if exists(select from public.delivery_disputes where id=p_case and status in ('resolved','rejected','closed'))
   then raise exception 'CLOSED_CASE';end if;
  if part.role is distinct from 'mediator' then raise exception 'NO_MEDIATOR';end if;
  target:=(p_input->>'subject')::uuid;
  if target is not null and not exists(select from public.trust_active_members where thread=part.thread and role<>'mediator' and user_id=target)
   then raise exception 'INVALID_PARTY';end if;
  if not exists(select from public.trust_evidence where thread=part.thread and id=(p_input->>'evidence')::uuid and (created_at>=part.joined_at or id in (select id from public.trust_shared_proofs(p_actor,p_case))))
   then raise exception 'INVALID_EVIDENCE';end if;
  if not exists(select from public.trust_bindings b join public.trust_versions v on v.id=b.version_id
    where v.id=(p_input->>'rule')::uuid and
    ((b.object_type='order' and b.object_id=mission.order_id) or (b.object_type='delivery' and b.object_id=mission.id)
     or (b.object_type='dispute' and b.object_id=p_case and p_input->>'outcome' in ('return','replace')))
    and (p_input->>'article')::int between 1 and regexp_count(v.body,'^## ',1,'n'))
   then raise exception 'INVALID_CITATION';end if;
  if p_input->>'outcome' in ('release','refund') and not exists(select from public.trust_lines l where
   l.dispute=p_case and l.item_id=(p_input->>'item')::uuid and l.hold_tx is not null and l.release_tx is null
   and (p_input->>'amount')::bigint between 1 and case when p_input->>'outcome'='refund' then l.gross else l.net end)
   then raise exception 'INVALID_AMOUNT';end if;
  if p_input->>'outcome' in ('return','replace') and not exists(select from public.trust_lines where dispute=p_case and item_id=(p_input->>'item')::uuid)
   then raise exception 'INVALID_ITEM';end if;
  insert into public.trust_decisions(dispute_id,proposer,outcome,item_id,amount,evidence,rule,article,subject_user,reason,recovery,duration_days)
   values(p_case,p_actor,p_input->>'outcome',(p_input->>'item')::uuid,(p_input->>'amount')::bigint,(p_input->>'evidence')::uuid,
    (p_input->>'rule')::uuid,(p_input->>'article')::int,target,txt,p_input->>'recovery',(p_input->>'days')::int) returning * into d;
 else
  select * into strict d from public.trust_decisions where id=(p_input->>'id')::uuid and dispute_id=p_case for update;
  prior:=to_jsonb(d);
  if p_action<>'appeal' and not exists(select from public.trust_audit a join public.trust_evidence e on e.id=d.evidence
     where e.thread=part.thread and (e.created_at>=part.joined_at or e.id in (select id from public.trust_shared_proofs(p_actor,p_case))) and a.actor=p_actor and a.action='evidence.view'
      and a.after_state->>'id'=d.evidence::text and a.after_state->>'case'=p_case::text)
    then raise exception 'EVIDENCE_REVIEW_REQUIRED';end if;
  if p_action='appeal' and d.state='approved' and d.created_at>=part.joined_at and d.appeal_by>clock_timestamp() and part.role in ('buyer','seller','driver')
    and (d.subject_user=p_actor or (d.subject_user is null and part.role in ('buyer','seller'))) then
    insert into public.trust_appeals(decision,actor,reason) values(d.id,p_actor,txt);
    update public.trust_decisions set state='appealed' where id=d.id returning * into d;
  elsif p_action in ('approve','reject') and d.state='proposed' and p_actor<>d.proposer
   and (staff.level='owner' or (case when d.amount is null then 'trust.supervise' else 'trust.finance' end)=any(staff.permissions)) then
    deadline:=(p_input->>'deadline')::timestamptz;
    if p_action='approve' and (deadline is null or deadline<=clock_timestamp()) then raise exception 'APPEAL_DEADLINE';end if;
    update public.trust_decisions set state=case when p_action='approve' then 'approved' else 'rejected' end,
     approver=p_actor,decided_at=clock_timestamp(),appeal_by=deadline where id=d.id returning * into d;
  elsif p_action in ('uphold','overturn') and d.state='appealed' and p_actor not in(d.proposer,d.approver)
   and (staff.level='owner' or 'trust.supervise'=any(staff.permissions)) then
    update public.trust_decisions set reviewer=p_actor,review_reason=txt,reviewed_at=clock_timestamp(),
     state=case when p_action='uphold' then 'upheld' else 'overturned' end where id=d.id returning * into d;
  else raise exception 'REVIEW_DENIED';end if;
 end if;
 insert into public.trust_audit(actor,action,before_state,after_state) values(p_actor,'decision.'||p_action,
  prior-'reason'-'recovery',jsonb_build_object('decision',d.id,'case',p_case,'amount',d.amount,'outcome',d.outcome,'state',d.state,'reason',txt));
 return d.id;
end $$;
commit;
