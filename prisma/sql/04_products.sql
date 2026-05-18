-- =============================================================================
-- 04 – Table : products
-- Produits publiés par les vendeurs
-- Dépend de : 03_seller_profiles.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.products (
  id          UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id   UUID          NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  name        TEXT          NOT NULL,
  description TEXT,
  price       NUMERIC(12,2) NOT NULL,
  old_price   NUMERIC(12,2),
  image_url   TEXT,
  images      TEXT[]        NOT NULL DEFAULT '{}',
  category    TEXT          NOT NULL,
  stock       INTEGER       NOT NULL DEFAULT 0,
  sold        INTEGER       NOT NULL DEFAULT 0,
  rating      NUMERIC(3,2)  NOT NULL DEFAULT 0,
  is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ─── Index ────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_products_category  ON public.products (category);
CREATE INDEX IF NOT EXISTS idx_products_seller_id ON public.products (seller_id);

-- ─── Trigger : updated_at automatique ────────────────────────────────────────
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- Tout le monde peut lire les produits actifs
CREATE POLICY "products_public_read"
  ON public.products FOR SELECT
  USING (TRUE);

-- Seul le vendeur propriétaire peut créer / modifier / supprimer ses produits
CREATE POLICY "products_seller_write"
  ON public.products FOR ALL
  USING (
    auth.uid() = (
      SELECT user_id FROM public.seller_profiles WHERE id = seller_id
    )
  );
