-- Sur clone uniquement, avant 163. Ne pas rétablir les politiques par e-mail.
begin;
do $$ begin
 if to_regclass('public.seller_profiles') is null or to_regclass('public.admins') is null then
  raise exception 'BASELINE_MISSING';
 end if;
 if not exists(select from pg_attribute where attrelid='public.seller_profiles'::regclass and attname='application_status' and not attisdropped)
 and exists(select from public.seller_profiles) then raise exception 'REVIEW_HISTORIC_SHOPS_FIRST';end if;
end $$;
alter table public.seller_profiles
 add column if not exists application_status text not null default 'pending',
 add column if not exists contact_phone text,
 add column if not exists application_country text,
 add column if not exists is_banned boolean not null default false;
do $$ begin
 if exists(select from public.seller_profiles where application_status is null or application_status not in ('pending','approved','rejected') or is_banned is null) then raise exception 'SHOP_STATUS_REVIEW';end if;
 if not exists(select from pg_constraint where conrelid='public.seller_profiles'::regclass and conname='seller_profiles_application_status_check') then
  alter table public.seller_profiles add constraint seller_profiles_application_status_check check(application_status in ('pending','approved','rejected'));
 end if;
end $$;
create index if not exists idx_seller_profiles_application_status on public.seller_profiles(application_status);
drop policy if exists seller_profiles_admin_review on public.seller_profiles;
drop policy if exists profiles_admin_role_review on public.profiles;
commit;
