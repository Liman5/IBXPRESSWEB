-- =============================================================================
-- 28 – Boutique du vendeur (vitrine + promotions)
-- A executer apres 27_orders_real.sql
--
-- CONTEXTE : `app/my-shop/page.jsx` stocke aujourd'hui la vitrine (bannière,
-- slogan, thème, photos, TikTok Live, moyens de paiement) et les promotions
-- UNIQUEMENT dans le `localStorage` du navigateur. Rien n'est partagé, rien
-- n'est sauvegardé : vider le cache efface la boutique.
--
-- Cette migration rend ces réglages PERSISTANTS et PARTAGÉS entre le site web et
-- l'application mobile, sans rien supprimer côté web (le code web pourra lire/écrire
-- les mêmes tables via /api/seller/shop et /api/seller/promos).
-- =============================================================================

-- ─── Vitrine de la boutique ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_shop_settings (
  seller_id            UUID        PRIMARY KEY REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  banner_url           TEXT,
  tagline              TEXT        NOT NULL DEFAULT 'Bienvenue dans ma boutique',
  theme                TEXT        NOT NULL DEFAULT 'orange'
                                   CHECK (theme IN ('orange','blue','green','purple','rose','amber')),
  tiktok_url           TEXT,
  is_live              BOOLEAN     NOT NULL DEFAULT FALSE,
  location             TEXT,
  location_url         TEXT,
  shop_photos          TEXT[]      NOT NULL DEFAULT '{}',
  -- Moyens de paiement acceptés (mobile money, carte…) : objet libre { moov: true, … }
  payments             JSONB       NOT NULL DEFAULT '{}'::jsonb,
  response_time        TEXT,
  country              TEXT,
  country_code         TEXT        NOT NULL DEFAULT 'TG',
  verified             BOOLEAN     NOT NULL DEFAULT FALSE,
  -- Annonces de livraison affichées sur la boutique
  delivery_min_days    INTEGER     CHECK (delivery_min_days IS NULL OR delivery_min_days >= 0),
  delivery_max_days    INTEGER     CHECK (delivery_max_days IS NULL OR delivery_max_days >= 0),
  delivery_zones       TEXT,
  free_delivery_above  NUMERIC(12,2) CHECK (free_delivery_above IS NULL OR free_delivery_above >= 0),
  notes                TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_seller_shop_settings_updated_at ON public.seller_shop_settings;
CREATE TRIGGER trg_seller_shop_settings_updated_at
  BEFORE UPDATE ON public.seller_shop_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Promotions ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_promos (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id   UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  promo_type  TEXT        NOT NULL DEFAULT 'flash'
                          CHECK (promo_type IN ('flash','coupon','bundle')),
  label       TEXT        NOT NULL,
  discount    INTEGER     NOT NULL DEFAULT 10 CHECK (discount > 0 AND discount <= 100),
  code        TEXT,
  min_order   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (min_order >= 0),
  -- Vide = la promotion s'applique à tous les produits du vendeur.
  product_ids UUID[]      NOT NULL DEFAULT '{}',
  end_date    DATE,
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seller_promos_seller ON public.seller_promos (seller_id, is_active);

DROP TRIGGER IF EXISTS trg_seller_promos_updated_at ON public.seller_promos;
CREATE TRIGGER trg_seller_promos_updated_at
  BEFORE UPDATE ON public.seller_promos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Sécurité : lecture publique, écriture réservée au vendeur propriétaire ──
ALTER TABLE public.seller_shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_promos        ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "seller_shop_settings_public_read" ON public.seller_shop_settings;
CREATE POLICY "seller_shop_settings_public_read"
  ON public.seller_shop_settings FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "seller_shop_settings_owner_write" ON public.seller_shop_settings;
CREATE POLICY "seller_shop_settings_owner_write"
  ON public.seller_shop_settings FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  )
  WITH CHECK (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "seller_promos_public_read" ON public.seller_promos;
CREATE POLICY "seller_promos_public_read"
  ON public.seller_promos FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "seller_promos_owner_write" ON public.seller_promos;
CREATE POLICY "seller_promos_owner_write"
  ON public.seller_promos FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  )
  WITH CHECK (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );
