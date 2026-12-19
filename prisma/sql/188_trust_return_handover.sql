begin;
-- Un secret distinct des codes d’aller. Seul le destinataire peut le demander.
create table public.trust_handover(
 decision uuid primary key references public.trust_transit(decision), recipient uuid not null,
 digest bytea not null, expires_at timestamptz not null, used_at timestamptz, checked_by uuid check(checked_by<>recipient)
);
alter table public.trust_handover enable row level security;
revoke all on public.trust_handover from public,anon,authenticated,service_role;
create function public.trust_handover_issue(p_actor uuid,p_case uuid,p_decision uuid) returns text
language plpgsql security definer set search_path=pg_catalog,public as $$
declare token text:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
begin
 perform from public.trust_decisions d join public.trust_execution e on e.decision=d.id
 join public.trust_transit t on t.decision=d.id join public.delivery_orders m on m.id=t.original
 join public.seller_profiles s on s.id=m.seller_id join public.trust_active_members a on a.dispute_id=d.dispute_id
 where d.id=p_decision and d.dispute_id=p_case and e.status='in_transit' and d.state in ('approved','upheld')
  and a.user_id=p_actor and ((d.outcome='return' and s.user_id=p_actor and a.role='seller')
   or (d.outcome='replace' and m.buyer_id=p_actor and a.role='buyer')) for update of e;
 if not found then raise exception 'HANDOVER_DENIED';end if;
 insert into public.trust_handover(decision,recipient,digest,expires_at)
 values(p_decision,p_actor,sha256(convert_to(token,'UTF8')),clock_timestamp()+interval '10 minutes')
 on conflict(decision) do update set digest=excluded.digest,expires_at=excluded.expires_at
 where trust_handover.used_at is null and trust_handover.recipient=p_actor;
 if not found then raise exception 'HANDOVER_DENIED';end if;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'handover.issue',jsonb_build_object('decision',p_decision));
 return token;
end $$;
alter function public.trust_execute(uuid,uuid,text,int,text,jsonb) rename to trust_execute_checked;
revoke all on function public.trust_execute_checked(uuid,uuid,text,int,text,jsonb) from public,anon,authenticated,service_role;
create function public.trust_execute(p_actor uuid,p_decision uuid,p_action text,p_revision int,p_reason text,p_move jsonb default '{}')
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_action='receive' then
  perform from public.trust_execution where decision=p_decision for update;
  update public.trust_handover set used_at=clock_timestamp(),checked_by=p_actor
   where decision=p_decision and used_at is null and expires_at>clock_timestamp() and recipient<>p_actor
    and digest=sha256(convert_to(upper(trim(p_move->>'handover')),'UTF8'));
  if not found then raise exception 'HANDOVER_REQUIRED';end if;
 end if;
 return public.trust_execute_checked(p_actor,p_decision,p_action,p_revision,p_reason,p_move-'handover');
end $$;
revoke all on function public.trust_execute(uuid,uuid,text,int,text,jsonb),public.trust_handover_issue(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.trust_execute(uuid,uuid,text,int,text,jsonb),public.trust_handover_issue(uuid,uuid,uuid) to service_role;
commit;
