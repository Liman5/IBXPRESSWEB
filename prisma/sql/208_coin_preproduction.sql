-- 208: Persistent per-account coin collection before production.
-- Existing settings and real-money ledger/authority remain untouched.
begin;
create table if not exists public.ibx_preprod_coin_claims (
  buyer uuid not null references public.profiles(id) on delete cascade,
  claim_date date not null,
  cycle_day smallint not null check (cycle_day between 1 and 7),
  amount bigint not null check (amount between 1 and 100000),
  created_at timestamptz not null,
  expires timestamptz not null check (expires > created_at),
  primary key (buyer,claim_date),
  check (claim_date = (created_at at time zone 'UTC')::date)
);
create index if not exists ibx_preprod_coin_expiry on public.ibx_preprod_coin_claims(buyer,expires);
alter table public.ibx_preprod_coin_claims enable row level security;
revoke all on public.ibx_preprod_coin_claims from public,anon,authenticated,service_role;
grant select on public.ibx_preprod_coin_claims to service_role;

-- Preserve valid, previously recorded non-cash daily claims from the old
-- single-account mode. Never rewrite or remove the original record.
do $$
declare legacy jsonb; entry jsonb; uid uuid;
begin
  select payload->'_coinDemo' into legacy from public.ibx_benefit_settings where kind='settings';
  if jsonb_typeof(legacy) is distinct from 'object'
     or jsonb_typeof(legacy->'claims') is distinct from 'array' then return; end if;
  begin
    uid := (legacy->>'owner')::uuid;
  exception when invalid_text_representation then return;
  end;
  if uid is null or not exists(select 1 from public.profiles where id=uid) then return; end if;
  for entry in select value from jsonb_array_elements(legacy->'claims') loop
    begin
      insert into public.ibx_preprod_coin_claims(buyer,claim_date,cycle_day,amount,created_at,expires)
      values(uid,(entry->>'id')::date,coalesce((entry->>'day')::smallint,0)+1,
        (entry->>'amount')::bigint,(entry->>'created_at')::timestamptz,(entry->>'expires')::timestamptz)
      on conflict (buyer,claim_date) do nothing;
    exception when data_exception or integrity_constraint_violation then
      raise warning 'Skipped invalid legacy non-cash claim';
    end;
  end loop;
end $$;

create or replace function public.ibx_preprod_coin_state(actor uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare
  rules jsonb; enabled boolean:=false; eligible boolean; valid_rules boolean:=false;
  rewards integer[]:='{}'; max_balance bigint; expiry_days integer;
  day_utc date:=(now() at time zone 'UTC')::date;
  slot integer:=1; taken boolean:=false; balance bigint:=0; available bigint:=0;
  history jsonb; missions jsonb; n integer;
begin
  select payload into rules from public.ibx_benefit_settings where kind='settings';
  -- Do not trust a surviving profile or previously issued bearer after a ban,
  -- account deletion or anonymous Auth session. Shop bans remain shop-only.
  eligible:=exists(select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=actor
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity'::timestamptz)<=now()
      and (to_jsonb(u)->>'deleted_at') is null
      and not coalesce((to_jsonb(u)->>'is_anonymous')::boolean,false));
  enabled:=coalesce(rules->'_coinDemo'->'enabled'='true'::jsonb,false) and eligible;
  if coalesce(rules->>'week','') ~ '^[0-9]{1,6}(,[0-9]{1,6}){6}$'
     and coalesce(rules->>'maximum','') ~ '^[0-9]{1,9}$'
     and coalesce(rules->>'expiry','') ~ '^[0-9]{1,3}$' then
    rewards:=string_to_array(rules->>'week',',')::integer[];
    max_balance:=(rules->>'maximum')::bigint;
    expiry_days:=(rules->>'expiry')::integer;
    valid_rules:=max_balance between 1 and 100000000 and expiry_days between 1 and 365
      and 100000>=all(rewards) and 0<=all(rewards) and 0<any(rewards);
  end if;
  enabled:=enabled and valid_rules;
  if not eligible then
    return jsonb_build_object('active',false,'testMode',true,'preproduction',true,'claimed',false,
      'canClaim',false,'balance',0,'history','[]'::jsonb,'goods','[]'::jsonb);
  end if;
  select cycle_day into slot from public.ibx_preprod_coin_claims
    where buyer=actor and claim_date=day_utc;
  taken:=found;
  if not taken then
    select cycle_day%7+1 into slot from public.ibx_preprod_coin_claims
      where buyer=actor and claim_date=day_utc-1;
    slot:=coalesce(slot,1);
  end if;
  select coalesce(sum(amount),0) into balance from public.ibx_preprod_coin_claims
    where buyer=actor and expires>now();
  if enabled and not taken then
    available:=greatest(0,least(rewards[slot],max_balance-balance));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',h.claim_date,'amount',h.amount,
    'day',h.cycle_day-1,'created_at',h.created_at,'expires',h.expires,'reason','daily','ref',h.claim_date)
    order by h.claim_date desc),'[]'::jsonb) into history
  from (select * from public.ibx_preprod_coin_claims where buyer=actor order by claim_date desc limit 100) h;
  select coalesce(jsonb_agg(m),'[]'::jsonb) into missions
    from regexp_split_to_table(coalesce(rules->>'missions',''),E'\n') m where length(trim(m))>0;
  return jsonb_build_object('active',enabled,'testMode',true,'preproduction',true,'zone','UTC',
    'today',day_utc,'nextDate',day_utc+1,'available',available,'streak',case when taken then slot else slot-1 end,
    'claimed',taken,'canClaim',enabled and not taken and available>0,'day',slot-1,
    'week',case when valid_rules then to_jsonb(rewards) else '[]'::jsonb end,
    'expiry',expiry_days,'balance',balance,'goods','[]'::jsonb,'missions',missions,'history',history);
end $$;

create or replace function public.ibx_preprod_coin_claim(actor uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare state jsonb; earned bigint; slot smallint; day_utc date;
begin
  -- Protect the configuration while a claim is recorded. Serialize only
  -- this account, so simultaneous requests cannot double-credit its balance.
  perform 1 from public.ibx_benefit_settings where kind='settings' for share;
  -- Lock the Auth identity first, so invalidation cannot race the claim.
  perform 1 from auth.users u where u.id=actor
    and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity'::timestamptz)<=now()
    and (to_jsonb(u)->>'deleted_at') is null
    and not coalesce((to_jsonb(u)->>'is_anonymous')::boolean,false) for share;
  if not found then raise exception 'COIN_ACCOUNT_INELIGIBLE'; end if;
  perform 1 from public.profiles where id=actor for no key update;
  if not found then raise exception 'COIN_ACCOUNT_INELIGIBLE'; end if;
  state:=public.ibx_preprod_coin_state(actor);
  if not coalesce((state->>'active')::boolean,false) then raise exception 'COIN_PROGRAM_CLOSED'; end if;
  if coalesce((state->>'claimed')::boolean,false) then
    return state||jsonb_build_object('earned',0);
  end if;
  earned:=(state->>'available')::bigint;
  if earned<=0 then raise exception 'COIN_REWARD_UNAVAILABLE'; end if;
  slot:=(state->>'day')::smallint+1;
  day_utc:=(state->>'today')::date;
  insert into public.ibx_preprod_coin_claims(buyer,claim_date,cycle_day,amount,created_at,expires)
    values(actor,day_utc,slot,earned,now(),now()+make_interval(days=>(state->>'expiry')::integer));
  return public.ibx_preprod_coin_state(actor)||jsonb_build_object('earned',earned);
end $$;

create or replace function public.ibx_preprod_coin_summary()
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object('participants',count(distinct buyer),'distributed',coalesce(sum(amount),0),
    'expired',coalesce(sum(amount) filter(where expires<=now()),0),
    'balance',coalesce(sum(amount) filter(where expires>now()),0))
  from public.ibx_preprod_coin_claims
$$;

revoke all on function public.ibx_preprod_coin_state(uuid),public.ibx_preprod_coin_claim(uuid),public.ibx_preprod_coin_summary()
  from public,anon,authenticated,service_role;
grant execute on function public.ibx_preprod_coin_state(uuid),public.ibx_preprod_coin_claim(uuid),public.ibx_preprod_coin_summary() to service_role;
commit;
