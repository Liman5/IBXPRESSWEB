-- =============================================================================
-- 138 – SCÈNE ÉDITABLE DE LA PAGE INTERNATIONALE (stickers + textes)
--
-- La page internationale n'affiche plus une « bannière » : elle affiche une
-- SCÈNE, c'est-à-dire des calques libres posés DANS le dégradé.
--
--   · `draft`     : version en cours d'édition dans le studio (admin) ;
--   · `published` : version servie aux applications (web + mobile).
--
-- Publier = copier `draft` dans `published`. Tant que ce n'est pas fait, les
-- utilisateurs ne voient rien changer : on peut donc préparer tranquillement.
--
-- Les positions sont en POURCENTAGE (0-100) de la zone du dégradé : le même
-- contenu se place correctement sur un téléphone comme sur un écran d'ordinateur.
--
-- IDEMPOTENTE.
-- =============================================================================

BEGIN;

ALTER TABLE public.international_settings
  ADD COLUMN IF NOT EXISTS draft     JSONB,
  ADD COLUMN IF NOT EXISTS published JSONB;

DO $$
DECLARE
  v_cols INT;
BEGIN
  SELECT count(*) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'international_settings'
    AND column_name IN ('draft', 'published');

  RAISE NOTICE 'colonnes scene presentes : % / 2', v_cols;
  IF v_cols < 2 THEN
    RAISE EXCEPTION 'ECHEC : colonnes draft/published manquantes.';
  END IF;
END $$;

COMMIT;
