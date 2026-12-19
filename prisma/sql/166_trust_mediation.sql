-- Un dossier ouvre son propre fil. L'unicité acheteur/boutique de 135 reste intacte.
begin;
alter table public.conversations add column dispute_id uuid unique references public.delivery_disputes,
 alter column buyer_id drop not null, alter column seller_id drop not null,
 add constraint trust_thread_scope check (
  (dispute_id is null and buyer_id is not null and seller_id is not null) or
  (dispute_id is not null and buyer_id is null and seller_id is null and channel='internal'));
create table public.trust_members (
 thread uuid references public.conversations, user_id uuid references public.profiles,
 role text not null check(role in('buyer','seller','driver','mediator')),
 joined_at timestamptz not null default clock_timestamp(), added_by uuid not null,revoked_at timestamptz,
 primary key(thread,user_id)
);
create index trust_inbox on public.trust_members(user_id,joined_at desc);
create table public.trust_internal_notes(
 id uuid primary key default gen_random_uuid(), thread uuid not null references public.conversations,
 author uuid not null, body text not null check(length(trim(body)) between 1 and 4000),
 reason text not null check(length(trim(reason)) between 3 and 200),
 created_at timestamptz not null default clock_timestamp()
);
create index trust_notes on public.trust_internal_notes(thread,created_at desc);
create table public.trust_evidence(
 id uuid primary key default gen_random_uuid(),thread uuid not null references public.conversations,
 author uuid not null,object_key text not null unique, mime text not null check(mime in ('image/png','image/jpeg','image/webp','application/pdf','video/mp4')),
 bytes int not null check(bytes between 1 and 4194304), sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),legal_hold boolean not null default false
);
create index trust_pieces on public.trust_evidence(thread,created_at desc);
alter table public.trust_members enable row level security;
alter table public.trust_internal_notes enable row level security;
alter table public.trust_evidence enable row level security;
revoke all on public.trust_members,public.trust_internal_notes,public.trust_evidence from public,anon,authenticated,service_role;
grant select on public.trust_members,public.trust_internal_notes,public.trust_evidence to service_role;
create trigger trust_private_notes before update or delete on public.trust_internal_notes for each row execute function public.trust_protect();
create function public.trust_mediator(p_id uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select from public.admins where user_id=p_id and is_active and (level='owner' or 'trust.mediate'=any(permissions)))
$$;
create view public.trust_active_members with(security_invoker=true) as
 select m.*,c.dispute_id from public.trust_members m join public.conversations c on c.id=m.thread
 where m.revoked_at is null and (m.role<>'mediator' or public.trust_mediator(m.user_id));
revoke all on public.trust_active_members from public,anon,authenticated;
grant select on public.trust_active_members to service_role;
-- Le canal temps réel utilise la même limite d'historique que la route.
create function public.trust_message_visible(p_thread uuid,p_at timestamptz)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select from public.trust_active_members where user_id=auth.uid() and thread=p_thread and joined_at<=p_at)
$$;
create policy trust_message_read on public.messages for select to authenticated
 using(public.trust_message_visible(conversation_id,created_at));
create function public.trust_message_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.conversations where id=old.conversation_id and dispute_id is not null)
  or (tg_op='UPDATE' and exists(select from public.conversations where id=new.conversation_id and dispute_id is not null))
 then raise exception 'immutable';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger protect_trust_messages before update or delete on public.messages for each row execute function public.trust_message_guard();

create function public.trust_mediate(p_actor uuid,p_case uuid,p_action text,p_input jsonb)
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
  if (select count(*) from public.trust_evidence where thread=tid)>=20 or
    p_input->>'key' not like 'disputes/'||d.id::text||'/%' then raise exception 'invalid evidence';end if;
  insert into public.trust_evidence(thread,author,object_key,mime,bytes,sha256)
   values(tid,p_actor,p_input->>'key',p_input->>'mime',(p_input->>'bytes')::int,p_input->>'hash') returning * into evidence;
  msg:='Une pièce justificative a été ajoutée.';
 elsif p_action='view' then
  select e.* into strict evidence from public.trust_evidence e join public.trust_active_members a on e.thread=a.thread
    where e.thread=tid and a.user_id=p_actor and e.created_at>=a.joined_at and e.id=(p_input->>'id')::uuid;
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
revoke all on function public.trust_mediator(uuid),public.trust_message_visible(uuid,timestamptz),public.trust_message_guard(),public.trust_mediate(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.trust_mediator(uuid),public.trust_mediate(uuid,uuid,text,jsonb) to service_role;
grant execute on function public.trust_message_visible(uuid,timestamptz) to authenticated;
commit;
