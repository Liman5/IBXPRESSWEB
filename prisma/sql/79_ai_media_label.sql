-- =============================================================================
-- 79 – IBX AI CORE : ÉTIQUETTE DES VISUELS GÉNÉRÉS PAR IA
-- A executer apres 78_ai_embeddings.sql
--
-- POURQUOI
--   Un visuel marketing créé par une IA ne doit JAMAIS pouvoir être confondu avec
--   la photo réelle du produit. IBXpress ne se contente pas d'une bonne intention
--   affichée dans une interface : la règle est POSÉE DANS LA BASE.
--
--   Le CHECK ci-dessous rend impossible l'existence d'une image marquée
--   `ai_generated = TRUE` SANS sa mention lisible : impossible, donc, de
--   publier un visuel IA « muet », même par erreur ou par oubli d'interface.
--
--   Traceabilite : le fournisseur et le modele qui ont produit le visuel sont
--   conserves (utile en cas de contestation, et pour savoir quoi reproduire).
--
-- Re-executable sans risque (ajouts de colonnes idempotents, contrainte recreee).
-- =============================================================================

ALTER TABLE public.product_media
  ADD COLUMN IF NOT EXISTS ai_generated  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_disclosure TEXT,
  ADD COLUMN IF NOT EXISTS ai_provider   TEXT,
  ADD COLUMN IF NOT EXISTS ai_model      TEXT;

-- Un media genere par IA SANS sa mention est refuse par la base.
-- C'est la garantie d'honnetete cote acheteur : la mention ne depend pas d'un
-- affichage qui pourrait etre oublie.
ALTER TABLE public.product_media
  DROP CONSTRAINT IF EXISTS product_media_ai_disclosure_check;

ALTER TABLE public.product_media
  ADD CONSTRAINT product_media_ai_disclosure_check
  CHECK (
    ai_generated = FALSE
    OR (ai_disclosure IS NOT NULL AND length(btrim(ai_disclosure)) >= 10)
  );

CREATE INDEX IF NOT EXISTS idx_product_media_ai_generated
  ON public.product_media (ai_generated)
  WHERE ai_generated = TRUE;

COMMENT ON COLUMN public.product_media.ai_generated IS
  'TRUE = visuel cree par une IA (marketing). La colonne ai_disclosure doit alors etre renseignee : la contrainte product_media_ai_disclosure_check l''impose.';
COMMENT ON COLUMN public.product_media.ai_disclosure IS
  'Mention affichee a l''acheteur avec un visuel IA (ex. « Image marketing générée par IA : elle ne représente pas le produit réel. »). Obligatoire des que ai_generated = TRUE.';
COMMENT ON COLUMN public.product_media.ai_provider IS
  'Fournisseur d''IA qui a produit le visuel (traceabilite), par exemple gemini ou openai.';
COMMENT ON COLUMN public.product_media.ai_model IS
  'Modele precis utilise pour produire le visuel (ex. gpt-image-1).';

-- Controle (lecture seule) :
--   SELECT count(*) FILTER (WHERE ai_generated) AS visuels_ia,
--          count(*)                            AS medias_total
--     FROM public.product_media;
--   -- Toute ligne ci-dessous serait une ANOMALIE (impossible normalement) :
--   SELECT id FROM public.product_media
--    WHERE ai_generated = TRUE AND (ai_disclosure IS NULL OR length(btrim(ai_disclosure)) < 10);
