-- =============================================================================
-- 38 – Produits : champs marketplace, attributs et variantes
-- A executer apres 37_product_media.sql
--
-- OBJECTIF : permettre au formulaire vendeur (web et mobile) de publier un
-- produit COMPLET et réellement présent dans le marketplace, sans dupliquer les
-- structures existantes :
--   * `products` (migration 04) est COMPLÉTÉE (aucune table recréée) ;
--   * les ATTRIBUTS (matière, modèle, capacité…) vont dans `products.attributes`
--     (JSONB) : extensible, aucune catégorie codée en dur ;
--   * les VARIANTES (taille/couleur/pointure… avec stock et prix propres) vont
--     dans une table dédiée `product_variants` : relationnel, indexé, vendable.
-- =============================================================================

-- ─── Champs manquants du produit ─────────────────────────────────────────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku                TEXT,
  ADD COLUMN IF NOT EXISTS subcategory        TEXT,
  ADD COLUMN IF NOT EXISTS delivery_days      INTEGER
    CHECK (delivery_days IS NULL OR (delivery_days >= 0 AND delivery_days <= 365)),
  ADD COLUMN IF NOT EXISTS free_shipping      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS shipping_cost      NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (shipping_cost >= 0),
  -- Défilement automatique du carrousel sur la fiche produit (réglable par le vendeur)
  ADD COLUMN IF NOT EXISTS carousel_autoplay  BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS views_count        INTEGER NOT NULL DEFAULT 0
    CHECK (views_count >= 0),
  ADD COLUMN IF NOT EXISTS tags               TEXT[] NOT NULL DEFAULT '{}',
  -- Attributs libres : { "matiere": "coton", "capacite": "128 Go" }
  ADD COLUMN IF NOT EXISTS attributes         JSONB  NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_products_active_created
  ON public.products (is_active, created_at DESC);

-- ─── Variantes ───────────────────────────────────────────────────────────────
-- Exemples couverts SANS coder de catégorie en dur :
--   T-shirt noir / M  → option1_value = 'Noir',   option2_value = 'M'
--   Chaussure / 42    → option1_value = '42'
--   Téléphone 128 Go  → option1_value = '128 Go'
-- Les NOMS des options (Couleur/Taille/Pointure/Capacité) sont portés par
-- `option*_name` : le vendeur les définit librement pour son produit.
CREATE TABLE IF NOT EXISTS public.product_variants (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id     UUID          NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  sku            TEXT,
  option1_name   TEXT,
  option1_value  TEXT,
  option2_name   TEXT,
  option2_value  TEXT,
  option3_name   TEXT,
  option3_value  TEXT,
  -- Prix : NULL = on utilise le prix du produit.
  price          NUMERIC(12,2) CHECK (price IS NULL OR price >= 0),
  old_price      NUMERIC(12,2) CHECK (old_price IS NULL OR old_price >= 0),
  stock          INTEGER       NOT NULL DEFAULT 0 CHECK (stock >= 0),
  is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
  position       INTEGER       NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product
  ON public.product_variants (product_id, position);

DROP TRIGGER IF EXISTS trg_product_variants_updated_at ON public.product_variants;
CREATE TRIGGER trg_product_variants_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Sécurité ────────────────────────────────────────────────────────────────
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_variants_public_read" ON public.product_variants;
CREATE POLICY "product_variants_public_read"
  ON public.product_variants FOR SELECT
  USING (TRUE);

-- Écriture réservée au vendeur propriétaire (le serveur revérifie de toute façon).
DROP POLICY IF EXISTS "product_variants_owner_write" ON public.product_variants;
CREATE POLICY "product_variants_owner_write"
  ON public.product_variants FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR product_id IN (
      SELECT p.id FROM public.products p
      WHERE p.seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR product_id IN (
      SELECT p.id FROM public.products p
      WHERE p.seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
    )
  );

-- Vérification :
--   select column_name from information_schema.columns where table_name = 'products'
--    and column_name in ('sku','subcategory','delivery_days','free_shipping','carousel_autoplay','views_count','attributes');
--   select count(*) from public.product_variants;
