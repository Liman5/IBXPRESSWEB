begin;
-- Les vues et likes existants restent uniques par produit/appareil.
-- Un reçu d'ajout ne crédite qu'une commande du même acheteur et produit sous 7 jours.
create table if not exists public.presentation_events (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id) on delete cascade,
 seller_id uuid not null, video_key text not null, actor uuid, order_id uuid,
 kind text not null check(kind in ('impression','click','cart','message','conversation','purchase','complete')),
 dedupe text not null, created_at timestamptz not null default now(),
 unique(product_id,video_key,kind,dedupe)
);
alter table public.presentation_events add column if not exists order_id uuid;
alter table public.presentation_events enable row level security;
revoke all on public.presentation_events from public,anon,authenticated;
grant select,insert on public.presentation_events to service_role;
create unique index if not exists presentation_order_once on public.presentation_events(order_id,product_id) where order_id is not null;
create index if not exists presentation_period on public.presentation_events(seller_id,created_at);
create unique index if not exists presentation_send_once on public.messages(sender_id,(metadata->'presentation'->>'requestId')) where metadata ? 'presentation';
-- Les anciens droits directs sur messages ne doivent pas permettre de forger un contexte.
create or replace function public.presentation_context_guard() returns trigger language plpgsql as $ibx$
begin
 if current_user in ('anon','authenticated') and new.metadata ? 'presentation' and
   (tg_op='INSERT' or new.metadata->'presentation' is distinct from old.metadata->'presentation') then
   raise exception 'presentation context requires service';
 end if;
 return new;
end $ibx$;
drop trigger if exists presentation_context_owner on public.messages;
create trigger presentation_context_owner before insert or update of metadata on public.messages
 for each row execute function public.presentation_context_guard();

create or replace function public.presentation_question_event() returns trigger language plpgsql set search_path=public as $ibx$
declare ctx jsonb:=new.metadata->'presentation'; p products%rowtype;
begin
 if ctx is null then return new; end if;
 select * into p from products where id=(ctx->>'productId')::uuid and is_active and video_url is not null and seller_id=(ctx->>'sellerId')::uuid and md5(trim(video_url))=ctx->>'videoKey';
 if not found or not exists(select from conversations c join seller_profiles s on c.seller_id=s.id where c.id=new.conversation_id and c.status='open' and c.buyer_id=new.sender_id and s.id=p.seller_id and s.user_id<>new.sender_id and s.application_status='approved' and not coalesce(s.is_banned,false)) then raise exception 'invalid presentation'; end if;
 insert into presentation_events(product_id,seller_id,video_key,actor,kind,dedupe)
 values(p.id,p.seller_id,ctx->>'videoKey',new.sender_id,'message',new.id::text);
 if not exists(select from messages where conversation_id=new.conversation_id and id<>new.id) then
 insert into presentation_events(product_id,seller_id,video_key,actor,kind,dedupe)
 values(p.id,p.seller_id,ctx->>'videoKey',new.sender_id,'conversation',new.conversation_id::text) on conflict do nothing;
 end if;
 return new;
end $ibx$;
drop trigger if exists presentation_question on public.messages;
create trigger presentation_question after insert on public.messages for each row when (new.metadata ? 'presentation') execute function public.presentation_question_event();

create or replace function public.presentation_checkout(uid uuid, order_ids uuid[], receipts uuid[]) returns void language sql set search_path=public as $ibx$
 insert into presentation_events(product_id,seller_id,video_key,actor,kind,dedupe,order_id)
 select e.product_id,e.seller_id,e.video_key,uid,'purchase',e.id::text,o.id
 from presentation_events e join orders o on o.id=any(order_ids) and o.user_id=uid
 join order_items i on i.order_id=o.id and i.product_id=e.product_id and i.seller_id=e.seller_id
 where e.id=any(receipts) and e.actor=uid and e.kind='cart' and e.created_at between now()-interval '7 days' and now()

 on conflict do nothing;
$ibx$;
create or replace function public.presentation_report(sid uuid, days integer) returns table(product_id uuid, name text, image text, day date, metric text, amount bigint) language sql stable set search_path=public as $ibx$
 with owned as (select id,name,image_url,video_url from products where seller_id=sid),
 period as (select (now() at time zone 'UTC')::date - (least(90,greatest(days,1))-1) as since),
 events as (
 select e.product_id,e.created_at,e.kind from presentation_events e,period where e.seller_id=sid and e.created_at>=since::timestamp at time zone 'UTC'
 union all select v.product_id,v.created_at,'view' from live_presentation_views v join owned p on p.id=v.product_id,period where v.created_at>=since::timestamp at time zone 'UTC'
 union all select l.product_id,l.created_at,'like' from live_presentation_likes l join owned p on p.id=l.product_id,period where l.created_at>=since::timestamp at time zone 'UTC')
 select p.id,p.name::text,p.image_url::text,(e.created_at at time zone 'UTC')::date,e.kind,count(*)
 from owned p join events e on e.product_id=p.id group by 1,2,3,4,5;
$ibx$;
revoke all on function public.presentation_checkout(uuid,uuid[],uuid[]),public.presentation_report(uuid,integer) from public,anon,authenticated;
grant execute on function public.presentation_checkout(uuid,uuid[],uuid[]),public.presentation_report(uuid,integer) to service_role;
-- Diagnostic en lecture seule. Examiner le média et son propriétaire avant correction.
-- select p.id,p.seller_id,p.video_url,m.public_url from products p join product_media m on m.product_id=p.id and m.media_type='video' where p.video_url is distinct from m.public_url;

create or replace function public.presentation_counts(ids uuid[]) returns table(pid uuid, views bigint, likes bigint) language sql stable set search_path=public as $ibx$
 select p.id,(select count(*) from live_presentation_views v where v.product_id=p.id),(select count(*) from live_presentation_likes l where l.product_id=p.id) from products p where p.id=any(ids);
$ibx$;
revoke all on function public.presentation_counts(uuid[]) from public,anon,authenticated;
grant execute on function public.presentation_counts(uuid[]) to service_role;

commit;
