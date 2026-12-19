-- Pilote interne XOF. Aucun enrôlement avant validation explicite de la politique
-- et du parcours de règlement. Une ligne = une quantité entière achetée.
begin;
create table public.trust_release_rules(
 id uuid primary key default gen_random_uuid(),
 protection_min int not null check(protection_min between 1 and 1440),
 seller_min int not null check(seller_min between protection_min and 1440),
 driver_min int not null check(driver_min between 1 and 300),
 approved_by uuid not null, reviewed_by uuid not null check(approved_by<>reviewed_by),
 enabled boolean not null default false
);
create unique index trust_one_release on public.trust_release_rules(enabled) where enabled;
create table public.trust_order_terms(
 order_id uuid primary key references public.orders,
 rule_id uuid not null references public.trust_release_rules,
 protection_min int not null,seller_min int not null,driver_min int not null
);
create table public.trust_lines(
 item_id uuid primary key, original_item uuid not null references public.order_items,
 allocated boolean not null default false, discount bigint not null default 0 check(discount>=0),
 order_id uuid not null references public.trust_order_terms,
 seller_id uuid not null references public.seller_profiles,
 pending uuid not null references public.wallet_accounts,
 source bigint not null references public.ledger_entries,
 quantity integer not null check(quantity>0),
 gross bigint not null check(gross>0), net bigint not null check(net between 1 and gross),
 mission uuid references public.delivery_orders,
 delivered_at timestamptz,protected_until timestamptz,due_at timestamptz,confirmed_at timestamptz,
 dispute uuid references public.delivery_disputes, hold_tx uuid unique references public.ledger_transactions, resolution_tx uuid unique references public.ledger_transactions,
 release_tx uuid unique references public.ledger_transactions,
 check(hold_tx is null or release_tx is null)
);
create index trust_by_order on public.trust_lines(order_id,seller_id);
create index trust_by_dispute on public.trust_lines(dispute) where dispute is not null;
create index trust_by_account on public.trust_lines(pending) where release_tx is null;
create index trust_due on public.trust_lines(due_at,item_id) where hold_tx is null and release_tx is null;
create trigger trust_terms_locked before update or delete on public.trust_order_terms for each row execute function public.trust_protect();
alter table public.trust_release_rules enable row level security;
alter table public.trust_order_terms enable row level security;
alter table public.trust_lines enable row level security;
revoke all on public.trust_release_rules,public.trust_order_terms,public.trust_lines from public,anon,authenticated,service_role;
grant select on public.trust_release_rules,public.trust_order_terms,public.trust_lines to service_role;

create function public.trust_terms() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.trust_order_terms select new.id,id,protection_min,seller_min,driver_min from public.trust_release_rules where enabled;
 return new;
end $$;
create trigger trust_new_terms after insert on public.orders for each row execute function public.trust_terms();

-- Les répartitions complexes nécessitent la ventilation contractuelle de chaque
-- réduction et des frais. Ne jamais déduire ces paramètres depuis le client.
create function public.trust_fund_lines() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare t public.ledger_transactions; w public.wallets; total numeric; previous numeric:=0; part numeric; i public.order_items;
begin
 select * into strict t from public.ledger_transactions where id=new.transaction_id;
 if t.order_id is null or not exists(select from public.trust_order_terms where order_id=t.order_id) then return new;end if;
 if t.tx_type in ('sale_release','refund','dispute_hold','dispute_release') and t.idempotency_key not like 'TS-%'
 then raise exception 'USE_PROTECTED_LINES';end if;
 if t.idempotency_key='TS-BUY-'||t.order_id::text or t.tx_type<>'purchase' or new.direction<>'credit' then return new;end if;
 select b.* into w from public.wallet_accounts a join public.wallets b on b.id=a.wallet_id
 where a.id=new.account_id and b.wallet_type='seller' and a.kind='pending';
 if not found then return new;end if;
 select sum(total_price) into total from public.order_items where order_id=t.order_id;
 if t.currency<>'XOF' or total is distinct from t.amount or total<=0 or new.amount>total
  or (select count(distinct seller_id) from public.order_items where order_id=t.order_id)<>1
  or exists(select from public.order_items oi left join public.seller_profiles s on s.id=oi.seller_id
   where oi.order_id=t.order_id and (s.user_id is distinct from w.owner_id or oi.currency<>'XOF'
    or oi.total_price<>trunc(oi.total_price) or oi.total_price<=0))
 then raise exception 'ALLOCATION_REVIEW_REQUIRED';end if;
 for i in select * from public.order_items where order_id=t.order_id order by id for share loop
  part:=round(new.amount*(previous+i.total_price)/total)-round(new.amount*previous/total);
  insert into public.trust_lines(item_id,original_item,order_id,seller_id,pending,source,quantity,gross,net)
   values(i.id,i.id,t.order_id,i.seller_id,new.account_id,new.id,i.quantity,i.total_price,part);
  previous:=previous+i.total_price;
 end loop;
 if previous<>total then raise exception 'ALLOCATION_MISMATCH';end if;
 return new;
end $$;
create trigger trust_purchase_lines after insert on public.ledger_entries for each row execute function public.trust_fund_lines();

create function public.trust_delivery_clock() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.status='delivered' and new.delivered_at is not null then
  if not exists(select from public.trust_order_terms where order_id=new.order_id) then return new;end if;
  update public.trust_lines l set delivered_at=new.delivered_at,
    protected_until=new.delivered_at+make_interval(mins=>c.protection_min),
    due_at=new.delivered_at+make_interval(mins=>c.seller_min)
   from public.trust_order_terms c where l.order_id=new.order_id and c.order_id=l.order_id and l.seller_id=new.seller_id
   and l.mission=new.id and l.allocated and l.delivered_at is null;
  if found then return new;end if;
  -- Aucun lien historique ne permet d'affecter une ligne à deux expéditions.
  if exists(select from public.delivery_orders where order_id=new.order_id and id<>new.id)
    or new.product_amount is distinct from (select sum(gross) from public.trust_lines where order_id=new.order_id and seller_id=new.seller_id)
    then return new;end if;
  update public.trust_lines l set mission=new.id,delivered_at=new.delivered_at,
    protected_until=new.delivered_at+make_interval(mins=>c.protection_min),
    due_at=new.delivered_at+make_interval(mins=>c.seller_min)
   from public.trust_order_terms c where l.order_id=new.order_id and c.order_id=l.order_id and l.seller_id=new.seller_id and l.mission is null;
 end if;
 return new;
end $$;
create trigger trust_delivery_clock after update of status,delivered_at on public.delivery_orders
 for each row execute function public.trust_delivery_clock();

-- Aucune sortie d'un compte mutualisé ne peut entamer le minimum réservé.
create function public.trust_minimum() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare required numeric; a public.wallet_accounts;
begin
 select * into strict a from public.wallet_accounts where id=new.account_id;
 if a.kind='pending' then
  select sum(net) into required from public.trust_lines where pending=a.id and hold_tx is null and release_tx is null;
 elsif a.kind='dispute' then
  select sum(l.net) into required from public.trust_lines l join public.wallet_accounts p on p.id=l.pending
    where p.wallet_id=a.wallet_id and p.currency=a.currency and l.hold_tx is not null and l.resolution_tx is null;
 end if;
 if required>0 and public.wallet_account_balance(a.id)<required then raise exception 'PROTECTED_BALANCE';end if;
 return new;
end $$;
create constraint trigger trust_reserve_min after insert on public.ledger_entries deferrable initially deferred
 for each row when(new.direction='debit') execute function public.trust_minimum();

create function public.trust_move_line(p_item uuid,p_case uuid,p_actor uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.trust_lines; dest uuid; tx public.ledger_transactions; k text;
begin
 select * into strict l from public.trust_lines where item_id=p_item for update;
 if l.mission is null or not exists(select from public.delivery_orders m where m.id=l.mission
  and m.status='delivered' and m.order_id=l.order_id and m.seller_id=l.seller_id and m.delivered_at=l.delivered_at)
  then raise exception 'NOT_DELIVERED';end if;
 if p_case is not null then
  if not exists(select from public.delivery_disputes d join public.delivery_orders m on m.id=d.delivery_id
    where d.id=p_case and d.delivery_id=l.mission and d.opened_by=p_actor and m.buyer_id=p_actor and d.status='open')
   then raise exception 'CASE_MISMATCH';end if;
  if l.dispute=p_case then return l.hold_tx;end if;
  if l.hold_tx is not null or l.release_tx is not null or clock_timestamp()>=l.protected_until then raise exception 'NOT_ELIGIBLE';end if;
 else
  if l.release_tx is not null then return l.release_tx;end if;
  if l.hold_tx is not null or clock_timestamp()<l.due_at or clock_timestamp()<l.protected_until then raise exception 'NOT_DUE';end if;
 end if;
 select public.wallet_account(wallet_id,case when p_case is null then 'available' else 'dispute' end,'XOF')
  into strict dest from public.wallet_accounts where id=l.pending;
 k:='TS-'||case when p_case is null then 'REL-' else 'HOLD-' end||p_item::text;
 if exists(select from public.ledger_transactions where idempotency_key=k) then raise exception 'RECONCILE_FIRST';end if;
 tx:=public.ledger_post(k,case when p_case is null then 'sale_release' else 'dispute_hold' end,l.net,'XOF',
  'Ligne '||p_item::text,jsonb_build_array(
  jsonb_build_object('direction','debit','account_id',l.pending,'amount',l.net),
  jsonb_build_object('direction','credit','account_id',dest,'amount',l.net)),
  p_order_id=>l.order_id,p_dispute_id=>p_case,p_created_by=>p_actor);
 if p_case is null then update public.trust_lines set release_tx=tx.id where item_id=p_item;
 else update public.trust_lines set dispute=p_case,hold_tx=tx.id where item_id=p_item;end if;
 return tx.id;
end $$;
create function public.trust_claim(p_actor uuid,p_mission uuid,p_items uuid[],p_action text,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.delivery_orders; d uuid; item uuid; existing uuid;
begin
 select * into strict m from public.delivery_orders where id=p_mission and buyer_id=p_actor and status='delivered' for update;
 if coalesce(cardinality(p_items),0) not between 1 and 100 or
   (select count(*) from public.trust_lines where mission=p_mission and item_id=any(p_items))<>cardinality(p_items)
   then raise exception 'INVALID_ITEMS';end if;
 if p_action='confirm' then
  update public.trust_lines set confirmed_at=coalesce(confirmed_at,clock_timestamp()) where mission=p_mission and item_id=any(p_items) and hold_tx is null;
  if exists(select from public.trust_lines where item_id=any(p_items) and hold_tx is not null) then raise exception 'DISPUTED';end if;
  return null;
 end if;
 if p_action is distinct from 'claim' or coalesce(length(trim(p_reason)),0) not between 5 and 250 then raise exception 'REASON_REQUIRED';end if;
 select dispute into existing from public.trust_lines where item_id=any(p_items) and dispute is not null limit 1;
 if existing is not null and not exists(select from public.trust_lines where item_id=any(p_items) and dispute is distinct from existing)
 then return existing;end if;
 insert into public.delivery_disputes(delivery_id,opened_by,opener_role,category,subject,status)
 values(m.id,p_actor,'buyer','other',trim(p_reason),'open') returning id into d;
 for item in select unnest(p_items) order by 1 loop perform public.trust_move_line(item,d,p_actor);end loop;
 return d;
end $$;
create function public.trust_release_due(p_apply boolean default false)
returns int language plpgsql security definer set search_path=pg_catalog,public as $$
declare l record; n int:=0;
begin
 for l in select z.item_id from public.trust_lines z join public.delivery_orders m on m.id=z.mission
  where z.hold_tx is null and z.release_tx is null and m.status='delivered'
  and m.order_id=z.order_id and m.seller_id=z.seller_id and m.delivered_at=z.delivered_at
  and (z.allocated or not exists(select from public.delivery_orders other where other.order_id=m.order_id and other.id<>m.id))
  and exists(select from public.ledger_entries e join public.ledger_transactions t on e.transaction_id=t.id
    where e.id=z.source and t.order_id=z.order_id and t.status='posted' and t.tx_type='purchase')
  and z.due_at<=statement_timestamp() and z.protected_until<=statement_timestamp()
  -- Un dossier ouvert hors du parcours par article exige une instruction manuelle.
  and not exists(select from public.delivery_disputes d where d.delivery_id=m.id
    and d.status in ('open','investigating','awaiting_info')
    and not exists(select from public.trust_lines x where x.dispute=d.id))
  order by z.due_at,z.item_id limit 50 for update of m,z skip locked
 loop
  if p_apply then perform public.trust_move_line(l.item_id,null,null);end if;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.trust_terms(),public.trust_fund_lines(),public.trust_delivery_clock(),public.trust_minimum(),
 public.trust_move_line(uuid,uuid,uuid),public.trust_claim(uuid,uuid,uuid[],text,text),public.trust_release_due(boolean) from public,anon,authenticated;
grant execute on function public.trust_claim(uuid,uuid,uuid[],text,text),public.trust_release_due(boolean) to service_role;
commit;
