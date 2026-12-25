-- Après 196. Les anciens modèles sans chronologie restent valides.
begin;
alter table public.ibx_assets drop constraint if exists ibx_assets_kind_check;
alter table public.ibx_assets add constraint ibx_assets_kind_check check(kind in ('launch','popup','widget','festive','shared','audio'));
alter table public.ibx_campaigns drop constraint if exists ibx_campaigns_config_check;
alter table public.ibx_campaigns add constraint ibx_campaigns_config_check check(jsonb_typeof(config)='object' and octet_length(config::text)<196608);

-- Une clé étrangère protège aussi les médias imbriqués, y compris en cas de suppression concurrente.
create table if not exists public.ibx_composition_media(
 campaign_id uuid references public.ibx_campaigns(id) on delete cascade,
 media_id uuid references public.ibx_assets(id) on delete restrict,
 primary key(campaign_id,media_id)
);
alter table public.ibx_composition_media enable row level security;
revoke all on public.ibx_composition_media from public,anon,authenticated;
grant select,insert,delete on public.ibx_composition_media to service_role;
create index if not exists ibx_media_usage on public.ibx_composition_media(media_id);
create or replace function public.ibx_index_media() returns trigger language plpgsql set search_path='' as $$
begin
 delete from public.ibx_composition_media where campaign_id=new.id;
 insert into public.ibx_composition_media(campaign_id,media_id)
 select distinct new.id,v::uuid from (
 select new.config #>> '{studio,music,src}' v
 union all select l->>'src' from jsonb_array_elements(new.config #> '{studio,layers}') l
 union all select f->>'image' from jsonb_array_elements(new.config #> '{studio,scenes}') f
 union all select f #>> '{cue,src}' from jsonb_array_elements(new.config #> '{studio,scenes}') f
 ) parts where v ~* '^[a-f0-9-]{36}$';
 return new;
end $$;
drop trigger if exists ibx_composition_refs on public.ibx_campaigns;
create trigger ibx_composition_refs after insert or update of config on public.ibx_campaigns
 for each row execute function public.ibx_index_media();
do $$ begin
if to_regclass('public.ibx_ai_tool_catalog') is not null then
 insert into public.ibx_ai_tool_catalog(name,label,kind,credits,requires_approval)
 values ('campaigns.prepare','Campagnes et calendrier','read',0,false) on conflict(name) do nothing;
end if;
end $$;
commit;