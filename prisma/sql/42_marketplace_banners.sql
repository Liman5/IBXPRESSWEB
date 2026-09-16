-- =============================================================================
-- 42 – Marketplace : bannières, campagnes vendeurs, produits sponsorisés
-- A executer apres 41_seller_social.sql
--
-- OBJECTIF
--   * l'ADMIN peut placer des bannières horizontales dans les sections du
--     marketplace (publicité ou mise en avant de produits) ;
--   * le VENDEUR peut soumettre une campagne de sponsoring : la bannière
--     apparaît automatiquement **une fois la campagne validée par l'admin** ;
--   * les produits peuvent être marqués « sponsorisés » (section dédiée).
--
-- ⚠️ HONNÊTETÉ : aucun prestataire de paiement n'est connecté. Le statut « loué »
-- d'une campagne est donc validé MANUELLEMENT par l'administration
-- (`status = 'approved'`) ; aucune somme n'est encaissée automatiquement.
-- =============================================================================

-- ─── Bannières du marketplace ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.marketplace_banners (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  placement    TEXT        NOT NULL DEFAULT 'top'
                           CHECK (placement IN (
                             'top','sponsored','trending','new_products',
                             'top_categories','mid','random_category','bottom'
                           )),
  kind         TEXT        NOT NULL DEFAULT 'admin_ad'
                           CHECK (kind IN ('admin_ad','seller_campaign')),
  title        TEXT,
  subtitle     TEXT,
  image_url    TEXT        NOT NULL,
  link_url     TEXT,
  seller_id    UUID        REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  campaign_id  UUID,
  position     INTEGER     NOT NULL DEFAULT 0,
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  starts_at    TIMESTAMPTZ,
  ends_at      TIMESTAMPTZ,
  created_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_banners_placement
  ON public.marketplace_banners (placement, position)
  WHERE is_active;

DROP TRIGGER IF EXISTS trg_marketplace_banners_updated_at ON public.marketplace_banners;
CREATE TRIGGER trg_marketplace_banners_updated_at
  BEFORE UPDATE ON public.marketplace_banners
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Campagnes de sponsoring soumises par les vendeurs ───────────────────────
CREATE TABLE IF NOT EXISTS public.seller_campaigns (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id    UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  title        TEXT        NOT NULL,
  subtitle     TEXT,
  image_url    TEXT        NOT NULL,
  link_url     TEXT,
  placement    TEXT        NOT NULL DEFAULT 'sponsored'
                           CHECK (placement IN ('top','sponsored','trending','new_products','mid','bottom')),
  -- Aucune publication sans validation de l'administration.
  status       TEXT        NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending','approved','rejected','ended')),
  starts_at    DATE,
  ends_at      DATE,
  amount_note  TEXT,
  admin_note   TEXT,
  reviewed_by  UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seller_campaigns_seller ON public.seller_campaigns (seller_id, status);
CREATE INDEX IF NOT EXISTS idx_seller_campaigns_status ON public.seller_campaigns (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_seller_campaigns_updated_at ON public.seller_campaigns;
CREATE TRIGGER trg_seller_campaigns_updated_at
  BEFORE UPDATE ON public.seller_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Lien bannière → campagne (ajouté après la création de `seller_campaigns`).
ALTER TABLE public.marketplace_banners DROP CONSTRAINT IF EXISTS marketplace_banners_campaign_fk;
ALTER TABLE public.marketplace_banners
  ADD CONSTRAINT marketplace_banners_campaign_fk
  FOREIGN KEY (campaign_id) REFERENCES public.seller_campaigns (id) ON DELETE CASCADE;

-- ─── Produits sponsorisés ────────────────────────────────────────────────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_sponsored    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sponsored_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_products_sponsored
  ON public.products (created_at DESC)
  WHERE is_sponsored AND is_active;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.marketplace_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_campaigns    ENABLE ROW LEVEL SECURITY;

-- Bannières : lecture publique (affichées aux acheteurs), écriture admin.
DROP POLICY IF EXISTS "marketplace_banners_public_read" ON public.marketplace_banners;
CREATE POLICY "marketplace_banners_public_read"
  ON public.marketplace_banners FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "marketplace_banners_admin_write" ON public.marketplace_banners;
CREATE POLICY "marketplace_banners_admin_write"
  ON public.marketplace_banners FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Campagnes : le vendeur ne voit que les siennes, l'admin voit tout.
DROP POLICY IF EXISTS "seller_campaigns_owner_read" ON public.seller_campaigns;
CREATE POLICY "seller_campaigns_owner_read"
  ON public.seller_campaigns FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "seller_campaigns_owner_insert" ON public.seller_campaigns;
CREATE POLICY "seller_campaigns_owner_insert"
  ON public.seller_campaigns FOR INSERT TO authenticated
  WITH CHECK (
    seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- Aucune mise à jour libre : le statut est changé par le serveur (admin), afin
-- qu'un vendeur ne puisse jamais s'auto-approuver.
DROP POLICY IF EXISTS "seller_campaigns_admin_update" ON public.seller_campaigns;
CREATE POLICY "seller_campaigns_admin_update"
  ON public.seller_campaigns FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Vérification :
--   select placement, count(*) from public.marketplace_banners group by 1;
--   select status, count(*) from public.seller_campaigns group by 1;
--   select count(*) from public.products where is_sponsored;
