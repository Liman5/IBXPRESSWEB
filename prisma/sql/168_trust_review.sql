-- Les décisions sont séparées de l'exécution. Aucune simulation de remboursement ou de sanction.
begin;
alter table public.delivery_incidents drop constraint if exists delivery_incidents_incident_type_check;
alter table public.delivery_incidents add constraint delivery_incidents_incident_type_check check(incident_type in
 ('location_unavailable','package_damaged','package_lost','delivery_failed','address_issue','buyer_absent','seller_unavailable',
 'payment_issue','other','theft','accident','assault','breakdown','packaging','declared_value','prohibited','refused'));
create table public.trust_decisions(
 id uuid primary key default gen_random_uuid(),dispute_id uuid not null references public.delivery_disputes,
 proposer uuid not null, approver uuid check(approver<>proposer),
 outcome text not null check(outcome in ('release','refund','return','replace','warning','restriction','suspend','exclude')),
 item_id uuid references public.trust_lines,amount bigint check(amount>0),
 evidence uuid not null references public.trust_evidence,
 rule uuid not null references public.trust_versions,article int not null check(article>0),
 subject_user uuid, reason text not null check(length(trim(reason)) between 10 and 1500),
 recovery text, duration_days int check(duration_days between 1 and 365),
 state text not null default 'proposed' check(state in ('proposed','approved','rejected','appealed','upheld','overturned')),
 created_at timestamptz not null default clock_timestamp(), decided_at timestamptz,
 appeal_by timestamptz,reviewer uuid check(reviewer<>proposer and reviewer<>approver),
 review_reason text, reviewed_at timestamptz,
 check((outcome in ('release','refund'))=(amount is not null)),
 check((outcome in ('warning','restriction','suspend','exclude'))=(subject_user is not null)),
 check(outcome not in ('restriction','suspend') or (duration_days is not null and length(trim(coalesce(recovery,'')))>5))
);
create unique index trust_decision_financial on public.trust_decisions(item_id)
 where outcome in ('release','refund') and state not in ('rejected','overturned');
create index trust_decisions_case on public.trust_decisions(dispute_id,created_at desc);
create table public.trust_appeals(
 decision uuid primary key references public.trust_decisions,actor uuid not null,
 reason text not null check(length(trim(reason)) between 5 and 1500),
 created_at timestamptz not null default clock_timestamp()
);
create trigger trust_appeal_history before update or delete on public.trust_appeals for each row execute function public.trust_protect();
alter table public.trust_decisions enable row level security;
alter table public.trust_appeals enable row level security;
revoke all on public.trust_decisions,public.trust_appeals from public,anon,authenticated,service_role;
grant select on public.trust_decisions,public.trust_appeals to service_role;

create function public.trust_review(p_actor uuid,p_action text,p_case uuid,p_input jsonb)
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
  if not exists(select from public.trust_evidence where thread=part.thread and id=(p_input->>'evidence')::uuid and created_at>=part.joined_at)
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
     where e.thread=part.thread and e.created_at>=part.joined_at and a.actor=p_actor and a.action='evidence.view'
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
revoke all on function public.trust_review(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.trust_review(uuid,text,uuid,jsonb) to service_role;
commit;
