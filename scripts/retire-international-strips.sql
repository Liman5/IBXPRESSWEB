-- Exécution manuelle uniquement. Les historiques et objets R2 restent intacts.
BEGIN;
CREATE FUNCTION pg_temp.retire_ibx(scene jsonb) RETURNS jsonb LANGUAGE sql AS $$
 SELECT CASE WHEN jsonb_typeof(scene->'strips')='array' THEN
 jsonb_set(scene,'{strips}',coalesce((SELECT jsonb_agg(item ORDER BY pos)
 FROM jsonb_array_elements(scene->'strips') WITH ORDINALITY AS entries(item,pos)
 WHERE (item->>'id' IN ('smxekv5aj','smxhqqebv','smxhqrpp8')
   AND item->>'title'='Nouvelle offre' AND coalesce(item->>'kind','')=''
   AND coalesce(item->>'link','')='' AND coalesce(item->'productIds','[]')='[]') IS NOT TRUE),'[]'))
 ELSE scene END
$$;
UPDATE public.international_settings
 SET draft=pg_temp.retire_ibx(draft), published=pg_temp.retire_ibx(published)
 WHERE id='international' AND (draft IS DISTINCT FROM pg_temp.retire_ibx(draft)
 OR published IS DISTINCT FROM pg_temp.retire_ibx(published));
DROP FUNCTION pg_temp.retire_ibx(jsonb);
COMMIT;
