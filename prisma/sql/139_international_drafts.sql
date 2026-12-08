-- =============================================================================
-- 139 – HISTORIQUE DES BROUILLONS de la page internationale
--
-- OBJECTIF : pouvoir enregistrer PLUSIEURS brouillons, les uns après les autres,
-- puis choisir LEQUEL publier — au lieu d'écraser l'unique brouillon.
--
--   · `draft`    : version en cours d'édition ;
--   · `drafts`   : historique (max 10), du plus récent au plus ancien ;
--   · `published`: version servie aux applications.
--
-- IDEMPOTENTE.
-- =============================================================================

BEGIN;

ALTER TABLE public.international_settings
  ADD COLUMN IF NOT EXISTS drafts JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
DECLARE
  v_exists INT;
BEGIN
  SELECT count(*) INTO v_exists
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'international_settings'
    AND column_name = 'drafts';

  RAISE NOTICE 'colonne drafts : %', v_exists;
  IF v_exists = 0 THEN
    RAISE EXCEPTION 'ECHEC : colonne drafts absente.';
  END IF;
END $$;

COMMIT;
