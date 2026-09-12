-- =============================================================================
-- 22 – Livraison : transporteurs externes et partenaires (§31)
-- A executer apres 21_seller_delivery_drivers.sql
--
-- Constat honnête : AUCUNE API de partenaire n'est intégrée à ce stade.
-- Ce schéma permet de :
--  - cataloguer les partenaires (actifs/inactifs par pays) ;
--  - enregistrer une expédition confiée à un partenaire, en mode MANUEL
--    (devis saisi par le vendeur, statut mis à jour à la main, référence
--    fournie par le partenaire) ;
--  - brancher plus tard un adapter réel sans changer le modèle de données.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_providers (
  code         TEXT        PRIMARY KEY,
  name         TEXT        NOT NULL,
  kind         TEXT        NOT NULL DEFAULT 'manual'
                           CHECK (kind IN ('manual','local_courier','national','regional','international')),
  country_code TEXT        REFERENCES public.delivery_countries (country_code) ON DELETE SET NULL,
  -- true uniquement lorsqu'un adapter réel est déployé et configuré.
  supports_api BOOLEAN     NOT NULL DEFAULT FALSE,
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.delivery_providers (code, name, kind, country_code, supports_api, is_active, notes)
VALUES
  ('manual', 'Transporteur externe (gestion manuelle)', 'manual', 'TG', FALSE, TRUE,
   'Aucune API intégrée : devis et statuts saisis manuellement par le vendeur ou l''administration.')
ON CONFLICT (code) DO NOTHING;

DROP TRIGGER IF EXISTS trg_delivery_providers_updated_at ON public.delivery_providers;
CREATE TRIGGER trg_delivery_providers_updated_at
  BEFORE UPDATE ON public.delivery_providers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_providers ENABLE ROW LEVEL SECURITY;

-- Catalogue lisible par tout utilisateur authentifié (aucune donnée sensible).
DROP POLICY IF EXISTS "delivery_providers_read" ON public.delivery_providers;
CREATE POLICY "delivery_providers_read"
  ON public.delivery_providers FOR SELECT TO authenticated
  USING (TRUE);

-- ─── Expéditions confiées à un partenaire ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_provider_shipments (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id    UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  provider_code  TEXT          NOT NULL REFERENCES public.delivery_providers (code) ON DELETE RESTRICT,
  /** Référence du partenaire (bordereau, numéro de suivi…). */
  external_ref   TEXT,
  status         TEXT          NOT NULL DEFAULT 'created'
                               CHECK (status IN ('created','quoted','submitted','in_transit','delivered','failed','cancelled')),
  quoted_amount  NUMERIC(14,2) CHECK (quoted_amount IS NULL OR quoted_amount >= 0),
  currency       TEXT          NOT NULL DEFAULT 'XOF',
  tracking_url   TEXT,
  last_sync_at   TIMESTAMPTZ,
  /** Aucune donnée fabriquée : uniquement ce qui a été fourni réellement. */
  payload        JSONB         NOT NULL DEFAULT '{}'::jsonb,
  created_by     UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (delivery_id, provider_code)
);

CREATE INDEX IF NOT EXISTS idx_provider_shipments_delivery
  ON public.delivery_provider_shipments (delivery_id);

DROP TRIGGER IF EXISTS trg_provider_shipments_updated_at ON public.delivery_provider_shipments;
CREATE TRIGGER trg_provider_shipments_updated_at
  BEFORE UPDATE ON public.delivery_provider_shipments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_provider_shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "provider_shipments_read" ON public.delivery_provider_shipments;
CREATE POLICY "provider_shipments_read"
  ON public.delivery_provider_shipments FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

DROP POLICY IF EXISTS "provider_shipments_admin_read" ON public.delivery_provider_shipments;
CREATE POLICY "provider_shipments_admin_read"
  ON public.delivery_provider_shipments FOR SELECT TO authenticated
  USING (public.is_admin());

-- AUCUNE policy d'écriture : tout passe par l'API serveur.
