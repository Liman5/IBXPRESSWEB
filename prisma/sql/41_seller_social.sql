-- =============================================================================
-- 41 – Abonnements et notes des vendeurs
-- A executer apres 40_product_badges.sql
--
-- La fiche produit permet à l'acheteur de noter le produit (`reviews`, déjà
-- existante depuis 09_reviews.sql), mais aussi de S'ABONNER au vendeur et de
-- NOTER le vendeur. Ces deux besoins n'avaient aucune table : les boutons
-- n'auraient donc rien enregistré.
-- =============================================================================

-- ─── Abonnements ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_follows (
  user_id     UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  seller_id   UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, seller_id)
);

CREATE INDEX IF NOT EXISTS idx_seller_follows_seller ON public.seller_follows (seller_id);

ALTER TABLE public.seller_follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "seller_follows_public_read" ON public.seller_follows;
CREATE POLICY "seller_follows_public_read"
  ON public.seller_follows FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "seller_follows_own_write" ON public.seller_follows;
CREATE POLICY "seller_follows_own_write"
  ON public.seller_follows FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ─── Notes du vendeur ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_ratings (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  seller_id   UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  rating      SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, seller_id)   -- une note par vendeur et par acheteur
);

CREATE INDEX IF NOT EXISTS idx_seller_ratings_seller ON public.seller_ratings (seller_id);

DROP TRIGGER IF EXISTS trg_seller_ratings_updated_at ON public.seller_ratings;
CREATE TRIGGER trg_seller_ratings_updated_at
  BEFORE UPDATE ON public.seller_ratings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.seller_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "seller_ratings_public_read" ON public.seller_ratings;
CREATE POLICY "seller_ratings_public_read"
  ON public.seller_ratings FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "seller_ratings_own_write" ON public.seller_ratings;
CREATE POLICY "seller_ratings_own_write"
  ON public.seller_ratings FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Vérification :
--   select count(*) from public.seller_follows;
--   select count(*) from public.seller_ratings;
