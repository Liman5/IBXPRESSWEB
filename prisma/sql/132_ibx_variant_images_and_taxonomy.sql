-- ═══════════════════════════════════════════════════════════════════════════
-- 132_ibx_variant_images_and_taxonomy.sql
--
-- Deux manques pointés par la revue fonctionnelle, corrigés ici SANS toucher
-- aux migrations 130/131 ni réécrire une table existante :
--
--  1) IMAGES DE VARIANTES — une couleur/une taille doit pouvoir montrer SA
--     photo. On ajoute `product_variants.image_url` (référence R2 existante,
--     aucune copie binaire, aucun nouveau système de stockage).
--
--  2) TAXONOMIE — `products` ne savait décrire que `category`. Une MARQUE n'est
--     pas une catégorie (Motorola ≠ téléphone). On ajoute donc :
--       · `public.product_brands` (référentiel de marques, slug unique) ;
--       · `products.brand_id` (FK vers la marque) ;
--       · `products.subcategory` (texte libre encadré) ;
--       · `products.tags TEXT[]` + index GIN (recherche par mot-clé).
--
-- Idempotent : réexécutable sans erreur. Aucune donnée supprimée.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Images de variantes ─────────────────────────────────────────────────
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS image_url TEXT;

COMMENT ON COLUMN public.product_variants.image_url IS
  'URL publique R2 de la photo représentant cette variante (ex. couleur). NULL = photo générale du produit.';

-- ─── 2. Référentiel de marques ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.product_brands (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       TEXT        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  slug       TEXT        NOT NULL UNIQUE CHECK (length(btrim(slug)) BETWEEN 1 AND 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_brands_slug ON public.product_brands (slug);

ALTER TABLE public.product_brands ENABLE ROW LEVEL SECURITY;

-- Lecture publique : une marque n'est pas une donnée sensible.
DROP POLICY IF EXISTS product_brands_public_read ON public.product_brands;
CREATE POLICY product_brands_public_read
  ON public.product_brands FOR SELECT
  USING (TRUE);

-- Écriture réservée au serveur (service_role) : la création de marque passe par
-- le backend qui normalise et déduplique. Aucune écriture cliente.
REVOKE ALL ON public.product_brands FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_brands TO anon, authenticated;
GRANT ALL ON public.product_brands TO service_role;

-- ─── 3. Colonnes de taxonomie sur `products` ────────────────────────────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS brand_id    UUID REFERENCES public.product_brands (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory TEXT,
  ADD COLUMN IF NOT EXISTS tags        TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_products_brand_id    ON public.products (brand_id);
CREATE INDEX IF NOT EXISTS idx_products_subcategory ON public.products (subcategory);
CREATE INDEX IF NOT EXISTS idx_products_tags        ON public.products USING GIN (tags);

COMMENT ON COLUMN public.products.brand_id IS
  'Marque du produit (Motorola, Samsung…) — DISTINCTE de la catégorie.';
COMMENT ON COLUMN public.products.subcategory IS
  'Sous-catégorie libre (ex. Smartphone), distincte de la marque.';
COMMENT ON COLUMN public.products.tags IS
  'Mots-clés de recherche proposés par IBX AI ou saisis par le vendeur.';

COMMIT;

-- ─── Contrôle automatique ───────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'product_variants'
       AND column_name = 'image_url'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 132 ECHEC : product_variants.image_url absente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'product_brands'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 132 ECHEC : table product_brands absente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'products'
       AND column_name = 'brand_id'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 132 ECHEC : products.brand_id absente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'products'
       AND column_name = 'tags'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 132 ECHEC : products.tags absente.';
  END IF;

  RAISE NOTICE 'CONTROLE 132 OK : images de variantes + taxonomie (marques, sous-categorie, tags) installees.';
END $$;
