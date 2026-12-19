begin;
alter table public.trust_acceptances drop constraint trust_acceptances_context_check;
alter table public.trust_acceptances add constraint trust_acceptances_context_check check(context in ('web','mobile','checkout','mission','registration','wallet','withdrawal','order','payment','delivery','dispute','kyc','ads','chat','live','ai'));
create table public.trust_contexts(
 user_id uuid not null,version_id uuid not null,context text not null check(context in ('web','mobile','checkout','mission','registration','wallet','withdrawal','order','payment','delivery','dispute','kyc','ads','chat','live','ai')),
 accepted_at timestamptz not null default clock_timestamp(),primary key(user_id,version_id,context),
 foreign key(user_id,version_id) references public.trust_acceptances(user_id,version_id)
);
insert into public.trust_contexts(user_id,version_id,context,accepted_at) select user_id,version_id,context,accepted_at from public.trust_acceptances;
alter table public.trust_contexts enable row level security;
revoke all on public.trust_contexts from public,anon,authenticated,service_role;
grant select on public.trust_contexts to service_role;
create trigger trust_context_lock before update or delete on public.trust_contexts for each row execute function public.trust_protect();
create or replace function public.trust_accept(p_actor uuid,p_id uuid,p_hash text,p_context text) returns timestamptz
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare result timestamptz;
begin
 perform from public.trust_operator where singleton for share;
 if not exists(select from public.trust_current where id=p_id and fingerprint=p_hash and acceptance) then raise exception 'not current';end if;
 insert into public.trust_acceptances(user_id,version_id,fingerprint,context) values(p_actor,p_id,p_hash,p_context) on conflict do nothing;
 insert into public.trust_contexts(user_id,version_id,context) values(p_actor,p_id,p_context) on conflict do nothing;
 select accepted_at into strict result from public.trust_contexts where user_id=p_actor and version_id=p_id and context=p_context;
 return result;
end $$;
create function public.trust_require_terms(p_actor uuid,p_feature text,p_role text) returns void
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select from public.trust_config where values_json->>'requireTerms'='1') then return;end if;
 if exists(select from public.trust_current v where v.acceptance and v.features && array['all',p_feature]
   and v.audience && array['all',p_role] and not exists(select from public.trust_acceptances a where a.user_id=p_actor and a.version_id=v.id and a.fingerprint=v.fingerprint))
 then raise exception 'TERMS_REQUIRED';end if;
end $$;
create function public.trust_terms_gate() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_table_name='orders' then perform public.trust_require_terms(new.user_id,'order','buyer');
 elsif tg_table_name='wallet_withdrawals' then perform public.trust_require_terms(new.requested_by,'withdrawal',
  case when exists(select from public.wallets where id=new.wallet_id and wallet_type='courier') then 'driver' else 'seller' end);
 elsif tg_table_name='delivery_orders' and new.status='driver_accepted' and new.driver_id is not null then
  perform public.trust_require_terms((select user_id from public.delivery_drivers where id=new.driver_id),'delivery','driver');
 end if;
 return new;
end $$;
create trigger trust_checkout_terms before insert on public.orders for each row execute function public.trust_terms_gate();
create trigger trust_withdrawal_terms before insert on public.wallet_withdrawals for each row execute function public.trust_terms_gate();
create trigger trust_mission_terms before insert or update of status,driver_id on public.delivery_orders for each row execute function public.trust_terms_gate();
revoke all on function public.trust_require_terms(uuid,text,text),public.trust_terms_gate() from public,anon,authenticated,service_role;
commit;
