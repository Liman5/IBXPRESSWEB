begin;
alter table public.ibx_assets add column if not exists previous_id uuid references public.ibx_assets(id) on delete restrict;
alter table public.ibx_assets add column if not exists archive_id text check(archive_id ~ '^[0-9a-f]{20}$');
-- Historique limité par administrateur. Pas de copie de la médiathèque ni de conversation dans la mémoire commerciale.
create index if not exists ibx_campaign_decisions on public.ibx_campaign_log(actor,created_at desc);
create or replace view public.ibx_campaign_preferences as
 select actor,campaign_id,revision,created_at,snapshot->>'kind' kind,
 snapshot#>>'{config,template}' template,snapshot#>>'{config,finish}' finish,
 snapshot#>>'{config,title}' title,snapshot#>>'{config,studio,zone}' zone,
 snapshot->>'enabled' enabled,snapshot->>'starts' starts,snapshot->>'ends' ends
 from public.ibx_campaign_log;
revoke all on public.ibx_campaign_preferences from public,anon,authenticated;
grant select on public.ibx_campaign_preferences to service_role;
-- Le serveur filtre de nouveau après authentification. Aucun accès PostgREST direct au contexte administratif.
do $$ begin
 if to_regclass('public.ibx_ai_actions') is not null then
 drop policy if exists ibx_ai_campaign_isolation on public.ibx_ai_actions;
 create policy ibx_ai_campaign_isolation on public.ibx_ai_actions as restrictive for select to authenticated using(tool not like 'campaigns.%');
 drop policy if exists ibx_ai_campaign_messages on public.ibx_ai_messages;
 create policy ibx_ai_campaign_messages on public.ibx_ai_messages as restrictive for select to authenticated using(coalesce(tool,'') not like 'campaigns.%');
 end if;
end $$;
commit;
