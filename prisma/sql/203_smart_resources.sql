begin;
create table if not exists public.smart_interest(
 buyer uuid references smart_consent(buyer) on delete cascade, product uuid references products on delete cascade,
 kind text, at timestamptz not null, strength real not null, primary key(buyer,product,kind));
create index if not exists smart_interest_recent on smart_interest(buyer,at desc);
create table if not exists smart_daily(d date,kind text,n bigint not null,primary key(d,kind));
create table if not exists smart_runtime(at timestamptz default clock_timestamp(),op text,ms int,hit boolean);
create index if not exists smart_runtime_recent on smart_runtime(at);
create table if not exists smart_refresh(singleton boolean primary key default true check(singleton),checked timestamptz,finished timestamptz,duration_ms numeric,failure text);
insert into smart_refresh(singleton) values(true) on conflict do nothing;
do $$declare t text;begin
 foreach t in array array['smart_interest','smart_daily','smart_runtime','smart_refresh'] loop
 execute format('alter table %I enable row level security',t);
 execute format('revoke all on %I from public,anon,authenticated',t);
 execute format('grant select on %I to service_role',t);
 end loop;
end$$;
grant insert on smart_runtime to service_role;

create or replace function smart_aggregate() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into smart_daily select (at at time zone 'UTC')::date,kind,count(*) from incoming group by 1,2 order by 1,2
 on conflict(d,kind) do update set n=smart_daily.n+excluded.n;
 insert into smart_interest
 select buyer,product,kind,max(at),count(*) from incoming where product is not null and kind not in ('impression','ad','open') group by 1,2,3 order by 1,2,3
 on conflict(buyer,product,kind) do update set strength=least(12,excluded.strength+smart_interest.strength*power(0.5,greatest(0,extract(epoch from excluded.at-smart_interest.at))/1814400.0)),at=greatest(excluded.at,smart_interest.at);
 return null;
end$$;
drop trigger if exists smart_rollup on smart_events;
create trigger smart_rollup after insert on smart_events referencing new table as incoming for each statement execute function smart_aggregate();
insert into smart_daily select (at at time zone 'UTC')::date,kind,count(*) from smart_events group by 1,2 on conflict do nothing;
insert into smart_interest select buyer,product,kind,max(at),least(12,count(*)) from smart_events where product is not null and kind not in ('impression','ad','open') group by 1,2,3 on conflict do nothing;
create or replace function smart_clear_interest() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin if not new.personal or new.since is distinct from old.since then delete from smart_interest where buyer=new.buyer;end if;return new;end$$;
drop trigger if exists smart_forget on smart_consent;
create trigger smart_forget after update on smart_consent for each row execute function smart_clear_interest();

create or replace function smart_maintain() returns void language plpgsql security definer set search_path=pg_catalog,public set enable_nestloop=on as $$
declare cfg jsonb; started timestamptz; last_run timestamptz;
begin
 if not pg_try_advisory_xact_lock(201092) then return;end if;
 select rules into cfg from smart_versions where action<>'draft' order by id desc limit 1;
 update smart_refresh set checked=clock_timestamp() returning finished into last_run;
 delete from smart_events where at<now()-make_interval(days=>least(180,coalesce((cfg->>'retention')::int,30)));
 delete from smart_interest where at<now()-interval '180 days';
 delete from smart_anomalies where day<current_date-365;
 delete from smart_daily where d<current_date-365;
 delete from smart_runtime where at<now()-interval '24 hours';
 if last_run is not null and last_run>now()-make_interval(mins=>coalesce((cfg->>'refresh')::int,60)) then return;end if;
 if last_run>now()-interval '6 hours' and not exists(select from smart_events where at>=last_run)
 and not exists(select from products where created_at>=last_run or updated_at>=last_run)
 and not exists(select from orders where created_at>=last_run or updated_at>=last_run) then return;end if;
 started:=clock_timestamp();
 begin
 perform set_config('enable_nestloop','off',true);
 refresh materialized view concurrently smart_pool;
 update smart_refresh set finished=clock_timestamp(),duration_ms=round(extract(epoch from clock_timestamp()-started)*1000,2),failure=null;
 exception when others then update smart_refresh set failure=sqlstate;end;
end$$;
create or replace function smart_resources() returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object('refresh',(select to_jsonb(r) from smart_refresh r),
 'retained',(select count(*) from smart_events),'rejected',(select coalesce(sum(ignored),0) from smart_anomalies),
 'accepted',(select sum(n) from smart_daily),'profiles',(select count(distinct buyer) from smart_interest),
 'annual',(select jsonb_object_agg(m,n) from (select to_char(d,'YYYY-MM') m,sum(n) n from smart_daily group by 1) a),
 'sizes',(select jsonb_object_agg(relname,jsonb_build_object('bytes',pg_table_size(c.oid),'indexes',pg_indexes_size(c.oid))) from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','m') and relname like 'smart\_%'),
 'timings',(select jsonb_build_object('requests',count(*),'mean',round(avg(ms),1),'p95',percentile_disc(0.95) within group(order by ms),'hits',count(*) filter(where hit)) from smart_runtime where at>now()-interval '24 hours'))
$$;

create or replace function smart_words(t text) returns text language sql immutable parallel safe as $$
 select translate(lower(coalesce(t,'')),'àâäéèêëîïôöùûüç','aaaeeeeiioouuuc')
$$;
create index if not exists smart_names on products using gin(to_tsvector('simple',smart_words(name||' '||coalesce(category,''))));
create or replace function smart_find(terms text[],skip_n int default 0) returns table(id uuid,name text) language sql stable security definer set search_path=pg_catalog,public as $$
 with words as (select distinct smart_words(w) w from unnest(terms) w where length(w) between 2 and 70 limit 12),
 matches as (select p.id,p.name,max(case when smart_words(p.name)=w then 6 when smart_words(p.name) like w||'%' then 5 when smart_words(p.name) like '%'||w||'%' then 4 else 2 end) rank
 from public_products p join products raw on raw.id=p.id cross join words
 where p.public_stock>0 and (to_tsvector('simple',smart_words(raw.name||' '||coalesce(raw.category,''))) @@ plainto_tsquery('simple',w)
 or smart_words(concat_ws(' ',p.name,p.category,p.subcategory,to_jsonb(raw)->>'brand',to_jsonb(raw)->>'attributes')) like '%'||w||'%')
 group by p.id,p.name)
 select m.id,m.name from matches m order by m.rank desc,m.id limit 24 offset greatest(0,least(skip_n,3600))
$$;
revoke all on function smart_find(text[],int),smart_resources(),smart_aggregate(),smart_clear_interest() from public,anon,authenticated;
grant execute on function smart_find(text[],int),smart_resources() to service_role;
commit;
