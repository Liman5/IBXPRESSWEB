-- COD historique porté par la commande. Ne jamais attribuer un montant global
-- à un livreur si plusieurs expéditions prétendent à ce montant.
begin;
create table public.trust_cash_receipts(
 delivery_id uuid primary key references public.delivery_orders,
 order_id uuid not null unique references public.orders,
 driver_id uuid not null references public.delivery_drivers,
 receipt uuid not null default gen_random_uuid() unique,
 gross bigint not null check(gross>0), commission bigint not null check(commission>=0),
 net bigint not null check(net>=0), collected_at timestamptz not null,
 check(gross=net+commission)
);
create index trust_cash_driver on public.trust_cash_receipts(driver_id,collected_at desc);
create table public.trust_cash_limits(
 level integer primary key check(level between 1 and 5),
 ceiling bigint not null check(ceiling>0)
);
-- Vide jusqu'à validation des niveaux, du parcours de règlement et du prestataire.
create table public.trust_cash_settlements(
 transaction_id uuid primary key references public.payment_transactions,
 driver_id uuid not null references public.delivery_drivers,
 amount bigint not null check(amount>0),
 confirmed_at timestamptz not null default clock_timestamp()
);
create index trust_settlements_driver on public.trust_cash_settlements(driver_id);
alter table public.trust_cash_receipts enable row level security;
alter table public.trust_cash_limits enable row level security;
alter table public.trust_cash_settlements enable row level security;
revoke all on public.trust_cash_receipts, public.trust_cash_limits, public.trust_cash_settlements from public,anon,authenticated,service_role;
grant select on public.trust_cash_receipts, public.trust_cash_limits, public.trust_cash_settlements to service_role;
create trigger trust_receipt_history before update or delete on public.trust_cash_receipts for each row execute function public.trust_protect();
create trigger trust_settlement_history before update or delete on public.trust_cash_settlements for each row execute function public.trust_protect();

create function public.trust_cash_collect() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders;
begin
 if new.payment_status is distinct from 'cod_collected' or old.payment_status='cod_collected' then return new;end if;
 if not exists(select from public.delivery_orders where order_id=new.id and mode='ibxpress_driver') then return new;end if;
 select * into strict m from public.delivery_orders where order_id=new.id and status not in ('cancelled','failed','returned_to_seller') for update;
 if m.mode<>'ibxpress_driver' or m.status not in ('driver_arrived_delivery','delivery_verification')
  or old.payment_status is distinct from 'cod_pending' or new.currency is distinct from 'XOF' or m.currency is distinct from 'XOF'
  or new.cod_amount is distinct from old.cod_expected_amount or new.cod_amount is distinct from m.delivery_fee
  or new.cod_amount<>trunc(new.cod_amount) or m.platform_fee<>trunc(m.platform_fee) or m.driver_amount<>trunc(m.driver_amount)
  or not exists(select from public.delivery_drivers where id=m.driver_id and user_id=new.cod_collected_by)
 then raise exception 'CASH_REVIEW_REQUIRED';end if;
 perform from public.delivery_drivers where id=m.driver_id for update;
 insert into public.trust_cash_receipts(delivery_id,order_id,driver_id,gross,commission,net,collected_at)
 values(m.id,new.id,m.driver_id,new.cod_amount,m.platform_fee,m.driver_amount,new.cod_collected_at);
 return new;
end $$;
create trigger trust_capture_cash after update of payment_status on public.orders for each row execute function public.trust_cash_collect();

-- Protection aussi lors des reprises par un autre chemin serveur.
create function public.trust_no_cash_credit() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.delivery_orders m join public.orders o on o.id=m.order_id where m.id=new.delivery_id
   and (o.payment_method='cash_on_delivery' or o.payment_status in ('cod_pending','cod_collected')
     or o.cod_expected_amount>0 or exists(select from public.trust_cash_receipts r where r.delivery_id=m.id)))
 then raise exception 'CASH_NOT_DIGITAL';end if;
 return new;
end $$;
create trigger trust_payout_source before insert or update of status on public.delivery_payouts
 for each row when(new.status in ('pending','available')) execute function public.trust_no_cash_credit();

create function public.trust_cash_exposure(p_driver uuid)
returns table(due bigint,committed bigint,ceiling bigint) language sql stable set search_path=pg_catalog,public as $$
 select
 (coalesce((select sum(r.commission) from public.trust_cash_receipts r where r.driver_id=d.id),0)
 -coalesce((select sum(s.amount) from public.trust_cash_settlements s where s.driver_id=d.id),0))::bigint,
 coalesce((select sum(m.platform_fee) from public.delivery_orders m join public.orders o on o.id=m.order_id
 where m.driver_id=d.id and m.mode='ibxpress_driver' and (o.payment_method='cash_on_delivery' or o.cod_expected_amount>0)
 and m.status not in ('delivered','failed','cancelled','returned_to_seller')
 and not exists(select from public.trust_cash_receipts r where r.delivery_id=m.id)),0)::bigint,l.ceiling
 from public.delivery_drivers d left join public.trust_cash_limits l on l.level=d.level where d.id=p_driver
$$;
create function public.trust_guard_mission() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare exposure record; extra numeric:=0;
begin
 if new.driver_id is null then return new;end if;
 if tg_table_name='delivery_orders' then
  if new.mode<>'ibxpress_driver' or (tg_op='UPDATE' and old.driver_id=new.driver_id) then return new;end if;
  if exists(select from public.orders where id=new.order_id and (payment_method='cash_on_delivery' or cod_expected_amount>0)) then
   extra:=new.platform_fee;
  end if;
 elsif new.state<>'pending' then return new;end if;
 perform from public.delivery_drivers where id=new.driver_id for update;
 select * into strict exposure from public.trust_cash_exposure(new.driver_id);
 if exposure.ceiling is not null and (exposure.due<0 or extra is null or extra<>trunc(extra)
   or exposure.due+exposure.committed>=exposure.ceiling
   or exposure.due+exposure.committed+extra>exposure.ceiling) then raise exception 'COMMISSION_LIMIT';end if;
 return new;
end $$;
create trigger trust_assign_limit before insert or update of driver_id on public.delivery_orders for each row execute function public.trust_guard_mission();
create trigger trust_direct_limit before insert or update on public.delivery_direct for each row execute function public.trust_guard_mission();
revoke all on function public.trust_cash_collect(),public.trust_guard_mission(),public.trust_no_cash_credit(),public.trust_cash_exposure(uuid) from public,anon,authenticated;
grant execute on function public.trust_cash_exposure(uuid) to service_role;
commit;
