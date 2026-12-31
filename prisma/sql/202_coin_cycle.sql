-- Après 200 et 201. Aucune activation ou modification des budgets existants.
begin;
alter table public.ibx_coin_authority add column if not exists zone text not null default 'UTC',
 add column if not exists paused boolean not null default false;
alter table public.ibx_coin_ledger add column if not exists cycle_day smallint check(cycle_day between 1 and 7);
create index if not exists ibx_coin_recent on public.ibx_coin_ledger(buyer,created_at desc);
create or replace function public.ibx_cycle(actor uuid) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare r ibx_coin_authority; d date; k integer; taken boolean; n bigint;
begin
 select * into strict r from ibx_coin_authority;
 d:=(now() at time zone r.zone)::date;
 select coalesce(cycle_day,1) into k from ibx_coin_ledger where buyer=actor and reason='daily' and ref=d::text;
 taken:=found;
 if not taken then
  select coalesce(cycle_day,1)%7+1 into k from ibx_coin_ledger where buyer=actor and reason='daily' and ref=(d-1)::text;
  k:=coalesce(k,1);
 end if;
 n:=ibx_coin_balance(actor);
 return jsonb_build_object('claimed',taken,'day',k-1,'streak',case when taken then k else k-1 end,
 'today',d,'zone',r.zone,'nextDate',d+case when taken then 1 else 0 end,'balance',n,
 'available',case when r.approved and not r.paused and not taken and r.week[k]>0 and r.maximum is not null and r.issued_limit is not null and r.expiry is not null then greatest(0,least(r.week[k],r.maximum-n,r.issued_limit)) else 0 end);
end $$;
create or replace function public.ibx_daily(actor uuid) returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare r ibx_coin_authority; c jsonb; earned bigint;
begin
 select * into strict r from ibx_coin_authority where approved and not paused for update;
 c:=ibx_cycle(actor);
 if (c->>'claimed')::boolean then
  return (select amount from ibx_coin_ledger where buyer=actor and reason='daily' and ref=c->>'today');
 end if;
 earned:=(c->>'available')::bigint;
 if earned is null or earned<=0 then raise exception 'CLOSED'; end if;
 insert into ibx_coin_ledger(buyer,amount,reason,ref,expires,cycle_day)
 values(actor,earned,'daily',c->>'today',now()+make_interval(days=>r.expiry),(c->>'day')::int+1);
 update ibx_coin_authority set issued_limit=issued_limit-earned;
 return earned;
end $$;
create or replace function public.ibx_claim_cycle(actor uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare earned bigint;
begin
 earned:=ibx_daily(actor);
 return ibx_cycle(actor)||jsonb_build_object('earned',earned);
end $$;
create or replace function public.ibx_coin_summary() returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select (select to_jsonb(a) from ibx_coin_authority a) ||
 (select jsonb_build_object('participants',count(distinct buyer) filter(where reason='daily'),'distributed',coalesce(sum(amount) filter(where reason='daily'),0),
 'expired',coalesce(sum(amount) filter(where expires<=now()),0)) from ibx_coin_ledger) ||
 (select jsonb_build_object('usedCoins',coalesce(sum(coins-returned),0),
 'platform',coalesce(sum(platform-floor(platform::numeric*returned/coins)),0),
 'seller',coalesce(sum(rebate-platform-floor((rebate-platform)::numeric*returned/coins)),0)) from ibx_coin_holds where status='spent')
$$;
revoke all on function ibx_claim_cycle(uuid),ibx_cycle(uuid),ibx_daily(uuid),ibx_coin_summary() from public,anon,authenticated;
grant execute on function ibx_claim_cycle(uuid),ibx_cycle(uuid),ibx_daily(uuid),ibx_coin_summary() to service_role;
commit;
