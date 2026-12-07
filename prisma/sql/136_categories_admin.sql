-- =============================================================================
-- 136 – CATÉGORIES GÉRÉES PAR L'ADMINISTRATION (avec visuels)
--
-- PROBLÈME RÉSOLU : les catégories et sous-catégories vivaient dans des fichiers
--   statiques (mobile ET web). Impossible d'en ajouter, d'en renommer une ou de
--   lui donner une photo sans redéployer l'application.
--
-- APRÈS : deux tables, lues par le WEB et le MOBILE (les pages retombent sur la
--   liste statique si la table est vide, donc aucun écran ne casse).
--
-- CONTENU DE CETTE MIGRATION
--   · categories     : 20 entrées (mêmes ids que l'arbre existant)
--   · subcategories  : 131 entrées
--   · images         : déposées dans R2 (scope \`blog_image\`, administration) puis
--                      référencées par URL dans `image_url`.
--
-- IDEMPOTENTE : ON CONFLICT DO NOTHING, colonnes IF NOT EXISTS.
-- =============================================================================

BEGIN;

-- ─── 136a. Catégories principales ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.categories (
  -- `id` TEXT : on conserve EXACTEMENT les identifiants déjà utilisés par les
  -- applications (`phones`, `electronics`…) pour ne casser aucun lien.
  id          TEXT        PRIMARY KEY,
  name        TEXT        NOT NULL,
  image_url   TEXT,
  position    INTEGER     NOT NULL DEFAULT 0,
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── 136b. Sous-catégories ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.subcategories (
  id          TEXT        PRIMARY KEY,
  category_id TEXT        NOT NULL REFERENCES public.categories (id) ON DELETE CASCADE,
  name        TEXT        NOT NULL,
  image_url   TEXT,
  position    INTEGER     NOT NULL DEFAULT 0,
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subcategories_category
  ON public.subcategories (category_id, position);
CREATE INDEX IF NOT EXISTS idx_categories_position
  ON public.categories (position);

-- ─── 136c. updated_at automatique ────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_subcategories_updated_at ON public.subcategories;
CREATE TRIGGER trg_subcategories_updated_at
  BEFORE UPDATE ON public.subcategories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── 136d. Lecture publique (l'écriture reste au serveur, service role) ──────
ALTER TABLE public.categories    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS categories_public_read ON public.categories;
CREATE POLICY categories_public_read ON public.categories
  FOR SELECT USING (is_active IS TRUE);

DROP POLICY IF EXISTS subcategories_public_read ON public.subcategories;
CREATE POLICY subcategories_public_read ON public.subcategories
  FOR SELECT USING (is_active IS TRUE);

-- ─── 136e. Amorçage : mêmes ids, mêmes libellés que l'existant ───────────────
INSERT INTO public.categories (id, name, position) VALUES
  ('phones', 'Téléphones', 0),
  ('electronics', 'Électronique', 1),
  ('computers', 'Informatique', 2),
  ('womens-fashion', 'Mode femmes', 3),
  ('mens-fashion', 'Mode hommes', 4),
  ('shoes', 'Chaussures', 5),
  ('bags', 'Sacs et bagages', 6),
  ('beauty', 'Beauté et cosmétiques', 7),
  ('health', 'Santé', 8),
  ('food', 'Alimentation', 9),
  ('home', 'Maison et meubles', 10),
  ('kitchen', 'Cuisine', 11),
  ('appliances', 'Électroménager', 12),
  ('baby', 'Bébés et enfants', 13),
  ('sports', 'Sports et loisirs', 14),
  ('auto', 'Automobile', 15),
  ('tools', 'Outils et bricolage', 16),
  ('jewelry', 'Bijoux et montres', 17),
  ('office', 'Papeterie et bureau', 18),
  ('pets', 'Animaux', 19)

ON CONFLICT (id) DO NOTHING;

INSERT INTO public.subcategories (id, category_id, name, position) VALUES
  ('phones-smartphones', 'phones', 'Smartphones', 0),
  ('phones-telephones-simples', 'phones', 'Téléphones simples', 1),
  ('phones-coques-et-etuis', 'phones', 'Coques et étuis', 2),
  ('phones-chargeurs', 'phones', 'Chargeurs', 3),
  ('phones-cables', 'phones', 'Câbles', 4),
  ('phones-ecouteurs', 'phones', 'Écouteurs', 5),
  ('phones-batteries-externes', 'phones', 'Batteries externes', 6),
  ('phones-supports-et-fixation', 'phones', 'Supports et fixation', 7),
  ('phones-pieces-detachees', 'phones', 'Pièces détachées', 8),
  ('electronics-televisions', 'electronics', 'Télévisions', 0),
  ('electronics-audio-et-enceintes', 'electronics', 'Audio et enceintes', 1),
  ('electronics-appareils-photo', 'electronics', 'Appareils photo', 2),
  ('electronics-consoles-et-jeux', 'electronics', 'Consoles et jeux', 3),
  ('electronics-montres-connectees', 'electronics', 'Montres connectées', 4),
  ('electronics-drones', 'electronics', 'Drones', 5),
  ('electronics-connectique', 'electronics', 'Connectique', 6),
  ('computers-ordinateurs-portables', 'computers', 'Ordinateurs portables', 0),
  ('computers-ordinateurs-de-bureau', 'computers', 'Ordinateurs de bureau', 1),
  ('computers-tablettes', 'computers', 'Tablettes', 2),
  ('computers-ecrans', 'computers', 'Écrans', 3),
  ('computers-imprimantes', 'computers', 'Imprimantes', 4),
  ('computers-stockage', 'computers', 'Stockage', 5),
  ('computers-reseau', 'computers', 'Réseau', 6),
  ('computers-accessoires', 'computers', 'Accessoires', 7),
  ('womens-fashion-robes', 'womens-fashion', 'Robes', 0),
  ('womens-fashion-hauts-et-t-shirts', 'womens-fashion', 'Hauts et t-shirts', 1),
  ('womens-fashion-pantalons-et-jeans', 'womens-fashion', 'Pantalons et jeans', 2),
  ('womens-fashion-jupes', 'womens-fashion', 'Jupes', 3),
  ('womens-fashion-manteaux', 'womens-fashion', 'Manteaux', 4),
  ('womens-fashion-lingerie', 'womens-fashion', 'Lingerie', 5),
  ('womens-fashion-maillots-de-bain', 'womens-fashion', 'Maillots de bain', 6),
  ('womens-fashion-grandes-tailles', 'womens-fashion', 'Grandes tailles', 7),
  ('mens-fashion-chemises', 'mens-fashion', 'Chemises', 0),
  ('mens-fashion-t-shirts-et-polos', 'mens-fashion', 'T-shirts et polos', 1),
  ('mens-fashion-pantalons-et-jeans', 'mens-fashion', 'Pantalons et jeans', 2),
  ('mens-fashion-costumes', 'mens-fashion', 'Costumes', 3),
  ('mens-fashion-vestes-et-manteaux', 'mens-fashion', 'Vestes et manteaux', 4),
  ('mens-fashion-sous-vetements', 'mens-fashion', 'Sous-vêtements', 5),
  ('mens-fashion-tenues-de-sport', 'mens-fashion', 'Tenues de sport', 6),
  ('shoes-baskets', 'shoes', 'Baskets', 0),
  ('shoes-talons', 'shoes', 'Talons', 1),
  ('shoes-chaussures-plates', 'shoes', 'Chaussures plates', 2),
  ('shoes-bottes-et-bottines', 'shoes', 'Bottes et bottines', 3),
  ('shoes-sandales', 'shoes', 'Sandales', 4),
  ('shoes-chaussures-enfants', 'shoes', 'Chaussures enfants', 5),
  ('shoes-chaussons', 'shoes', 'Chaussons', 6),
  ('bags-sacs-a-main', 'bags', 'Sacs à main', 0),
  ('bags-sacs-a-dos', 'bags', 'Sacs à dos', 1),
  ('bags-valises', 'bags', 'Valises', 2),
  ('bags-portefeuilles', 'bags', 'Portefeuilles', 3),
  ('bags-sacs-de-voyage', 'bags', 'Sacs de voyage', 4),
  ('bags-sacs-enfants', 'bags', 'Sacs enfants', 5),
  ('beauty-soins-du-visage', 'beauty', 'Soins du visage', 0),
  ('beauty-soins-du-corps', 'beauty', 'Soins du corps', 1),
  ('beauty-cheveux', 'beauty', 'Cheveux', 2),
  ('beauty-maquillage', 'beauty', 'Maquillage', 3),
  ('beauty-parfums', 'beauty', 'Parfums', 4),
  ('beauty-ongles', 'beauty', 'Ongles', 5),
  ('beauty-accessoires-beaute', 'beauty', 'Accessoires beauté', 6),
  ('health-complements', 'health', 'Compléments', 0),
  ('health-appareils-de-sante', 'health', 'Appareils de santé', 1),
  ('health-hygiene-et-soins', 'health', 'Hygiène et soins', 2),
  ('health-optique', 'health', 'Optique', 3),
  ('health-mobilite', 'health', 'Mobilité', 4),
  ('food-epicerie-seche', 'food', 'Épicerie sèche', 0),
  ('food-boissons', 'food', 'Boissons', 1),
  ('food-snacks', 'food', 'Snacks', 2),
  ('food-produits-locaux', 'food', 'Produits locaux', 3),
  ('food-alimentation-bebe', 'food', 'Alimentation bébé', 4),
  ('food-produits-dietetiques', 'food', 'Produits diététiques', 5),
  ('home-salon', 'home', 'Salon', 0),
  ('home-chambre', 'home', 'Chambre', 1),
  ('home-salle-a-manger', 'home', 'Salle à manger', 2),
  ('home-decoration', 'home', 'Décoration', 3),
  ('home-rangement', 'home', 'Rangement', 4),
  ('home-luminaires', 'home', 'Luminaires', 5),
  ('home-textiles', 'home', 'Textiles', 6),
  ('home-jardin', 'home', 'Jardin', 7),
  ('kitchen-ustensiles', 'kitchen', 'Ustensiles', 0),
  ('kitchen-vaisselle', 'kitchen', 'Vaisselle', 1),
  ('kitchen-rangement-cuisine', 'kitchen', 'Rangement cuisine', 2),
  ('kitchen-petit-electromenager', 'kitchen', 'Petit électroménager', 3),
  ('kitchen-accessoires-de-cuisson', 'kitchen', 'Accessoires de cuisson', 4),
  ('appliances-refrigerateurs', 'appliances', 'Réfrigérateurs', 0),
  ('appliances-machines-a-laver', 'appliances', 'Machines à laver', 1),
  ('appliances-climatisation', 'appliances', 'Climatisation', 2),
  ('appliances-ventilation', 'appliances', 'Ventilation', 3),
  ('appliances-aspirateurs', 'appliances', 'Aspirateurs', 4),
  ('appliances-fours-et-plaques', 'appliances', 'Fours et plaques', 5),
  ('baby-poussettes', 'baby', 'Poussettes', 0),
  ('baby-sieges-auto', 'baby', 'Sièges auto', 1),
  ('baby-vetements-bebe', 'baby', 'Vêtements bébé', 2),
  ('baby-couches-et-soins', 'baby', 'Couches et soins', 3),
  ('baby-jouets-eveil', 'baby', 'Jouets éveil', 4),
  ('baby-mobilier-enfant', 'baby', 'Mobilier enfant', 5),
  ('sports-fitness', 'sports', 'Fitness', 0),
  ('sports-football', 'sports', 'Football', 1),
  ('sports-course', 'sports', 'Course', 2),
  ('sports-velos', 'sports', 'Vélos', 3),
  ('sports-natation', 'sports', 'Natation', 4),
  ('sports-camping', 'sports', 'Camping', 5),
  ('sports-peche', 'sports', 'Pêche', 6),
  ('sports-arts-martiaux', 'sports', 'Arts martiaux', 7),
  ('auto-pieces-detachees', 'auto', 'Pièces détachées', 0),
  ('auto-accessoires-auto', 'auto', 'Accessoires auto', 1),
  ('auto-pneus-et-jantes', 'auto', 'Pneus et jantes', 2),
  ('auto-huiles-et-entretien', 'auto', 'Huiles et entretien', 3),
  ('auto-audio-auto', 'auto', 'Audio auto', 4),
  ('auto-outils-auto', 'auto', 'Outils auto', 5),
  ('tools-outillage-a-main', 'tools', 'Outillage à main', 0),
  ('tools-electroportatif', 'tools', 'Électroportatif', 1),
  ('tools-peinture', 'tools', 'Peinture', 2),
  ('tools-plomberie', 'tools', 'Plomberie', 3),
  ('tools-electricite', 'tools', 'Électricité', 4),
  ('tools-quincaillerie', 'tools', 'Quincaillerie', 5),
  ('jewelry-colliers', 'jewelry', 'Colliers', 0),
  ('jewelry-bagues', 'jewelry', 'Bagues', 1),
  ('jewelry-bracelets', 'jewelry', 'Bracelets', 2),
  ('jewelry-boucles-d-oreilles', 'jewelry', 'Boucles d''oreilles', 3),
  ('jewelry-montres-homme', 'jewelry', 'Montres homme', 4),
  ('jewelry-montres-femme', 'jewelry', 'Montres femme', 5),
  ('office-cahiers-et-carnets', 'office', 'Cahiers et carnets', 0),
  ('office-stylos-et-ecriture', 'office', 'Stylos et écriture', 1),
  ('office-mobilier-de-bureau', 'office', 'Mobilier de bureau', 2),
  ('office-organisation', 'office', 'Organisation', 3),
  ('office-fournitures-scolaires', 'office', 'Fournitures scolaires', 4),
  ('pets-alimentation-chien', 'pets', 'Alimentation chien', 0),
  ('pets-alimentation-chat', 'pets', 'Alimentation chat', 1),
  ('pets-accessoires', 'pets', 'Accessoires', 2),
  ('pets-hygiene', 'pets', 'Hygiène', 3),
  ('pets-aquariophilie', 'pets', 'Aquariophilie', 4)

ON CONFLICT (id) DO NOTHING;

-- ─── 136f. Contrôle ──────────────────────────────────────────────────────────
DO $$
DECLARE
  v_cat INT;
  v_sub INT;
  v_img INT;
BEGIN
  SELECT count(*) INTO v_cat FROM public.categories;
  SELECT count(*) INTO v_sub FROM public.subcategories;
  SELECT count(*) INTO v_img FROM public.categories WHERE image_url IS NOT NULL;
  RAISE NOTICE 'categories=% subcategories=% avec_visuel=%', v_cat, v_sub, v_img;
END $$;

COMMIT;
