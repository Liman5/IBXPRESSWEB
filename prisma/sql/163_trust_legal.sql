-- Après 162. Aucun texte initial ni publication automatique.
begin;
create table public.trust_operator (
 singleton boolean primary key default true check(singleton),
 details jsonb not null default '{}', revision integer not null default 0
);
insert into public.trust_operator default values;
create table public.trust_versions (
 id uuid primary key default gen_random_uuid(),
 slug text not null check(slug ~ '^[a-z][a-z0-9-]{1,63}$'),
 version integer not null check(version>0),
 revision integer not null default 1,
 title text not null, category text not null, body text not null,
 summary text not null, audience text[] not null, features text[] not null,
 acceptance boolean not null,
 operator jsonb not null, fingerprint text not null,
 status text not null check(status in ('draft','review','approved','published','archived')),
 editor uuid not null, reviewer uuid, approval_ref text,
 published_at timestamptz, effective_at timestamptz, archived_at timestamptz,
 unique(slug,version), unique(id,fingerprint)
);
create index trust_live on public.trust_versions(slug,effective_at desc) where published_at is not null;
create table public.trust_acceptances (
 user_id uuid not null, version_id uuid not null, fingerprint text not null,
 accepted_at timestamptz not null default clock_timestamp(),
 context text not null check(context in ('web','mobile','checkout','mission','registration')),
 primary key(user_id,version_id),
 foreign key(version_id,fingerprint) references public.trust_versions(id,fingerprint)
);
create index trust_accept_stats on public.trust_acceptances(version_id);
create table public.trust_audit (
 id bigint generated always as identity primary key, actor uuid not null, action text not null,
 version_id uuid references public.trust_versions, before_state jsonb, after_state jsonb not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create table public.trust_bindings (
 object_type text not null, object_id uuid not null, version_id uuid not null references public.trust_versions,
 bound_at timestamptz not null default statement_timestamp(),
 primary key(object_type,object_id,version_id)
);
do $$
declare t text;
begin
 foreach t in array array['trust_versions','trust_operator','trust_acceptances','trust_audit','trust_bindings'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to service_role',t);
 end loop;
end $$;

create function public.trust_protect() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if tg_table_name='trust_versions' and tg_op='UPDATE' then
  if old.published_at is null then return new; end if;
  if old.status='published' and new.status='archived' and new.archived_at is not null
    and (to_jsonb(new)-'status'-'archived_at'-'revision')=(to_jsonb(old)-'status'-'archived_at'-'revision')
    then return new; end if;
 end if;
 raise exception 'immutable';
end $$;
create trigger protect_version before update or delete on public.trust_versions for each row execute function public.trust_protect();
create trigger protect_acceptance before update or delete on public.trust_acceptances for each row execute function public.trust_protect();
create trigger protect_binding before update or delete on public.trust_bindings for each row execute function public.trust_protect();
create trigger protect_audit before update or delete on public.trust_audit for each row execute function public.trust_protect();

-- Le retrait de la dernière version ne remet pas une ancienne version en vigueur.
create view public.trust_current with (security_invoker=true) as
 select * from (
  select distinct on (slug) * from public.trust_versions
  where effective_at<=statement_timestamp() order by slug,effective_at desc,version desc
 ) v where status='published';
revoke all on public.trust_current from public,anon,authenticated;
grant select on public.trust_current to service_role;

create function public.trust_edit(p_actor uuid,p_action text,p_input jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 a public.admins; v public.trust_versions; old_state jsonb;
 op public.trust_operator; data jsonb; at_time timestamptz; doc_slug text;
begin
 select * into strict a from public.admins where user_id=p_actor and is_active for share;
 if a.level <> 'owner' and (p_action not in ('create','edit','submit','reject','approve') or
    not (coalesce(a.permissions,'{}') @> array[case when p_action in ('approve','reject') then 'trust.review' else 'trust.edit' end]))
    then raise exception 'forbidden'; end if;
 select * into strict op from public.trust_operator where singleton for update;
 if p_action='operator' then
  update public.trust_operator set details=p_input->'details',revision=revision+1
    where revision=(p_input->>'revision')::int;
  if not found then raise exception 'stale'; end if;
  insert into public.trust_audit(actor,action,before_state,after_state) values(p_actor,p_action,op.details,p_input->'details');
  return null;
 end if;
 if p_action='create' then
  doc_slug:=p_input->>'slug';
  select coalesce(max(version),0)+1 into v.version from public.trust_versions where slug=doc_slug;
  v.slug:=doc_slug;
 else
  select * into strict v from public.trust_versions where id=(p_input->>'id')::uuid
   and revision=(p_input->>'revision')::int for update;
  old_state:=to_jsonb(v);
 end if;
 if p_action in ('create','edit') and (v.id is null or v.status='draft') then
  data:=jsonb_build_object('slug',v.slug,'version',v.version,'title',p_input->>'title',
   'category',p_input->>'category','summary',p_input->>'summary','body',p_input->>'body',
   'audience',p_input->'audience','features',p_input->'features','acceptance',p_input->'acceptance','operator',op.details);
  v:=jsonb_populate_record(v,data);
  v.fingerprint:=encode(sha256(convert_to(data::text,'UTF8')),'hex');
  v.status:='draft'; v.editor:=p_actor;
 elsif p_action='submit' and v.status='draft' then v.status:='review';
 elsif p_action='reject' and v.status in ('review','approved') then
  v.status:='draft'; v.reviewer:=null; v.approval_ref:=null;
 elsif p_action='approve' and v.status='review' and v.editor<>p_actor
   and length(trim(p_input->>'reference')) between 4 and 150 and v.operator=op.details
   and op.details ?& array['name','address','rccm','ifu','contact','authorizations']
   and not exists(select from jsonb_each_text(op.details) e where nullif(trim(e.value),'') is null)
   then v.reviewer:=p_actor; v.approval_ref:=p_input->>'reference'; v.status:='approved';
 elsif p_action='publish' and v.status='approved' and op.details=v.operator then
  v.published_at:=clock_timestamp();
  at_time:=coalesce((p_input->>'effective')::timestamptz,v.published_at);
  if at_time<v.published_at or exists(select from public.trust_versions x where x.slug=v.slug
    and x.published_at is not null and (x.version>=v.version or x.effective_at>=at_time))
   then raise exception 'retroactive'; end if;
  v.effective_at:=at_time; v.status:='published';
 elsif p_action='archive' and v.status='published' and v.effective_at<=clock_timestamp() then
  v.status:='archived'; v.archived_at:=clock_timestamp();
 else raise exception 'invalid transition'; end if;
 if v.id is null then
  v.id:=gen_random_uuid(); v.revision:=1;
  insert into public.trust_versions select v.*;
 else
  v.revision:=v.revision+1;
  update public.trust_versions set revision=v.revision,title=v.title,category=v.category,body=v.body,
   summary=v.summary,audience=v.audience,features=v.features,acceptance=v.acceptance,operator=v.operator,
   fingerprint=v.fingerprint,status=v.status,editor=v.editor,reviewer=v.reviewer,approval_ref=v.approval_ref,
   published_at=v.published_at,effective_at=v.effective_at,archived_at=v.archived_at where id=v.id;
 end if;
 insert into public.trust_audit(actor,action,version_id,before_state,after_state) values(p_actor,p_action,v.id,old_state,to_jsonb(v));
 return v.id;
end $$;
create function public.trust_accept(p_actor uuid,p_id uuid,p_hash text,p_context text)
returns timestamptz language plpgsql security definer set search_path=pg_catalog,public as $$
declare result timestamptz;
begin
 perform from public.trust_operator where singleton for share;
 if not exists(select from public.trust_current where id=p_id and fingerprint=p_hash and acceptance) then
  raise exception 'not current'; end if;
 insert into public.trust_acceptances(user_id,version_id,fingerprint,context)
 values(p_actor,p_id,p_hash,p_context) on conflict do nothing;
 select accepted_at into result from public.trust_acceptances where user_id=p_actor and version_id=p_id;
 return result;
end $$;

create function public.trust_bind() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.trust_bindings(object_type,object_id,version_id)
 select tg_argv[0],new.id,id from public.trust_current where features && array['all',tg_argv[0]]
 on conflict do nothing;
 return new;
end $$;
create trigger trust_order after insert on public.orders for each row execute function public.trust_bind('order');
create trigger trust_delivery after insert on public.delivery_orders for each row execute function public.trust_bind('delivery');
create trigger trust_dispute after insert on public.delivery_disputes for each row execute function public.trust_bind('dispute');
revoke all on function public.trust_edit(uuid,text,jsonb),public.trust_accept(uuid,uuid,text,text),public.trust_bind(),public.trust_protect() from public,anon,authenticated;
grant execute on function public.trust_edit(uuid,text,jsonb),public.trust_accept(uuid,uuid,text,text) to service_role;
commit;
