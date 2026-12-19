begin;
-- Inventaire des pièces. Aucun contenu, URL signée, contact ou chemin privé dans l’export.
create table public.trust_preservation(
 id uuid primary key default gen_random_uuid(),dispute uuid not null references public.delivery_disputes,
 complaint text not null check(complaint ~ '^[A-Za-z0-9._/-]{4,80}$'),author uuid not null, reviewer uuid check(reviewer<>author),
 state text not null check(state in ('requested','approved','refused','exported','released')),
 reason text not null, created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 manifest jsonb not null, unique(dispute,complaint)
);
alter table public.trust_preservation enable row level security;
revoke all on public.trust_preservation from public,anon,authenticated,service_role;
grant select on public.trust_preservation to service_role;
create function public.trust_preserve(p_actor uuid,p_case uuid,p_step text,p_ref text,p_reason text,p_proofs uuid[])
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare member public.trust_active_members; rec public.trust_preservation; a public.admins; inventory jsonb; prior text;
begin
 perform from public.delivery_disputes where id=p_case for update;
 select * into strict a from public.admins where user_id=p_actor and is_active and (level='owner' or 'trust.preserve'=any(permissions)) for share;
 select * into strict member from public.trust_active_members where dispute_id=p_case and role='mediator' and user_id=p_actor;
 if coalesce(length(trim(p_reason)),0) not between 10 and 500 then raise exception 'REASON_REQUIRED';end if;
 if p_step='request' then
  select jsonb_agg(jsonb_build_object('piece',e.id,'sha256',e.sha256,'type',e.mime,'octets',e.bytes,'date',e.created_at) order by e.id)
  into inventory from public.trust_evidence e where thread=member.thread and created_at>=member.joined_at and id=any(p_proofs);
  if inventory is null or cardinality(p_proofs)<>jsonb_array_length(inventory) then raise exception 'PROOFS_REQUIRED';end if;
  insert into public.trust_preservation(dispute,complaint,author,state,reason,manifest)
   values(p_case,p_ref,p_actor,'requested',p_reason,inventory) returning * into rec;
 else
  select * into strict rec from public.trust_preservation where dispute=p_case and complaint=p_ref for update;
  prior:=rec.state;
  if p_step in ('approve','refuse') and rec.state='requested' and rec.author<>p_actor and a.level='owner' then
   rec.state:=case when p_step='approve' then 'approved' else 'refused' end;rec.reviewer:=p_actor;
  elsif p_step='export' and rec.author=p_actor and rec.state='approved' and member.joined_at<=rec.created_at then rec.state:='exported';
  elsif p_step='release' and rec.reviewer=p_actor and a.level='owner' and rec.state in ('approved','exported') then rec.state:='released';
  else raise exception 'PRESERVATION_DENIED';end if;
  update public.trust_preservation set state=rec.state,reviewer=rec.reviewer,updated_at=clock_timestamp() where id=rec.id;
 end if;
 insert into public.trust_audit(actor,action,before_state,after_state) values(p_actor,'preservation.'||p_step,jsonb_build_object('state',prior),
  jsonb_build_object('id',rec.id,'case',p_case,'reason',p_reason,'state',rec.state,'pieces',jsonb_array_length(rec.manifest)));
 return jsonb_build_object('reference',rec.complaint,'state',rec.state,'pieces',case when p_step='export' then rec.manifest end);
end $$;
revoke all on function public.trust_preserve(uuid,uuid,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.trust_preserve(uuid,uuid,text,text,text,uuid[]) to service_role;
commit;
