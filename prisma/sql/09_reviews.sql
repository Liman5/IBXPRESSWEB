-- =============================================================================
-- 09 – Table : reviews
-- Avis et notes laissés par les acheteurs sur les produits
-- Dépend de : 01_profiles.sql, 04_products.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.reviews (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  product_id UUID        NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  rating     SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, product_id)    -- 1 avis par produit par utilisateur
);

-- ─── Index ────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_reviews_product_id ON public.reviews (product_id);

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- Tout le monde peut lire les avis
CREATE POLICY "reviews_public_read"
  ON public.reviews FOR SELECT
  USING (TRUE);

-- Seul l'auteur peut créer / modifier / supprimer son avis
CREATE POLICY "reviews_author_write"
  ON public.reviews FOR ALL
  USING (auth.uid() = user_id);
