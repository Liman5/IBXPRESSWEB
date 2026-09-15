-- =============================================================================
-- 40 – Bandeaux dynamiques des produits
-- A executer apres 39_shop_activity.sql
--
-- Le vendeur peut afficher des bandeaux animés sur ses produits : « Vente flash »,
-- « Livraison offerte », « Plus que 3 », « Nouveau »… Les modèles et leurs règles
-- automatiques sont définis côté serveur (`app/lib/badges/catalog.ts`) ; cette
-- table ne stocke que les CHOIX du vendeur (activation, personnalisation, ciblage).
--
-- Un même modèle peut avoir DEUX lignes : une pour « tous mes produits »
-- (product_id NULL) et une pour un produit précis. La contrainte d'unicité
-- ci-dessous le permet grâce à deux index partiels.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.product_badges (
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id     UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  preset_id     TEXT        NOT NULL,
  scope         TEXT        NOT NULL DEFAULT 'all' CHECK (scope IN ('all','product')),
  product_id    UUID        REFERENCES public.products (id) ON DELETE CASCADE,
  custom_text   TEXT,
  emoji         TEXT,
  animation     TEXT        CHECK (animation IS NULL OR animation IN ('none','pulse','shine','bounce','countdown')),
  enabled       BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- La contrainte est ajoutée SÉPARÉMENT et sous condition : une ré-exécution de
-- ce fichier ne doit jamais échouer (erreur « constraint already exists »).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'product_badges_scope_check'
       AND conrelid = 'public.product_badges'::regclass
  ) THEN
    ALTER TABLE public.product_badges
      ADD CONSTRAINT product_badges_scope_check CHECK (
        (scope = 'product' AND product_id IS NOT NULL)
        OR (scope = 'all' AND product_id IS NULL)
      );
  END IF;
END $$;

-- Un seul réglage par (vendeur, modèle, portée). Deux index partiels car une
-- contrainte UNIQUE classique ne s'applique pas quand product_id est NULL.
CREATE UNIQUE INDEX IF NOT EXISTS product_badges_seller_preset_all_key
  ON public.product_badges (seller_id, preset_id)
  WHERE scope = 'all';

CREATE UNIQUE INDEX IF NOT EXISTS product_badges_seller_preset_product_key
  ON public.product_badges (seller_id, preset_id, product_id)
  WHERE scope = 'product';

CREATE INDEX IF NOT EXISTS idx_product_badges_seller  ON public.product_badges (seller_id, enabled);
CREATE INDEX IF NOT EXISTS idx_product_badges_product ON public.product_badges (product_id);

DROP TRIGGER IF EXISTS trg_product_badges_updated_at ON public.product_badges;
CREATE TRIGGER trg_product_badges_updated_at
  BEFORE UPDATE ON public.product_badges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Sécurité ────────────────────────────────────────────────────────────────
-- Lecture publique : les bandeaux sont affichés aux acheteurs (vitrine, mobile).
-- Écriture réservée au vendeur propriétaire (ou à l'administration).
ALTER TABLE public.product_badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_badges_public_read" ON public.product_badges;
CREATE POLICY "product_badges_public_read"
  ON public.product_badges FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "product_badges_owner_write" ON public.product_badges;
CREATE POLICY "product_badges_owner_write"
  ON public.product_badges FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  )
  WITH CHECK (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- Vérification :
--   select preset_id, scope, custom_text, enabled from public.product_badges;
