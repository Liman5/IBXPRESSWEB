begin;
-- Échantillon par livreur. Seuls les agrégats sont renvoyés à la boutique par le serveur.
create function public.trust_sample(p_drivers uuid[]) returns table(driver uuid, observation jsonb)
 language sql stable security definer set search_path=pg_catalog,public as $$
 select d.id,jsonb_build_object('id',m.id,'status',case when m.status='delivered' then 'completed' else 'failed' end,
  'onTime',coalesce(m.delivered_at<=m.picked_up_at+make_interval(mins=>m.duration_minutes),false),
  'safe',not exists(select from public.delivery_disputes q where q.delivery_id=m.id and q.status in ('closed','resolved')
   and q.responsible_party='driver' and q.category='damaged'),
  'kept',m.status='delivered','verifiedStars',r.rating)
 from public.delivery_drivers d
 cross join lateral (select a.* from public.delivery_orders a where a.driver_id=d.id and a.mode='ibxpress_driver'
 and a.picked_up_at is not null and a.duration_minutes>0
 and ((a.status='delivered' and a.delivered_at>=a.picked_up_at) or
 (a.status='failed' and exists(select from public.delivery_disputes q where q.delivery_id=a.id and q.status in ('closed','resolved') and q.responsible_party='driver')))
 and not exists(select from public.delivery_incidents i where i.delivery_id=a.id and i.status<>'rejected')
 and not exists(select from public.delivery_disputes q where q.delivery_id=a.id and
  (q.status in ('open','investigating','awaiting_info') or (q.status in ('resolved','closed') and q.responsible_party<>'driver')))
 order by a.picked_up_at desc,a.id limit 1000) m
 left join public.delivery_ratings r on r.mission_id=m.id and r.driver_id=d.id and r.buyer_id=m.buyer_id
 where cardinality(p_drivers)<=16 and d.id=any(p_drivers) and d.status='approved' and not public.trust_restricted(d.user_id);
$$;
revoke all on function public.trust_sample(uuid[]) from public,anon,authenticated;
grant execute on function public.trust_sample(uuid[]) to service_role;
commit;
