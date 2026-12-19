begin;
create table public.trust_settings(
 id uuid primary key default gen_random_uuid(), previous uuid references public.trust_settings,
 values_json jsonb not null, author uuid not null, reviewer uuid check(reviewer<>author),
 reason text not null check(length(btrim(reason)) between 10 and 500), review_reason text,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default clock_timestamp(),reviewed_at timestamptz
);
create unique index trust_settings_pending on public.trust_settings(status) where status='pending';
create view public.trust_config with(security_invoker=true) as
 select id,values_json from public.trust_settings where status='approved' order by reviewed_at desc limit 1;
alter table public.trust_settings enable row level security;
revoke all on public.trust_settings,public.trust_config from public,anon,authenticated,service_role;
grant select on public.trust_settings,public.trust_config to service_role;
create function public.trust_configure(p_actor uuid,p_action text,p_version uuid,p_values jsonb,p_reason text)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous_id uuid; prev jsonb; staff public.admins; r public.trust_settings; v jsonb; i int;
begin
 perform pg_advisory_xact_lock(172923);
 select * into strict staff from public.admins where user_id=p_actor and is_active for share;
 select id,values_json into previous_id,prev from public.trust_config;
 if coalesce(length(trim(p_reason)),0) not between 10 and 500 then raise exception 'REASON_REQUIRED';end if;
 if p_action='submit' and staff.level='owner' and previous_id is not distinct from p_version then
  insert into public.trust_settings(previous,values_json,author,reason) values(previous_id,p_values,p_actor,p_reason) returning * into r;
 elsif p_action in ('approve','reject') and (staff.level='owner' or 'trust.supervise'=any(staff.permissions)) then
  select * into strict r from public.trust_settings where id=p_version and status='pending' and previous is not distinct from previous_id and author<>p_actor for update;
  update public.trust_settings set reviewer=p_actor,reviewed_at=clock_timestamp(),review_reason=p_reason,
   status=case when p_action='approve' then 'approved' else 'rejected' end where id=p_version returning * into r;
 else raise exception 'CONFIG_DENIED';end if;
 v:=r.values_json;
 if p_action<>'reject' then
  if jsonb_typeof(v)<>'object' or exists(select from jsonb_each(v) where jsonb_typeof(value)<>'number' or value::text !~ '^[0-9]{1,9}$')
  or not v ?& array['commission','protection','promise','seller','driver','sellerMax','driverMax','partial','refund','delivered','onTime','safe','review','kept']
  or exists(select from jsonb_each_text(v) where (starts_with(key,'case_') or starts_with(key,'incident_')) and value::int>2)
  or (v->>'ownerReview')::int>100000000 or (v->>'reserveBudget')::int>100000000
  or (v->>'cancellationEstimate')::int>2000000 or (v->>'travelEstimate')::int>2000000
  or coalesce((v->>'cancellationEstimate')::int,0)+coalesce((v->>'travelEstimate')::int,0)>coalesce((v->>'reserveBudget')::int,0)
  or (v->>'commission')::int>10000 or (v->>'partial')::int>1
  or (v->>'promise')::int not between 1 and (v->>'protection')::int
  or (v->>'protection')::int>(v->>'seller')::int or (v->>'seller')::int>(v->>'sellerMax')::int or (v->>'sellerMax')::int>1440
  or (v->>'driver')::int not between 1 and (v->>'driverMax')::int or (v->>'driverMax')::int>300
  or (v->>'refund')::int not in (24,48,72) or (v->>'refundEarlier')::int>=(v->>'refund')::int
  or (v->>'delivered')::int+(v->>'onTime')::int+(v->>'safe')::int+(v->>'review')::int+(v->>'kept')::int<>100 then raise exception 'BAD_SETTINGS';end if;
  for i in 1..4 loop
   if coalesce((v->>('debt'||i))::int,0) not between 1 and 2000000 or
      coalesce((v->>('parcel'||i))::int,0) not between 1 and coalesce((v->>('total'||i))::int,0) or
      coalesce((v->>('capacity'||i))::int,0) not between 1 and 100 then raise exception 'BAD_LEVEL';end if;
  end loop;
 end if;
 if p_action='approve' then
  for i in 1..4 loop
   insert into public.trust_cash_limits(level,ceiling) values(i,(v->>('debt'||i))::int)
    on conflict(level) do update set ceiling=excluded.ceiling;
  end loop;
 end if;
 insert into public.trust_audit(actor,action,before_state,after_state)
 values(p_actor,'settings.'||p_action,prev,jsonb_build_object('id',r.id,'author',r.author,'status',r.status,'values',v,'reason',p_reason));
 return r.id;
end $$;
-- L'approbation ne crée pas une autorisation financière. Le pilote doit être ouvert séparément.
alter table public.trust_order_terms add column configuration uuid references public.trust_settings;
create or replace function public.trust_terms() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.trust_order_terms(order_id,rule_id,protection_min,seller_min,driver_min,configuration)
 select new.id,r.id,greatest(r.protection_min,(c.values_json->>'protection')::int),
 greatest(r.protection_min,coalesce((c.values_json->>'seller')::int,r.seller_min)),
 coalesce((c.values_json->>'driver')::int,r.driver_min),c.id
 from public.trust_release_rules r left join public.trust_config c on true where r.enabled;
 return new;
end $$;
create function public.trust_offer_limit() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare exposure record;
begin
 if new.status='offered' then
  perform from public.delivery_drivers where id=new.driver_id for update;
  select * into strict exposure from public.trust_cash_exposure(new.driver_id);
  if exposure.ceiling is not null and (exposure.due<0 or exposure.due+exposure.committed>=exposure.ceiling)
  then raise exception 'COMMISSION_LIMIT';end if;
 end if;
 return new;
end $$;
create trigger trust_offer_limit before insert or update of status on public.delivery_offers for each row execute function public.trust_offer_limit();

-- Un encaissement physique crée une créance sur le livreur et une commission,
-- jamais un disponible utilisateur. Le solde de créance est tenu par les reçus.
create table public.trust_commission_entries(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.delivery_drivers,
 receipt uuid unique references public.trust_cash_receipts(receipt),payment uuid unique references public.trust_cash_settlements,
 debit text not null,credit text not null,amount bigint not null check(amount>0),created_at timestamptz not null default now(),
 check((receipt is not null and payment is null and debit='receivable' and credit='commission')
 or (receipt is null and payment is not null and debit='provider' and credit='receivable'))
);
alter table public.trust_commission_entries enable row level security;
revoke all on public.trust_commission_entries from public,anon,authenticated,service_role;
grant select on public.trust_commission_entries to service_role;
create trigger trust_commission_locked before update or delete on public.trust_commission_entries for each row execute function public.trust_protect();
create function public.trust_commission_log() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_table_name='trust_cash_receipts' then
  if new.commission>0 then insert into public.trust_commission_entries(driver_id,receipt,debit,credit,amount) values(new.driver_id,new.receipt,'receivable','commission',new.commission);end if;
 else insert into public.trust_commission_entries(driver_id,payment,debit,credit,amount) values(new.driver_id,new.transaction_id,'provider','receivable',new.amount);
 end if;
 return new;
end $$;
create trigger trust_log_due after insert on public.trust_cash_receipts for each row execute function public.trust_commission_log();
create trigger trust_log_settlement after insert on public.trust_cash_settlements for each row execute function public.trust_commission_log();
alter table public.payment_intents drop constraint payment_intents_purpose_check;
alter table public.payment_intents add constraint payment_intents_purpose_check check(purpose in ('wallet_topup','order_payment','commission'));
create unique index trust_commission_pending on public.payment_intents(user_id) where purpose='commission' and status='pending';
create function public.trust_commission_request(p_actor uuid,p_amount bigint,p_provider text,p_key uuid)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare driver uuid; debt bigint; i public.payment_intents; k text:='COM-'||p_key::text;
begin
 select id into strict driver from public.delivery_drivers where user_id=p_actor for update;
 select * into i from public.payment_intents where idempotency_key=k;
 if found then
  if (i.user_id,i.amount,i.provider,i.purpose) is distinct from (p_actor,p_amount::numeric,p_provider,'commission'::text)
   then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return i.reference;
 end if;
 select due into debt from public.trust_cash_exposure(driver);
 if p_amount not between 1 and debt or p_provider not in ('paystack','flutterwave') or
 (p_amount<debt and not exists(select from public.trust_config where values_json->>'partial'='1'))
 then raise exception 'INVALID_COMMISSION_AMOUNT';end if;
 insert into public.payment_intents(reference,user_id,purpose,amount,currency,provider,status,metadata,idempotency_key)
 values(k,p_actor,'commission',p_amount,'XOF',p_provider,'pending',jsonb_build_object('driver',driver),k);
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'commission.request',jsonb_build_object('reference',k,'amount',p_amount));
 return k;
end $$;
create function public.trust_settle_commission(p_provider text,p_reference text,p_event text,p_amount bigint,p_user uuid,p_intent uuid,p_digest text,p_success boolean)
 returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare i public.payment_intents; driver uuid; tx uuid;
begin
 select id into strict driver from public.delivery_drivers where user_id=p_user for update;
 select * into strict i from public.payment_intents where id=p_intent for update;
 if (i.user_id,i.reference,i.provider,i.amount,i.purpose,i.currency,i.metadata->>'driver') is distinct from
 (p_user,p_reference,p_provider,p_amount::numeric,'commission'::text,'XOF'::text,driver::text)
 or coalesce(p_digest,'')!~'^[a-f0-9]{64}$' or coalesce(p_event,'')!~'^[0-9]{1,20}$' or p_success is null then raise exception 'INVALID_SETTLEMENT';end if;
 if i.status=(case when p_success then 'succeeded' else 'failed' end) then
  if not exists(select from public.payment_webhooks where provider=p_provider and event_id=p_event and payload->>'sha256'=p_digest)
  then raise exception 'RECONCILE_FIRST';end if;
  return false;
 end if;
 if i.status<>'pending' or (p_success and (select due from public.trust_cash_exposure(driver))<p_amount) then raise exception 'RECONCILE_FIRST';end if;
 insert into public.payment_webhooks(provider,event_id,event_type,signature_valid,payload,processed,process_result,processed_at)
 values(p_provider,p_event,'commission',true,jsonb_build_object('sha256',p_digest),true,case when p_success then 'confirmed' else 'failed' end,now());
 insert into public.payment_transactions(intent_id,provider,provider_reference,amount,currency,status)
 values(i.id,p_provider,p_reference,p_amount,'XOF',case when p_success then 'succeeded' else 'failed' end) returning id into tx;
 if p_success then insert into public.trust_cash_settlements(transaction_id,driver_id,amount) values(tx,driver,p_amount);end if;
 update public.payment_intents set status=case when p_success then 'succeeded' else 'failed' end,provider_ref=p_reference where id=i.id;
 insert into public.trust_audit(actor,action,after_state) values(p_user,'commission.result',jsonb_build_object('transaction',tx,'amount',p_amount,'confirmed',p_success));
 return true;
end $$;
revoke all on function public.trust_configure(uuid,text,uuid,jsonb,text),public.trust_offer_limit(),public.trust_commission_log(),
 public.trust_commission_request(uuid,bigint,text,uuid),public.trust_settle_commission(text,text,text,bigint,uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.trust_configure(uuid,text,uuid,jsonb,text),public.trust_commission_request(uuid,bigint,text,uuid),
 public.trust_settle_commission(text,text,text,bigint,uuid,uuid,text,boolean) to service_role;
commit;
