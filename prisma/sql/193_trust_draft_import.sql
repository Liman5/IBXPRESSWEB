begin;
-- Only initialize missing slugs. Serialize against trust_edit's own lock.
create function public.trust_import_drafts(p_actor uuid, p_models jsonb)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 a public.admins;
 d jsonb;
 created integer := 0;
begin
 select * into strict a from public.admins where user_id=p_actor and is_active for share;
 if a.level is distinct from 'owner' then raise exception 'forbidden'; end if;
 if jsonb_typeof(p_models) is distinct from 'array' then raise exception 'invalid models'; end if;
 if jsonb_array_length(p_models) not between 1 and 100 then raise exception 'invalid model count'; end if;
 perform from public.trust_operator where singleton for update;
 for d in select value from jsonb_array_elements(p_models) loop
   if not exists (select from public.trust_versions where slug=d->>'slug') then
     perform public.trust_edit(p_actor,'create',d);
     created := created + 1;
   end if;
 end loop;
 return created;
end $$;
revoke all on function public.trust_import_drafts(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.trust_import_drafts(uuid,jsonb) to service_role;
commit;
