-- Aucun appareil inscrit par défaut. Pilotage uniquement par le propriétaire SQL.
begin;
create table if not exists smart_testers(
 buyer uuid primary key references public.profiles on delete cascade,
 device uuid unique not null references public.push_tokens on delete cascade,
 automatic boolean not null default false, alias text not null, since timestamptz not null default now());
alter table smart_consent add column if not exists coin_reminder boolean not null default false;
create table if not exists smart_sends(buyer uuid references smart_testers on delete cascade,
 subject text, kind text, at timestamptz default now(),primary key(buyer,subject,at));
create index if not exists smart_recent_sends on smart_sends(buyer,at desc);
create table if not exists smart_changes(product uuid primary key references products on delete cascade,kind text,old_price numeric,new_price numeric,at timestamptz);
create table if not exists smart_service_events(buyer uuid references smart_testers on delete cascade,
 kind text, subject uuid, state text,at timestamptz default now(),taken boolean default false, primary key(buyer,kind,subject,state));
do $$declare t text;begin
 foreach t in array array['smart_testers','smart_sends','smart_changes','smart_service_events'] loop
 execute format('alter table %I enable row level security',t);
 execute format('revoke all on %I from public,anon,authenticated,service_role',t);
 execute format('grant select on %I to service_role',t);
 end loop;
end$$;
grant update(taken) on smart_service_events to service_role;
grant update(coin_reminder) on smart_consent to service_role;

create or replace function smart_capture_change() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare u uuid; k text; target uuid; detail text;
begin
 if not exists(select from ibx_preview_flags where pushes) then return new;end if;
 if tg_table_name='products' then
  if new.stock>0 and new.price>0 and new.is_active then
   k:=case when tg_op='INSERT' then 'new' when old.stock<=0 then 'stock' when old.price>new.price then 'price' end;
   if k is not null then
    insert into smart_changes values(new.id,k,old.price,new.price,now()) on conflict(product) do update set kind=excluded.kind,old_price=excluded.old_price,new_price=excluded.new_price,at=excluded.at;
   end if;
  end if;return new;
 elsif tg_table_name='ibx_aff_members' then
  if new.state<>'active' or (tg_op='UPDATE' and old.state='active') then return new;end if;
  u:=new.uid;target:=u;k:='approval';detail:='active';
 elsif tg_table_name='ibx_aff_sales' then
  if new.credit is null or old.credit is not null then return new;end if;
  u:=new.affiliate;target:=new.item;k:='credit';detail:='credited';
 elsif tg_table_name='wallet_withdrawals' then
  u:=new.requested_by;target:=new.id;k:='withdrawal';detail:=new.status;
 end if;
 if exists(select from smart_testers where buyer=u and automatic) then
 insert into smart_service_events(buyer,kind,subject,state) values(u,k,target,detail) on conflict do nothing;
 end if;
 return new;
exception when others then raise warning 'Smart notification skipped %',sqlstate;return new;
end$$;
drop trigger if exists smart_business on products;
create trigger smart_business after insert or update of price,stock on products for each row execute function smart_capture_change();
drop trigger if exists smart_business on ibx_aff_members;
create trigger smart_business after insert or update of state on ibx_aff_members for each row execute function smart_capture_change();
drop trigger if exists smart_business on ibx_aff_sales;
create trigger smart_business after update of credit on ibx_aff_sales for each row execute function smart_capture_change();
drop trigger if exists smart_business on wallet_withdrawals;
create trigger smart_business after update of status on wallet_withdrawals for each row execute function smart_capture_change();

create or replace function smart_reserve_notice(who uuid,topic text,reason text,version_id bigint) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg jsonb; v bigint; act text;
begin
 perform from smart_testers where buyer=who for update;
 if not found or not exists(select from ibx_preview_flags where pushes) then return false;end if;
 select id,rules,action into v,cfg,act from smart_versions where action<>'draft' order by id desc limit 1;
 if v is distinct from version_id or act='stop' or coalesce((cfg->>'daily')::int,0) not between 1 and 3 then return false;end if;
 perform from smart_consent where buyer=who and personal and alerts and (reason<>'coins' or coin_reminder) for share;
 if not found then return false;end if;
 if exists(select from smart_sends where buyer=who and (at>now()-make_interval(mins=>greatest(120,(cfg->>'gap')::int)) or (subject=topic and at>now()-make_interval(days=>(cfg->>'repeats')::int))))
 or (select count(*) from smart_sends where buyer=who and at>now()-interval '1 day')>=(cfg->>'daily')::int
 or (select count(*) from smart_sends where buyer=who and at>now()-interval '7 days')>=(cfg->>'weekly')::int then return false;end if;
 insert into smart_sends(buyer,subject,kind) values(who,topic,reason);return true;
end$$;
revoke all on function smart_reserve_notice(uuid,text,text,bigint),smart_capture_change() from public,anon,authenticated;
grant execute on function smart_reserve_notice(uuid,text,text,bigint) to service_role;
commit;
