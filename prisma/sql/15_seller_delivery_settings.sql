-- =============================================================================
-- 15 – Livraison : Configuration vendeur (§2, §3, §6)
-- A executer apres 14_delivery_drivers.sql
--
-- Un vendeur peut proposer plusieurs modes simultanement (livraison IBXpress,
-- son equipe, transporteur externe, point relais, retrait). Il definit ses
-- zones, ses tarifs (5 modeles) et son point de collecte.
--
-- RLS : isolation stricte. Le vendeur A ne peut jamais lire ni ecrire les
-- donnees du vendeur B (test obligatoire §38).
-- =============================================================================

-- ─── Parametres de livraison du vendeur ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_delivery_settings (
  id                     UUID                              PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id              UUID                              NOT NULL UNIQUE REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  enabled_modes          public.delivery_mode_enum[]       NOT NULL DEFAULT '{}',
  default_mode           public.delivery_mode_enum         NOT NULL DEFAULT 'seller_pickup',
  supports_local         BOOLEAN                           NOT NULL DEFAULT TRUE,
  supports_national      BOOLEAN                           NOT NULL DEFAULT FALSE,
  supports_international BOOLEAN                           NOT NULL DEFAULT FALSE,
  country_code           TEXT                              NOT NULL DEFAULT 'TG' REFERENCES public.delivery_countries (country_code),
  currency               TEXT                              NOT NULL DEFAULT 'XOF',
  min_days               INTEGER                           NOT NULL DEFAULT 1 CHECK (min_days >= 0),
  max_days               INTEGER                           NOT NULL DEFAULT 5 CHECK (max_days >= 0),
  default_rate_model     public.delivery_rate_model_enum   NOT NULL DEFAULT 'seller_flat',
  free_delivery_above    NUMERIC(14,2),
  accepts_cod            BOOLEAN                           NOT NULL DEFAULT FALSE,
  requires_quote         BOOLEAN                           NOT NULL DEFAULT FALSE,
  notes                  TEXT,
  created_at             TIMESTAMPTZ                       NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ                       NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_seller_delivery_settings_updated_at ON public.seller_delivery_settings;
CREATE TRIGGER trg_seller_delivery_settings_updated_at
  BEFORE UPDATE ON public.seller_delivery_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Point de collecte du vendeur (§6) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_pickup_points (
  id            UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id     UUID          NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  label         TEXT          NOT NULL,
  contact_name  TEXT,
  contact_phone TEXT,
  address_line  TEXT          NOT NULL,
  city          TEXT,
  country_code  TEXT          NOT NULL DEFAULT 'TG' REFERENCES public.delivery_countries (country_code),
  lat           NUMERIC(10,7),
  lng           NUMERIC(10,7),
  instructions  TEXT,
  is_default    BOOLEAN       NOT NULL DEFAULT FALSE,
  is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seller_pickup_points_seller ON public.seller_pickup_points (seller_id);

-- ─── Zones desservies par le vendeur ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_zones (
  id             UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id      UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  coverage_level TEXT        NOT NULL DEFAULT 'local' CHECK (coverage_level IN ('local','national','international')),
  country_code   TEXT        NOT NULL DEFAULT 'TG' REFERENCES public.delivery_countries (country_code),
  city_id        UUID        REFERENCES public.delivery_cities (id) ON DELETE SET NULL,
  name           TEXT        NOT NULL,
  zone_code      TEXT,
  min_days       INTEGER     CHECK (min_days >= 0),
  max_days       INTEGER     CHECK (max_days >= 0),
  is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (seller_id, name)
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_seller  ON public.delivery_zones (seller_id);
CREATE INDEX IF NOT EXISTS idx_delivery_zones_country ON public.delivery_zones (country_code);

DROP TRIGGER IF EXISTS trg_delivery_zones_updated_at ON public.delivery_zones;
CREATE TRIGGER trg_delivery_zones_updated_at
  BEFORE UPDATE ON public.delivery_zones
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Tarifs de livraison (§3 : 5 modeles) ────────────────────────────────────
-- Aucun montant n'est code en dur dans l'application : le calcul est fait cote
-- serveur a partir de ces lignes (app/lib/delivery/pricing.ts) puis, en
-- Phase 8, complete par le provider cartographique (distance/duree).
CREATE TABLE IF NOT EXISTS public.delivery_rates (
  id               UUID                            PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id        UUID                            NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  zone_id          UUID                            REFERENCES public.delivery_zones (id) ON DELETE CASCADE,
  mode             public.delivery_mode_enum       NOT NULL DEFAULT 'ibxpress_driver',
  rate_model       public.delivery_rate_model_enum NOT NULL DEFAULT 'seller_flat',
  flat_amount      NUMERIC(14,2),                  -- modeles 2 (vendeur) et 3 (zone)
  base_amount      NUMERIC(14,2),                  -- modele 4 : prix de base
  price_per_km     NUMERIC(14,2),                  -- modele 4
  price_per_kg     NUMERIC(14,2),                  -- modele 4 : supplement poids
  min_amount       NUMERIC(14,2),
  max_amount       NUMERIC(14,2),
  max_weight_kg    NUMERIC(10,2),
  max_parcel_value NUMERIC(14,2),
  currency         TEXT                            NOT NULL DEFAULT 'XOF',
  provider_id      UUID,                           -- Phase 11 : partenaire externe (FK ajoutee plus tard)
  is_active        BOOLEAN                         NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ                     NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ                     NOT NULL DEFAULT NOW()
);

-- Unicité (seller_id, zone_id, mode) : contrainte NON utilisable telle quelle car
-- PostgreSQL considere deux NULL comme distincts. On utilise donc deux index
-- partiels, compatibles avec toutes les versions de PostgreSQL.
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_rates_zone_mode
  ON public.delivery_rates (seller_id, zone_id, mode)
  WHERE zone_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_rates_global_mode
  ON public.delivery_rates (seller_id, mode)
  WHERE zone_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_rates_seller ON public.delivery_rates (seller_id);
CREATE INDEX IF NOT EXISTS idx_delivery_rates_zone   ON public.delivery_rates (zone_id);

DROP TRIGGER IF EXISTS trg_delivery_rates_updated_at ON public.delivery_rates;
CREATE TRIGGER trg_delivery_rates_updated_at
  BEFORE UPDATE ON public.delivery_rates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── RLS : isolation stricte par vendeur ─────────────────────────────────────
ALTER TABLE public.seller_delivery_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_pickup_points     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_zones           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_rates           ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "seller_delivery_settings_owner" ON public.seller_delivery_settings;
CREATE POLICY "seller_delivery_settings_owner"
  ON public.seller_delivery_settings FOR ALL TO authenticated
  USING (public.is_seller_owner(seller_id) OR public.is_admin())
  WITH CHECK (public.is_seller_owner(seller_id) OR public.is_admin());

DROP POLICY IF EXISTS "seller_pickup_points_owner" ON public.seller_pickup_points;
CREATE POLICY "seller_pickup_points_owner"
  ON public.seller_pickup_points FOR ALL TO authenticated
  USING (public.is_seller_owner(seller_id) OR public.is_admin())
  WITH CHECK (public.is_seller_owner(seller_id) OR public.is_admin());

DROP POLICY IF EXISTS "delivery_zones_owner" ON public.delivery_zones;
CREATE POLICY "delivery_zones_owner"
  ON public.delivery_zones FOR ALL TO authenticated
  USING (public.is_seller_owner(seller_id) OR public.is_admin())
  WITH CHECK (public.is_seller_owner(seller_id) OR public.is_admin());

DROP POLICY IF EXISTS "delivery_rates_owner" ON public.delivery_rates;
CREATE POLICY "delivery_rates_owner"
  ON public.delivery_rates FOR ALL TO authenticated
  USING (public.is_seller_owner(seller_id) OR public.is_admin())
  WITH CHECK (public.is_seller_owner(seller_id) OR public.is_admin());

-- NOTE (Phase 3) : la lecture des zones/tarifs actifs par l'acheteur au moment
-- du choix de livraison passera par l'API serveur (donnees filtrees : nom de
-- zone, delai, montant) et non par une policy SELECT publique, afin de ne
-- jamais exposer la grille tarifaire complete d'un vendeur.