-- =============================================================================
-- 88 – Nouveau type de section : « composition vedette » (hero)
-- A executer apres 87_placements_category.sql
--
-- POURQUOI
--   La page d'accueil des grands marketplaces est une COMPOSITION : une grande
--   bannière à gauche, une moyenne en haut à droite, deux petites en bas à
--   droite. Elle manquait. On ajoute donc le type `hero` à la liste autorisée.
--
--   Les quatre cases de cette composition lisent des EMPLACEMENTS de la régie
--   existante (top, sponsored, trending, new_products…) : le moteur publicitaire
--   n'est pas retouché, on décide seulement où la page les affiche.
--
-- Re-executable sans risque.
-- =============================================================================

-- On repart de la contrainte réellement présente (son nom n'est pas supposé).
DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.page_sections'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.page_sections DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.page_sections
  ADD CONSTRAINT page_sections_kind_check
  CHECK (kind IN (
    'hero',
    'banner',
    'promo',
    'deals',
    'products',
    'categories',
    'shops',
    'category_rows'
  ));

-- CONTROLE (lecture seule) :
--   SELECT pg_get_constraintdef(oid)
--     FROM pg_constraint
--    WHERE conrelid = 'public.page_sections'::regclass AND contype = 'c';
