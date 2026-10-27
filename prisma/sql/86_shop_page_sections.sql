-- =============================================================================
-- 86 – Page BOUTIQUE vendeur  +  MISE A JOUR du type de section « deals »
-- A executer apres 85_category_media.sql
--
-- 1) CORRECTION DE LA CONTRAINTE `kind`  (erreur 23514)
--    La table `page_sections` (migration 84) limite `kind` a une liste de types.
--    Le type « deals » (promotions avec compte a rebours) a ete ajoute APRES :
--    sans cette mise a jour, l'insertion echoue avec
--      ERROR 23514: new row for relation "page_sections" violates check
--                   constraint "page_sections_kind_check"
--    On retire donc la contrainte existante (quel que soit son nom) puis on la
--    recree avec la liste COMPLETE. Rejouable sans risque.
--
-- 2) EMPLACEMENTS DE LA PAGE BOUTIQUE
--    Deux emplacements pour la boutique, appliques a TOUTES les boutiques
--    (`page_ref` vide) :
--      * une banniere AU-DESSUS des produits      (`slot = 'before'`) ;
--      * une promotion de ses articles EN DESSOUS (`slot = 'after'`).
--    Pour une boutique precise, inserez les memes lignes avec
--    `page_ref = '<identifiant de la boutique>'`.
-- =============================================================================

-- ─── 1. La liste des types de section doit etre a jour ───────────────────────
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
    'banner',        -- banniere (image + textes + bouton)
    'promo',         -- bloc mixte : banniere + produits en promotion
    'deals',         -- promotions avec COMPTE A REBOURS
    'products',      -- grille ou rangee de produits
    'categories',    -- tuiles de categories (avec visuels)
    'shops',         -- boutiques
    'category_rows'  -- rayons par categorie
  ));


INSERT INTO public.page_sections (page, page_ref, section_key, label, kind, position, settings)
VALUES
  ('shop','','shop_top_banner','Bannière de la boutique','banner',1,
   '{"placement":"top","maxHeight":240,"slot":"before"}'::jsonb),

  ('shop','','shop_deals','Promotions de la boutique','deals',2,
   '{"productSource":"promo","productLimit":8,"layout":"row","slot":"after"}'::jsonb)
ON CONFLICT (page, page_ref, section_key) DO NOTHING;

-- CONTROLES (lecture seule) :
--   SELECT position, label, kind, is_enabled, settings
--     FROM public.page_sections_for('shop');
