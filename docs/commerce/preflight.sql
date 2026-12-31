-- Lecture seule. Exécuter dans SQL Editor sur la base cible avant de choisir les fichiers.
begin read only;
select current_database(),current_setting('TimeZone'),current_setting('statement_timeout'),version();
select obj,to_regclass('public.'||obj) is not null as present from unnest(array[
 'profiles','admins','products','public_products','seller_profiles','reviews','orders','order_items','wallet_withdrawals','live_sessions','seller_follows',
 'push_tokens','notifications','notification_category_settings','ibx_aff_rules','ibx_coin_authority','ibx_coin_holds','ibx_coin_offers','seller_promos',
 'smart_versions','smart_pool','smart_interest','ibx_preview_flags','smart_testers']) obj;
select proc,to_regprocedure('public.'||proc) is not null as present from unnest(array[
 'ibx_coin_balance(uuid)','ibx_daily(uuid)','ibx_coin_reserve(uuid,uuid,uuid)','ibx_coin_reconcile(uuid)','ibx_aff_metrics(uuid,timestamptz)',
 'smart_maintain()','ibx_cycle(uuid)','smart_resources()','smart_find(text[],integer)','ibx_coin_voucher(uuid,uuid,bigint,bigint)',
 'smart_reserve_notice(uuid,text,text,bigint)','ibx_aff_rollup(uuid,timestamp with time zone)']) proc;
select extname from pg_extension where extname in ('pg_cron','pg_trgm');
select pg_get_functiondef(to_regprocedure('public.create_order(uuid,jsonb,uuid,text,text,text,text)')) as sauvegarder_create_order;
select pg_get_functiondef(to_regprocedure('public.ibx_daily(uuid)')) as sauvegarder_collecte;
select pg_get_functiondef(to_regprocedure('public.ibx_coupon_guard()')) as sauvegarder_coupons;
select pg_get_functiondef(to_regprocedure('public.ibx_checkout_guard()')) as sauvegarder_controles;
select approved,unit,week,maximum,expiry,budget,per_order,platform_percent,issued_limit from public.ibx_coin_authority;
select count(*) as produits, max(updated_at) as dernier_changement from public.products;
select enabled,version,window_days from public.ibx_aff_rules;
commit;
