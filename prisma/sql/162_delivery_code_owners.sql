begin;
create or replace function public.delivery_issue_pickup(p_id uuid,p_driver uuid,p_actor uuid,
 p_expected int,p_hash text,p_cipher text,p_attempts int) returns public.delivery_codes
language plpgsql set search_path=public as $$
declare m delivery_orders; c delivery_codes;
begin
 select * into m from delivery_orders where id=p_id for update;
 if m.driver_id is distinct from p_driver or m.status not in ('driver_arrived_pickup','pickup_verification')
 or m.id is null or p_driver is null
 or exists(select from delivery_drivers where id=p_driver and user_id=p_actor) or not exists(select 1 from seller_profiles where id=m.seller_id and user_id=p_actor)
 then raise exception 'pickup_unavailable'; end if;
 select * into c from delivery_codes where delivery_id=p_id and purpose='pickup' for update;
 if c.consumed_at is not null then raise exception 'pickup_consumed'; end if;
 if c.id is not null and (p_expected is null or p_expected<>c.issue_count) then return c; end if;
 if c.id is not null and c.expires_at>now() and c.attempts<c.max_attempts then return c; end if;
 if c.code_hash=p_hash then raise exception 'pickup_repeat';end if;
 if coalesce(c.issue_count,0)>=5 then raise exception 'pickup_limit'; end if;
 insert into delivery_codes(delivery_id,purpose,code_hash,code_cipher,max_attempts,expires_at,issued_by)
 values(p_id,'pickup',p_hash,p_cipher,p_attempts,now()+interval '30 minutes',p_actor)
 on conflict(delivery_id,purpose) do update set code_hash=p_hash,code_cipher=p_cipher,
 attempts=0,issue_count=delivery_codes.issue_count+1,expires_at=excluded.expires_at,
 issued_by=p_actor,issued_at=now() returning * into c;
 insert into delivery_events(delivery_id,order_id,event_type,actor_type,actor_id,status_from,status_to,source,metadata)
 values(p_id,m.order_id,'PICKUP_CODE_ISSUED','seller',p_actor,null,null,'api',
 jsonb_build_object('issueCount',c.issue_count,'expiresAt',c.expires_at));
 return c;
end $$;
create function public.delivery_issue_buyer_code(p_id uuid,p_actor uuid,
 p_expected int,p_hash text,p_cipher text,p_attempts int,p_expires timestamptz) returns public.delivery_codes
language plpgsql set search_path=public as $$
declare m delivery_orders; c delivery_codes;
begin
 select * into m from delivery_orders where id=p_id for update;
 if m.buyer_id is distinct from p_actor or p_actor is null
 or exists(select from delivery_drivers where id=m.driver_id and user_id=p_actor) or m.status not in ('driver_arrived_delivery','delivery_verification')
 then raise exception 'delivery_unavailable'; end if;
 select * into c from delivery_codes where delivery_id=p_id and purpose='delivery' for update;
 if c.consumed_at is not null then raise exception 'delivery_consumed'; end if;
 if c.id is not null and (p_expected is null or p_expected<>c.issue_count) then return c; end if;
 if c.code_hash=p_hash then raise exception 'delivery_repeat';end if;
 insert into delivery_codes(delivery_id,purpose,code_hash,code_cipher,max_attempts,expires_at,issued_by)
 values(p_id,'delivery',p_hash,p_cipher,p_attempts,p_expires,p_actor)
 on conflict(delivery_id,purpose) do update set code_hash=p_hash,code_cipher=p_cipher,
 attempts=0,issue_count=delivery_codes.issue_count+1,expires_at=excluded.expires_at,
 issued_by=p_actor,issued_at=now() returning * into c;
 insert into delivery_events(delivery_id,order_id,event_type,actor_type,actor_id,status_from,status_to,source,metadata)
 values(p_id,m.order_id,'DELIVERY_CODE_ISSUED','buyer',p_actor,null,null,'api',
 jsonb_build_object('issueCount',c.issue_count,'expiresAt',c.expires_at));
 return c;
end $$;
revoke execute on function public.delivery_issue_buyer_code(uuid,uuid,int,text,text,int,timestamptz) from public,anon,authenticated;
grant execute on function public.delivery_issue_buyer_code(uuid,uuid,int,text,text,int,timestamptz) to service_role;
commit;
