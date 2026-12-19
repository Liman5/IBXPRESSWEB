-- À éprouver sur un clone. Aucune reprise de soldes historiques.
begin;
-- Les clients du site et d'Expo passent par le serveur. Traiter aussi les surcharges.
do $$
declare fn regprocedure;
begin
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f'
 and (p.proname like 'wallet\_%' escape '\' or p.proname='ledger_post')
 loop
  execute format('revoke all on function %s from public,anon,authenticated',fn);
  execute format('grant execute on function %s to service_role',fn);
 end loop;
end $$;
revoke insert,update,delete,truncate on public.wallets,public.wallet_accounts,public.ledger_entries,
 public.ledger_transactions,public.wallet_audit_log,public.payment_transactions,public.payment_intents,
 public.payment_webhooks from public,anon,authenticated;

-- Verrou commun aux débits de tous les chemins. La mise à jour sans changement
-- force aussi un conflit de sérialisation en isolation REPEATABLE READ.
create function public.trust_check_entry() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare cur text; customer boolean;
begin
 select a.currency,w.owner_id is not null into strict cur,customer
 from public.wallet_accounts a join public.wallets w on w.id=a.wallet_id where a.id=new.account_id;
 if cur='XOF' and (new.amount<>trunc(new.amount) or new.amount::text='NaN') then raise exception 'XOF_INTEGER_REQUIRED'; end if;
 if not exists(select from public.ledger_transactions t where t.id=new.transaction_id and t.currency=cur
  and (cur<>'XOF' or (t.amount=trunc(t.amount) and t.amount::text<>'NaN'))) then raise exception 'INVALID_TRANSACTION';end if;
 if customer and new.direction='debit' then
  update public.wallet_accounts set kind=kind where id=new.account_id;
  if public.wallet_account_balance(new.account_id)<new.amount then raise exception 'INSUFFICIENT_FUNDS';end if;
 end if;
 return new;
end $$;
create trigger trust_ledger_guard before insert on public.ledger_entries for each row execute function public.trust_check_entry();

create function public.trust_verified_topup(p_provider text,p_reference text,p_event text,p_amount bigint,
 p_user uuid,p_intent uuid,p_digest text) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare i public.payment_intents; tx public.ledger_transactions; k text;
begin
 if p_provider is null or p_provider not in ('paystack','flutterwave') or p_amount is null or p_amount<=0
  or coalesce(p_event,'') !~ '^[0-9]{1,20}$' or coalesce(p_digest,'') !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_EVENT';end if;
 select * into strict i from public.payment_intents where id=p_intent for update;
 if (i.provider,i.reference,i.purpose,i.user_id,i.currency,i.amount) is distinct from
  (p_provider,p_reference,'wallet_topup'::text,p_user,'XOF'::text,p_amount::numeric)
  or (i.provider_ref is not null and i.provider_ref<>p_reference) then raise exception 'INTENT_MISMATCH';end if;
 if i.status='succeeded' then return false;end if;
 if i.status<>'pending' or i.expires_at<=clock_timestamp() then raise exception 'INTENT_NOT_PENDING';end if;
 k:=p_provider||':'||p_reference;
 if exists(select from public.ledger_transactions where idempotency_key=k) or
    exists(select from public.payment_transactions where intent_id=i.id) then raise exception 'RECONCILE_FIRST';end if;
 insert into public.payment_webhooks(provider,event_id,event_type,signature_valid,payload,processed,process_result,processed_at)
 values(p_provider,p_event,'verified_topup',true,jsonb_build_object('sha256',p_digest),true,'credited',clock_timestamp());
 insert into public.payment_transactions(intent_id,provider,provider_reference,amount,currency,status)
 values(i.id,p_provider,p_reference,i.amount,i.currency,'succeeded');
 tx:=public.wallet_deposit_topup(i.user_id,i.amount,k,p_provider,p_reference,i.currency);
 if tx.id is null or tx.created_by is distinct from p_user or tx.amount<>i.amount or tx.tx_type<>'deposit'
  then raise exception 'LEDGER_MISMATCH';end if;
 update public.payment_intents set status='succeeded',provider_ref=p_reference where id=i.id;
 insert into public.wallet_audit_log(actor_id,action,entity_type,entity_id,details)
 values(p_user,'wallet.topup','payment_intent',i.id::text,jsonb_build_object('ledger',tx.id,'provider',p_provider,'amount',i.amount));
 return true;
end $$;
revoke all on function public.trust_check_entry(),public.trust_verified_topup(text,text,text,bigint,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.trust_verified_topup(text,text,text,bigint,uuid,uuid,text) to service_role;
commit;
