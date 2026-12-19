begin;
create table public.trust_business_files(
 id uuid primary key default gen_random_uuid(), seller uuid not null references public.seller_profiles,member uuid references public.seller_delivery_drivers,
 kind text not null check(kind in ('id_card','selfie','commercial','rccm','ifu','company','representative','regulated','insurance','authorization','owner_consent','driver_license','vehicle_registration','vehicle_photo','address_proof')),
 object_key text unique not null,sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 author uuid not null,reviewer uuid check(reviewer<>author),reason text,expires_at timestamptz,created_at timestamptz not null default clock_timestamp(),
 status text not null default 'pending' check(status in ('pending','approved','rejected','additional','appealed','superseded'))
);
create unique index trust_business_pending on public.trust_business_files(seller,member,kind) nulls not distinct where status in ('pending','appealed');
alter table public.trust_business_files enable row level security;
revoke all on public.trust_business_files from public,anon,authenticated,service_role;
grant select on public.trust_business_files to service_role;
create function public.trust_business(p_actor uuid,p_step text,p_input jsonb) returns jsonb
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.trust_business_files; owner_id uuid; reason_text text:=btrim(p_input->>'reason'); shop uuid; team uuid; expiry timestamptz;
begin
 if p_step='deposit' then
  select id into strict shop from public.seller_profiles where user_id=p_actor and not is_banned for update;
  team:=(p_input->>'member')::uuid;
  if team is not null and not exists(select from public.seller_delivery_drivers where id=team and seller_id=shop and status='active') then raise exception 'TEAM';end if;
  if p_input->>'key' not like 'sellers/'||shop||'/documents/%' then raise exception 'STORAGE';end if;
  insert into public.trust_business_files(seller,member,kind,object_key,sha256,author)
   values(shop,team,p_input->>'kind',p_input->>'key',p_input->>'hash',p_actor) returning * into r;
 else
  select * into strict r from public.trust_business_files where id=(p_input->>'id')::uuid for update;
  select user_id into strict owner_id from public.seller_profiles where id=r.seller;
  if p_step<>'view' and coalesce(length(reason_text),0) not between 10 and 500 then raise exception 'REASON_REQUIRED';end if;
  if p_step='appeal' and p_actor=owner_id and r.status='rejected' then
   update public.trust_business_files set status='appealed',reason=reason_text where id=r.id returning * into r;
  else
   if p_actor in (owner_id,r.author) or not exists(select from public.admins where user_id=p_actor and is_active and (level='owner' or 'trust.kyc'=any(permissions)))
   then raise exception 'KYC_REVIEWER';end if;
   if p_step='view' then
    insert into public.trust_audit(actor,action,after_state) values(p_actor,'kyc.view',jsonb_build_object('id',r.id));
    return jsonb_build_object('key',r.object_key);
   end if;
   if p_step not in ('approved','rejected','additional') or r.status not in ('pending','appealed') or r.reviewer=p_actor
    or not exists(select from public.trust_audit where actor=p_actor and action='kyc.view' and after_state->>'id'=r.id::text)
    then raise exception 'KYC_REVIEW';end if;
   if p_step='approved' then
    expiry:=(p_input->>'expires')::timestamptz;
    if (expiry is not null and expiry<=now()) or (expiry is null and r.kind in ('insurance','driver_license','authorization')) then raise exception 'KYC_EXPIRY';end if;
    update public.trust_business_files set status='superseded' where seller=r.seller and member is not distinct from r.member and kind=r.kind and status='approved';
   end if;
   update public.trust_business_files set status=p_step,reviewer=p_actor,expires_at=expiry,reason=reason_text where id=r.id returning * into r;
  end if;
 end if;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'kyc.'||p_step,jsonb_build_object('id',r.id,'kind',r.kind,'status',r.status,'reason',r.reason));
 return jsonb_build_object('id',r.id,'status',r.status);
end $$;
create function public.trust_business_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb; category text; team uuid;
begin
 if tg_op='UPDATE' and old.seller_driver_id is not distinct from new.seller_driver_id and old.mode=new.mode then return new;end if;
 select values_json into cfg from public.trust_config;
 if coalesce(cfg->>'businessChecks','0')<>'1' then return new;end if;
 foreach category in array array['seller','team'] loop
  team:=case when category='team' then new.seller_driver_id end;
  if category='team' and (new.mode<>'seller_driver' or team is null) then continue;end if;
  if exists(select from jsonb_each_text(cfg) e where starts_with(e.key,category||'_') and e.value='1'
   and not exists(select from public.trust_business_files f where f.seller=new.seller_id and f.member is not distinct from team
    and f.kind=substr(e.key,length(category)+2) and f.status='approved' and (f.expires_at is null or f.expires_at>clock_timestamp())))
   then raise exception 'BUSINESS_KYC_REQUIRED';end if;
 end loop;
 return new;
end $$;
create trigger trust_business_check before insert or update of mode,seller_driver_id on public.delivery_orders for each row execute function public.trust_business_guard();
revoke all on function public.trust_business_guard(),public.trust_business(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.trust_business(uuid,text,jsonb) to service_role;
create index trust_business_digest on public.trust_business_files(sha256,created_at);
-- Indicateurs agrégés pour examen humain, sans décision automatique.
create function public.trust_risk_review(p_since timestamptz) returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object(
 'Téléphones communs à plusieurs comptes livreurs dont une inscription récente',(select count(*) from (
  select regexp_replace(phone,'[^0-9]','','g') from public.delivery_drivers
   where length(regexp_replace(phone,'[^0-9]','','g'))>=8 group by 1 having count(distinct user_id)>1 and max(created_at)>=p_since) t),
 'Empreintes de pièces partagées par plusieurs boutiques',(select count(*) from (
  select sha256 from public.trust_business_files group by sha256 having count(distinct seller)>1 and max(created_at)>=p_since) t),
 'Livraisons déclarées avant leur création ou sans date de remise',(select count(*) from public.delivery_orders m
  where m.created_at>=p_since and m.status='delivered' and (m.delivered_at is null or m.delivered_at<m.created_at)),
 'Livraisons du réseau où le livreur est aussi acheteur ou vendeur',(select count(*) from public.delivery_orders m
   join public.delivery_drivers d on d.id=m.driver_id join public.seller_profiles s on m.seller_id=s.id
   where m.created_at>=p_since and m.mode='ibxpress_driver' and d.user_id in (s.user_id,m.buyer_id)),
 'Avis sans commande payée du produit par leur auteur',(select count(*) from public.reviews r where r.created_at>=p_since and not exists(
   select from public.order_items i join public.orders o on o.id=i.order_id
    where o.user_id=r.user_id and i.product_id=r.product_id and o.payment_status in ('paid','cod_collected') and o.created_at<=r.created_at)),
 'Réutilisations du même coupon sur plusieurs commandes payées par un acheteur',(select count(*) from (
   select user_id,upper(trim(promo_code)) from public.orders where created_at>=p_since and nullif(trim(promo_code),'') is not null
    and payment_status in ('paid','cod_collected') group by 1,2 having count(*)>1) t),
 'Signatures de paiement refusées',(select count(*) from public.payment_webhooks where signature_valid=false and received_at>=p_since),
 'Retraits en échec',(select count(*) from public.wallet_withdrawals where status='failed' and created_at>=p_since),
 'Règlements à reprendre',(select count(*) from public.trust_execution where status in ('failed','retry')),
 'Réclamations répétées du même acheteur auprès de la même boutique',(select count(*) from
   (select r.actor,m.seller_id from public.trust_claim_receipts r join public.delivery_orders m on m.id=r.mission where r.created_at>=p_since group by 1,2 having count(*)>1) q),
 'Anomalies de rapprochement du registre',(select count(*) from
   (select t.id from public.ledger_transactions t left join public.ledger_entries e on e.transaction_id=t.id where t.status='posted' and t.created_at>=p_since
    group by t.id having count(e.id)<2 or sum(case when e.direction='credit' then e.amount else -e.amount end)<>0) q))
$$;
revoke all on function public.trust_risk_review(timestamptz) from public,anon,authenticated;
grant execute on function public.trust_risk_review(timestamptz) to service_role;
commit;
