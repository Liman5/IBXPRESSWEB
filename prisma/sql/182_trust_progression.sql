begin;
create table public.trust_progression(
 id uuid primary key default gen_random_uuid(), driver uuid not null references public.delivery_drivers,
 previous int not null, target int not null check(target between 2 and 4 and target=previous+1),
 configuration uuid not null references public.trust_settings, author uuid not null, reviewer uuid check(reviewer<>author),
 state text not null check(state in ('pending','approved','rejected')),reason text not null,review_reason text,
 created_at timestamptz not null default clock_timestamp(),reviewed_at timestamptz
);
create unique index trust_one_level on public.trust_progression(driver) where state='pending';
alter table public.trust_progression enable row level security;
revoke all on public.trust_progression from public,anon,authenticated,service_role;
grant select on public.trust_progression to service_role;

create function public.trust_level_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.level>old.level and exists(select from public.trust_config) and not exists(
  select from public.trust_progression where driver=new.id and previous=old.level and target=new.level and state='approved'
    and id::text=current_setting('trust.promotion',true)) then raise exception 'LEVEL_REVIEW';end if;
 return new;
end $$;
create trigger trust_promotion before update of level on public.delivery_drivers for each row execute function public.trust_level_guard();
create function public.trust_progress(p_actor uuid,p_driver uuid,p_action text,p_reason text,p_id uuid)
 returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.delivery_drivers; c public.trust_config; rec public.trust_progression; staff public.admins; n int; probe public.delivery_orders;
begin
 select * into strict staff from public.admins where is_active and user_id=p_actor and (level='owner' or 'trust.supervise'=any(permissions)) for share;
 select * into strict d from public.delivery_drivers where id=p_driver for update;
 select * into strict c from public.trust_config;
 if p_actor=d.user_id or coalesce(length(trim(p_reason)),0) not between 10 and 500 then raise exception 'LEVEL_REVIEW';end if;
 if p_action in ('submit','approve') then
  select count(*) into n from public.delivery_orders m where driver_id=p_driver and status='delivered' and delivered_at is not null and
   not exists(select from public.delivery_disputes q where q.delivery_id=m.id and q.status<>'rejected') and
   not exists(select from public.delivery_incidents i where i.delivery_id=m.id and i.status<>'rejected');
  probe.id:=gen_random_uuid();probe.parcel_weight_kg:=0;probe.parcel_volume_litres:=0;probe.product_amount:=0;probe.parcel_value:=0;
  if d.level>=4 or not exists(select from public.driver_levels where level=d.level+1 and is_active and required_verification_level<=d.verification_level)
   or n<coalesce((c.values_json->>('experience'||(d.level+1)))::int,2147483647) or public.trust_eligible(d.id,probe)<>'OK' then raise exception 'INSUFFICIENT_HISTORY';end if;
 end if;
 if p_action='submit' then
  insert into public.trust_progression(driver,previous,target,configuration,author,state,reason)
   values(d.id,d.level,d.level+1,c.id,p_actor,'pending',p_reason) returning * into rec;
 elsif p_action in ('approve','reject') and staff.level='owner' then
  update public.trust_progression set state=case p_action when 'approve' then 'approved' else 'rejected' end,reviewer=p_actor,
    reviewed_at=clock_timestamp(),review_reason=p_reason where driver=d.id and id=p_id and author<>p_actor and state='pending'
    and (p_action='reject' or (previous=d.level and configuration=c.id)) returning * into strict rec;
  if rec.state='approved' then
   perform set_config('trust.promotion',rec.id::text,true);
   update public.delivery_drivers set level=rec.target where id=d.id;
   perform set_config('trust.promotion','',true);
  end if;
 else raise exception 'LEVEL_REVIEW';end if;
 insert into public.trust_audit(actor,action,after_state) values(p_actor,'level.'||p_action,to_jsonb(rec));
 return rec.id;
end $$;
revoke all on function public.trust_level_guard(),public.trust_progress(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.trust_progress(uuid,uuid,text,text,uuid) to service_role;

commit;
