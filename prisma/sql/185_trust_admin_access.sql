begin;
-- 26 doit avoir repris les comptes autorisés. Vérifier la présence du propriétaire avant application.
drop policy if exists profiles_admin_role_review on public.profiles;
drop policy if exists seller_profiles_admin_review on public.seller_profiles;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select from public.admins where user_id=auth.uid() and is_active)
$$;
create function public.trust_profile_write() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if current_user not in ('anon','authenticated') then return new;end if;
 if tg_table_name='profiles' then
  if new.id<>old.id or new.role is distinct from old.role or new.is_verified is distinct from old.is_verified or new.email is distinct from old.email
    then raise exception 'PROFILE_REVIEW';end if;
 elsif tg_op='INSERT' then
  if new.application_status<>'pending' or new.is_banned or new.is_verified or new.total_sales<>0 or new.rating<>0 then raise exception 'SHOP_REVIEW';end if;
 elsif (old.id,old.user_id,old.application_status,old.is_banned,old.is_verified,old.total_sales,old.rating) is distinct from
       (new.id,new.user_id,new.application_status,new.is_banned,new.is_verified,new.total_sales,new.rating) then raise exception 'SHOP_REVIEW';
 end if;
 return new;
end $$;
create trigger trust_profile_fields before update on public.profiles for each row execute function public.trust_profile_write();
create trigger trust_shop_fields before insert or update on public.seller_profiles for each row execute function public.trust_profile_write();
revoke delete on public.seller_profiles from public,anon,authenticated;
revoke all on function public.trust_profile_write() from public,anon,authenticated;
commit;
