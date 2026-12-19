begin;
create table public.trust_execution(
 decision uuid primary key references public.trust_decisions, status text not null check(status in
 ('requested','reserved','submitted','failed','retry','confirmed','cancelled','active','restored','in_transit','received')),
 amount bigint not null default 0 check(amount>=0),fee bigint not null default 0 check(fee=0),
 seller_remaining bigint not null default 0 check(seller_remaining>=0),
 source uuid references public.ledger_transactions,reservation uuid unique references public.ledger_transactions,
 posting uuid unique references public.ledger_transactions, due_at timestamptz, updated_at timestamptz not null default clock_timestamp(),
 route text not null, revision int not null default 1, attempt int not null default 0
);
create table public.trust_transit(
 decision uuid primary key references public.trust_execution, original uuid not null references public.delivery_orders,
 item uuid not null references public.trust_lines, quantity int not null check(quantity>0),
 return_id uuid unique references public.delivery_returns, tracking text unique not null check(tracking ~ '^[A-Za-z0-9_./-]{5,100}$'),
 carrier text not null check(carrier in ('network','seller','external')),payer text not null check(payer in ('seller','platform','carrier')),
 destination text not null, dispatch uuid not null references public.trust_evidence,receipt uuid references public.trust_evidence check(receipt<>dispatch),
 condition text check(condition in ('intact','damaged','incomplete')),shipped_at timestamptz not null default clock_timestamp(),received_at timestamptz
);
alter table public.trust_transit enable row level security;
revoke all on public.trust_transit from public,anon,authenticated,service_role;
grant select on public.trust_transit to service_role;
create table public.trust_refund_dispatch(
 decision uuid references public.trust_execution, attempt int not null check(attempt>0), provider text not null,
 reference text not null, source uuid not null references public.ledger_transactions,buyer uuid not null,
 amount bigint not null check(amount>0),currency text not null check(currency='XOF'),
 transmitted_at timestamptz not null default clock_timestamp(), primary key(decision,attempt), unique(provider,reference),
 unique(decision,attempt,provider,reference)
);
alter table public.trust_refund_dispatch enable row level security;
revoke all on public.trust_refund_dispatch from public,anon,authenticated,service_role;
create function public.trust_authorize_dispatch() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare rec public.trust_execution;
begin
 select * into strict rec from public.trust_execution where decision=new.decision for update;
 if rec.status not in ('reserved','retry') or rec.route<>'original' or rec.source<>new.source or rec.amount<>new.amount or rec.attempt+1<>new.attempt
 or not exists(select from public.ledger_transactions where id=new.source and created_by=new.buyer)
 then raise exception 'DISPATCH_CONFLICT';end if;
 return new;
end $$;
revoke all on function public.trust_authorize_dispatch() from public,anon,authenticated;
create trigger trust_dispatch_verify before insert on public.trust_refund_dispatch for each row execute function public.trust_authorize_dispatch();
create trigger trust_dispatch_lock before update or delete on public.trust_refund_dispatch for each row execute function public.trust_protect();
create table public.trust_refund_proof(
 decision uuid references public.trust_execution, attempt int not null, provider text not null,
 reference text not null, source uuid not null references public.ledger_transactions, buyer uuid not null,
 amount bigint not null check(amount>0),currency text not null check(currency='XOF'), confirmed boolean not null,
 foreign key(decision,attempt,provider,reference) references public.trust_refund_dispatch(decision,attempt,provider,reference),
 verified_at timestamptz not null default clock_timestamp(), primary key(decision,attempt), unique(provider,reference)
);
alter table public.trust_execution enable row level security;
alter table public.trust_refund_proof enable row level security;
revoke all on public.trust_execution,public.trust_refund_proof from public,anon,authenticated,service_role;
grant select on public.trust_execution to service_role;
create trigger trust_refund_proof_lock before update or delete on public.trust_refund_proof for each row execute function public.trust_protect();

create function public.trust_instructed() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb; l public.trust_lines; seller_cut bigint;
begin
 if new.state='approved' and old.state='proposed' then
  select s.values_json into cfg from public.delivery_disputes d join public.delivery_orders m on m.id=d.delivery_id
   join public.trust_order_terms t on t.order_id=m.order_id join public.trust_settings s on s.id=t.configuration
   where d.id=new.dispute_id;
  if new.appeal_by<new.decided_at+make_interval(days=>coalesce((cfg->>'appeal')::int,1)) then raise exception 'APPEAL_PROTECTION';end if;
  if new.duration_days>coalesce((cfg->>'suspend')::int,365) then raise exception 'DURATION_REVIEW';end if;
  if new.outcome in ('release','refund') then
   select * into strict l from public.trust_lines where item_id=new.item_id and dispute=new.dispute_id and hold_tx is not null and resolution_tx is null for update;
   -- Évaluer la commande entière. La division en colis et les remboursements partiels ne réduisent pas le seuil.
   if coalesce((cfg->>'ownerReview')::int,0)>0 and not exists(
    select from public.orders o where o.id=l.order_id and
     (o.total_amount<(cfg->>'ownerReview')::int or exists(
      select from public.admins a where a.user_id=new.approver and a.is_active and a.level='owner'))
   ) then raise exception 'OWNER_REVIEW_REQUIRED';end if;
   if (new.outcome='release' and new.amount<>l.net) or (new.outcome='refund' and new.amount>l.gross) then raise exception 'INVALID_AMOUNT';end if;
   seller_cut:=case when new.outcome='refund' then round(new.amount::numeric*l.net/l.gross) else 0 end;
  end if;
  insert into public.trust_execution(decision,status,amount,seller_remaining,source,due_at,route)
   values(new.id,'requested',coalesce(new.amount,0),coalesce(l.net-seller_cut,0),
   (select transaction_id from public.ledger_entries where id=l.source),
   case when new.outcome='refund' then new.appeal_by+make_interval(hours=>least(nullif((cfg->>'refundEarlier')::int,0),coalesce((cfg->>'refund')::int,72)))
   when new.outcome in ('return','replace') then new.appeal_by+make_interval(days=>coalesce((cfg->>case when new.outcome='return' then 'returns' else 'replacement' end)::int,14))
   end,case when new.outcome='refund' then 'original' else new.outcome end);
 elsif new.state='overturned' and old.state='appealed' then
  update public.trust_execution set status='cancelled',updated_at=clock_timestamp(),revision=revision+1 where decision=new.id and status='requested';
 end if;
 return new;
end $$;
create trigger trust_prepare after update of state on public.trust_decisions for each row execute function public.trust_instructed();

create function public.trust_execute(p_actor uuid,p_decision uuid,p_action text,p_revision int,p_reason text,p_move jsonb default '{}')
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.trust_decisions; r public.trust_execution; l public.trust_lines; m public.delivery_orders; prior jsonb;
 actor public.admins; staff boolean; source uuid; dest uuid; platform uuid; reserve uuid; reversal bigint; tx public.ledger_transactions; entries jsonb;
 return_key uuid; packet public.trust_transit; proof public.trust_refund_proof; v_owner uuid;
begin
 if coalesce(length(btrim(p_reason)),0) not between 10 and 500 then raise exception 'REASON_REQUIRED';end if;
 select * into strict d from public.trust_decisions where id=p_decision for update;
 select * into strict r from public.trust_execution where decision=d.id for update;
 select b.* into strict m from public.delivery_orders b join public.delivery_disputes c on c.delivery_id=b.id where c.id=d.dispute_id;
 select user_id into strict v_owner from public.seller_profiles where id=m.seller_id;
 select * into strict actor from public.admins where user_id=p_actor and is_active for share;
 if p_actor in (m.buyer_id,v_owner,d.proposer) or exists(select from public.delivery_drivers where id=m.driver_id and user_id=p_actor)
 or not exists(select from public.trust_active_members where user_id=p_actor and dispute_id=d.dispute_id and role='mediator')
 or not (actor.level='owner' or (case when d.amount is null then 'trust.supervise' else 'trust.finance' end)=any(actor.permissions))
 or d.state not in ('approved','upheld') or d.appeal_by>clock_timestamp() or r.revision is distinct from p_revision
 then raise exception 'INDEPENDENT_REVIEW_REQUIRED';end if;
 prior:=to_jsonb(r);
 if d.outcome in ('refund','release') then
  select * into strict l from public.trust_lines where item_id=d.item_id and dispute=d.dispute_id and mission=m.id for update;
  if not exists(select from public.ledger_transactions t join public.ledger_entries e on e.transaction_id=t.id
    where e.id=l.source and e.account_id=l.pending and e.direction='credit' and t.id=r.source and t.status='posted'
     and t.order_id=l.order_id and t.created_by=m.buyer_id and t.currency='XOF' and t.tx_type='purchase')
   then raise exception 'UNFUNDED';end if;
  platform:=(public.wallet_for_user(null,'platform','XOF')).id;
  reserve:=public.wallet_account(platform,'reserve','XOF');
  if p_action='reserve' and r.status='requested' and l.hold_tx is not null and l.resolution_tx is null then
   select public.wallet_account(a.wallet_id,'available','XOF'),public.wallet_account(a.wallet_id,'dispute','XOF')
    into strict dest,source from public.wallet_accounts a join public.wallets w on w.id=a.wallet_id where a.id=l.pending and w.owner_id=v_owner;
   if r.seller_remaining>l.net or not exists(select from public.ledger_entries where transaction_id=l.hold_tx and amount=l.net and account_id=source and direction='credit')
     then raise exception 'INVALID_HOLD';end if;
   entries:=jsonb_build_array(jsonb_build_object('account_id',source,'direction','debit','amount',l.net));
   if r.seller_remaining>0 then entries:=entries||jsonb_build_object('account_id',dest,'direction','credit','amount',r.seller_remaining);end if;
   if d.outcome='refund' then
    reversal:=d.amount+r.seller_remaining-l.net;
    if reversal not between 0 and l.gross-l.net then raise exception 'FEE_MISMATCH';end if;
    if reversal>0 then
     if not exists(select from public.ledger_entries e join public.wallet_accounts a on a.id=e.account_id where e.transaction_id=r.source
       and a.wallet_id=platform and a.kind='fee' and e.direction='credit' and e.amount>=reversal)
      then raise exception 'FEE_ORIGIN';end if;
     perform from public.wallet_accounts where wallet_id=platform and kind='fee' for update;
     if public.wallet_account_balance(public.wallet_account(platform,'fee','XOF'))<reversal then raise exception 'FEE_SHORTAGE';end if;
     entries:=entries||jsonb_build_object('account_id',public.wallet_account(platform,'fee','XOF'),'direction','debit','amount',reversal);
    end if;
    entries:=entries||jsonb_build_object('account_id',reserve,'direction','credit','amount',d.amount);
   end if;
   tx:=public.ledger_post('TS-DEC-'||d.id::text,case when d.outcome='refund' then 'refund_reserve' else 'dispute_release' end,d.amount,'XOF',
    'Décision motivée',entries,p_order_id=>l.order_id,p_dispute_id=>d.dispute_id,p_created_by=>p_actor);
   update public.trust_lines set resolution_tx=tx.id where item_id=l.item_id;
   r.reservation:=tx.id;r.status:=case when d.outcome='release' then 'confirmed' else 'reserved' end;
  elsif p_action='restore_original' and d.outcome='refund' and r.status='reserved' and r.attempt=0 then
   if exists(select from public.trust_refund_dispatch where decision=d.id) then raise exception 'RECONCILE_FIRST';end if;
   select e.account_id into strict dest from public.ledger_entries e join public.wallet_accounts a on e.account_id=a.id
    join public.wallets w on w.id=a.wallet_id join public.orders o on o.wallet_transaction_id=e.transaction_id
    where e.transaction_id=r.source and e.direction='debit' and a.kind='available' and w.wallet_type='customer'
    and w.owner_id=m.buyer_id and w.status='active' and w.currency='XOF' and o.payment_method='wallet' and o.id=l.order_id
    and e.amount=o.total_amount and e.amount>=d.amount for update of a;
   tx:=public.ledger_post('TS-REFUND-'||d.id::text,'refund',d.amount,'XOF','Restitution au compte débité',
    jsonb_build_array(jsonb_build_object('account_id',reserve,'direction','debit','amount',d.amount),
      jsonb_build_object('account_id',dest,'direction','credit','amount',d.amount)),
    p_order_id=>l.order_id,p_dispute_id=>d.dispute_id,p_created_by=>p_actor);
   r.posting:=tx.id;r.status:='confirmed';
  elsif p_action='submit' and d.outcome='refund' and r.status in ('reserved','retry') then
   if not exists(select from public.trust_refund_dispatch where decision=d.id and attempt=r.attempt+1 and buyer=m.buyer_id
      and trust_refund_dispatch.source=r.source and amount=d.amount and currency='XOF' and transmitted_at<=clock_timestamp()) then raise exception 'RECEIPT_REQUIRED';end if;
   r.attempt:=r.attempt+1;r.status:='submitted';
  elsif p_action='retry' and r.status='failed' and d.outcome='refund' then
   r.status:='retry';
  elsif p_action='reconcile' and d.outcome='refund' and r.status='submitted' then
   select * into strict proof from public.trust_refund_proof where decision=d.id and attempt=r.attempt and buyer=m.buyer_id
     and trust_refund_proof.source=r.source and amount=d.amount and currency='XOF' and verified_at<=clock_timestamp();
   if proof.confirmed then
    dest:=public.wallet_account(platform,'external','XOF');
    tx:=public.ledger_post('TS-REFUND-'||d.id::text,'refund',d.amount,'XOF','Confirmation du règlement d’origine',
     jsonb_build_array(jsonb_build_object('account_id',reserve,'direction','debit','amount',d.amount),
      jsonb_build_object('account_id',dest,'direction','credit','amount',d.amount)),
      p_order_id=>l.order_id,p_dispute_id=>d.dispute_id,p_created_by=>p_actor);
    r.posting:=tx.id;r.status:='confirmed';
   else r.status:='failed';end if;
  else raise exception 'INVALID_FINANCIAL_TRANSITION';end if;
 elsif d.outcome in ('return','replace') then
  if p_action in ('ship','receive') and not exists(select from public.trust_evidence e join public.trust_active_members a on a.thread=e.thread
    where e.id=(p_move->>'proof')::uuid and a.dispute_id=d.dispute_id and a.user_id=p_actor and e.created_at>=a.joined_at
      and exists(select from public.trust_audit t where t.actor=p_actor and t.action='evidence.view' and t.after_state->>'id'=e.id::text))
   then raise exception 'TRANSPORT_PROOF_REQUIRED';end if;
  if r.status='requested' and p_action='ship' then
   select * into strict l from public.trust_lines where item_id=d.item_id and dispute=d.dispute_id and mission=m.id for update;
   if l.resolution_tx is not null or not exists(select from public.trust_claim_receipts b cross join lateral jsonb_to_recordset(b.selection) selected(id uuid,qty int)
    where b.dispute=d.dispute_id and selected.id=l.item_id and selected.qty=(p_move->>'quantity')::int and selected.qty<=l.quantity)
    or exists(select from public.trust_transit t join public.trust_decisions z on z.id=t.decision where t.item=l.item_id and z.outcome=d.outcome)
    then raise exception 'TRANSPORT_SCOPE';end if;
   if d.outcome='return' then
    insert into public.delivery_returns(delivery_id,reason,status,created_by) values(m.id,'other','return_in_transit',p_actor) returning id into return_key;
   end if;
   insert into public.trust_transit(decision,original,item,quantity,return_id,tracking,carrier,payer,destination,dispatch)
    values(d.id,m.id,l.item_id,(p_move->>'quantity')::int,return_key,p_move->>'tracking',p_move->>'carrier',p_move->>'payer',
      case when d.outcome='return' then m.pickup_address else m.dropoff_address end,(p_move->>'proof')::uuid);
   r.status:='in_transit';
  elsif r.status='in_transit' and p_action='receive' then
   if nullif(p_move->>'condition','') is null then raise exception 'CONDITION_REQUIRED';end if;
   update public.trust_transit set receipt=(p_move->>'proof')::uuid,condition=p_move->>'condition',received_at=clock_timestamp()
     where decision=d.id returning * into strict packet;
   if packet.return_id is not null then
    update public.delivery_returns set status='returned_to_seller',closed_at=clock_timestamp() where id=packet.return_id and status='return_in_transit';
    if not found then raise exception 'TRANSPORT_CHANGED';end if;
   end if;
   r.status:='received';
  elsif r.status='received' and p_action='finish' then r.status:='confirmed';
  else raise exception 'INVALID_RETURN';end if;
 else
  if p_action='apply' and r.status='requested' then
   r.status:='active';r.due_at:=clock_timestamp()+make_interval(days=>d.duration_days);
  elsif p_action='restore' and r.status='active' then r.status:='restored';
  else raise exception 'INVALID_MEASURE';end if;
 end if;
 update public.trust_execution set status=r.status,updated_at=clock_timestamp(),due_at=r.due_at,
  attempt=r.attempt,reservation=r.reservation,posting=r.posting,revision=revision+1 where decision=d.id returning * into r;
 insert into public.trust_audit(actor,action,before_state,after_state)
 values(p_actor,'execution.'||p_action,prior,to_jsonb(r)||jsonb_build_object('reason',p_reason,'case',d.dispute_id));
 return r.status;
end $$;
revoke all on function public.trust_instructed(),public.trust_execute(uuid,uuid,text,int,text,jsonb) from public,anon,authenticated;
grant execute on function public.trust_execute(uuid,uuid,text,int,text,jsonb) to service_role;
create function public.trust_refund_floor() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select from public.wallet_accounts a join public.wallets w on a.wallet_id=w.id
  where a.id=new.account_id and a.kind='reserve' and a.currency='XOF' and w.wallet_type='platform' for update of a)
  and public.wallet_account_balance(new.account_id)<(select coalesce(sum(amount),0) from public.trust_execution
   where status in ('reserved','submitted','failed','retry') and route='original')
 then raise exception 'REFUND_RESERVED';end if;
 return new;
end $$;
revoke all on function public.trust_refund_floor() from public,anon,authenticated;
create constraint trigger trust_refund_minimum after insert on public.ledger_entries deferrable initially deferred
 for each row when(new.direction='debit') execute function public.trust_refund_floor();
commit;
