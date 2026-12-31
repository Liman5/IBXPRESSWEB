begin;
create or replace function ibx_aff_rollup(member uuid,since_at timestamptz) returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with c as (
 select link,count(*) clicks from ibx_aff_clicks c join ibx_aff_links l on c.link=l.id where (member is null or l.affiliate=member) and c.created_at>=since_at group by link),
 s as (
 select link,count(distinct order_id) filter(where state in ('approved','credited')) sales,
 sum(amount) filter(where state='credited') earnings,count(*) filter(where state='pending') pending,
 sum(gross-refunded) filter(where state in ('approved','credited')) volume,
 sum(fee-reversed_fee-amount) filter(where state in ('approved','credited') and not anomaly) net
 from ibx_aff_results where (member is null or affiliate=member) and created_at>=since_at group by link),
 rows as (
 select l.id,l.affiliate,l.product,l.title,coalesce(clicks,0) clicks,coalesce(sales,0) sales,coalesce(earnings,0) earnings,coalesce(pending,0) pending,coalesce(volume,0) volume,coalesce(net,0) net
 from ibx_aff_links l left join c on c.link=l.id left join s on s.link=l.id where (member is null or l.affiliate=member) and (s.link is not null or c.link is not null))
 select jsonb_build_object('lines',coalesce((select jsonb_object_agg(id,to_jsonb(r)-array['net','volume']) from (select * from rows order by clicks desc,id limit 500) r),'{}'::jsonb),
 'members',case when member is null then (select jsonb_object_agg(affiliate,to_jsonb(a)) from (select affiliate,sum(clicks) clicks,sum(sales) sales,sum(earnings) earnings from rows group by affiliate)a) end,
 'pending',coalesce(sum(pending),0),'volume',case when member is null then coalesce(sum(volume),0) end,'net',case when member is null then coalesce(sum(net),0) end) from rows
$$;
alter table ibx_coin_authority add column if not exists revision int not null default 0;
create or replace function ibx_cycle_config(actor uuid,expected int,stop boolean,rewards int[]) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare r ibx_coin_authority;
begin
 select * into strict r from ibx_coin_authority where approved for update;
 if r.revision<>expected or stop is null or cardinality(rewards) is distinct from 7 or exists(select from unnest(rewards) n where n is null or n<1 or n>least(100000,r.maximum)) then raise exception 'STALE';end if;
 if not exists(select from admins where user_id=actor and is_active and (level in ('owner','admin','finance') or 'payouts.manage'=any(permissions))) then raise exception 'DENIED';end if;
 update ibx_coin_authority set paused=stop,week=rewards,revision=revision+1;
 insert into ibx_benefit_events(actor,action,detail) values(actor,'daily_rules',jsonb_build_object('version',expected+1,'paused',stop,'week',rewards));
 return true;
end$$;
revoke all on function ibx_aff_rollup(uuid,timestamptz),ibx_cycle_config(uuid,int,boolean,int[]) from public,anon,authenticated;
grant execute on function ibx_aff_rollup(uuid,timestamptz),ibx_cycle_config(uuid,int,boolean,int[]) to service_role;
commit;
