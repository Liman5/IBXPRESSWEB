-- Après 201 à 206. Aucune publication ni envoi.
begin read only;
select public.smart_resources();
select count(*) as produits_recommandables from public.smart_pool;
select count(*) as index_invalides from pg_index where not indisvalid and indrelid in ('public.smart_pool'::regclass,'public.smart_events'::regclass,'public.smart_interest'::regclass);
select * from public.ibx_preview_flags;
select count(*) as comptes_autorises from public.smart_testers;
select id,action,rules->>'rollout' as pourcentage from public.smart_versions order by id desc limit 5;
select public.ibx_coin_summary();
select count(*) as doubles_credits from (select buyer,ref from public.ibx_coin_ledger where reason='daily' group by buyer,ref having count(*)>1) a;
select count(*) as anomalies from public.ibx_aff_results where anomaly;
select count(*) as lignes_sans_reference from public.ibx_coin_holds where rebate<=0 or coins<returned;
select position('ibx_order_discount' in pg_get_functiondef('public.create_order(uuid,jsonb,uuid,text,text,text,text)'::regprocedure))>0 as montant_centralise;
select p.proname,has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') as acces_client_indesirable
from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('smart_reserve_notice','smart_find','smart_resources','ibx_cycle_config','ibx_aff_rollup','ibx_cycle','ibx_claim_cycle','ibx_order_discount','ibx_coin_voucher');
select category,push from public.notification_category_settings where category='recommendations';
select to_regclass('cron.job') as ordonnanceur;
commit;
