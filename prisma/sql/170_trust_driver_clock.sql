-- Le calendrier ne vaut pas preuve de financement. Seules les commandes du
-- pilote et les rémunérations numériques déjà comptabilisées sont examinées.
begin;
create function public.trust_driver_due(p_delivery uuid) returns boolean
 language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(
  select from public.delivery_orders m
   join public.trust_order_terms c on c.order_id=m.order_id
   join public.orders o on o.id=m.order_id
   join public.delivery_payouts p on p.delivery_id=m.id
   join public.ledger_transactions t on t.idempotency_key='COUR-'||m.id::text
   join public.delivery_drivers d on d.id=m.driver_id
  where m.id=p_delivery and m.status='delivered' and m.mode='ibxpress_driver'
   and m.currency='XOF' and p.currency=m.currency and p.driver_id=m.driver_id
   and p.status='pending' and p.eligible_at=m.delivered_at and p.amount=m.driver_amount
   and t.status='posted' and t.tx_type='courier_earning' and t.amount=p.amount
   and t.created_by=d.user_id and t.currency=p.currency
   and o.payment_method='wallet' and o.payment_status='paid' and coalesce(o.cod_expected_amount,0)=0
   and c.driver_min between 1 and 300
   and statement_timestamp()>=p.eligible_at+make_interval(mins=>c.driver_min)
   and not exists(select from public.delivery_incidents where delivery_id=m.id and status not in ('resolved','closed','rejected')
    and (responsible_party='driver' or (responsible_party='unknown' and incident_type in
     ('package_damaged','package_lost','delivery_failed','payment_issue','theft','accident','assault'))))
   and not exists(select from public.delivery_disputes where delivery_id=m.id and status not in ('resolved','closed','rejected')
    and (responsible_party='driver' or (responsible_party='unknown' and category in
     ('not_delivered','damaged','late','wrong_amount','driver_conduct'))))
   and not exists(select from public.delivery_returns where delivery_id=m.id and status<>'cancelled' and reason='transport_incident')
 )
$$;
create function public.trust_guard_driver_release() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.delivery_orders m join public.trust_order_terms c on c.order_id=m.order_id where m.id=new.delivery_id) then
  if tg_op='INSERT' or old.status<>'pending' or
   (old.driver_id,old.amount,old.currency,old.delivery_id,old.eligible_at) is distinct from
   (new.driver_id,new.amount,new.currency,new.delivery_id,new.eligible_at)
   or not public.trust_driver_due(new.delivery_id)
   then raise exception 'TRUST_DRIVER_REVIEW_OR_DELAY';end if;
 end if;
 return new;
end $$;
create trigger trust_release_driver_guard before insert or update of status on public.delivery_payouts
 for each row when(new.status='available') execute function public.trust_guard_driver_release();

create function public.trust_driver_batch(p_apply boolean default false) returns integer
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare x record; n integer:=0;
begin
 for x in select m.id from public.delivery_orders m join public.delivery_payouts p on m.id=p.delivery_id
  join public.trust_order_terms c on c.order_id=m.order_id
  where p.status='pending' and public.trust_driver_due(m.id)
  order by p.eligible_at,m.id limit 50 for update of m,p skip locked
 loop
  if p_apply then
   perform public.delivery_release_driver_earning(x.id,null,0,false,null);
  end if;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.trust_driver_due(uuid),public.trust_guard_driver_release(),public.trust_driver_batch(boolean) from public,anon,authenticated;
grant execute on function public.trust_driver_batch(boolean) to service_role;
commit;
