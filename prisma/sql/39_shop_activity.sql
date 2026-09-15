-- =============================================================================
-- 39 – Etat d'activite de la boutique (pause / vacances)
-- A executer apres 38_product_variants.sql
--
-- Ces deux interrupteurs du tableau de bord vendeur n'étaient enregistrés que
-- dans le navigateur : l'état n'était donc ni partagé avec l'application mobile,
-- ni visible par les acheteurs. Deux colonnes suffisent (aucune table nouvelle).
--
--   is_paused     : le vendeur suspend temporairement ses ventes ;
--   is_on_holiday : le vendeur signale une absence (délais allongés).
--
-- La boutique reste consultable : c'est un état d'activité, pas une suppression.
-- =============================================================================

ALTER TABLE public.seller_shop_settings
  ADD COLUMN IF NOT EXISTS is_paused      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_on_holiday  BOOLEAN NOT NULL DEFAULT FALSE;

-- Vérification :
--   select seller_id, is_paused, is_on_holiday from public.seller_shop_settings;
