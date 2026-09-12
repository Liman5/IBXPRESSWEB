-- =============================================================================
-- 16 – Livraison : missions (expéditions) & journal d'événements immuable
-- A executer apres 15_seller_delivery_settings.sql
--
-- Une « mission » (delivery_orders) = une expédition pour UN vendeur d'UNE
-- commande. Une commande multi-vendeurs produit donc plusieurs missions, une
-- par vendeur (voir §6 : point de collecte du vendeur / point de livraison).
--
-- Les montants (delivery_fee, platform_fee, driver_amount...) forment un
-- SNAPSHOT figé à la création : ils ne sont JAMAIS recalculés après paiement
-- (§7). Un trigger empêche toute modification de ces colonnes dès que la
-- mission n'est plus au statut 'created'.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id                     UUID                            PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id               UUID                            NOT NULL REFERENCES public.orders (id) ON DELETE RESTRICT,
  seller_id              UUID                            NOT NULL REFERENCES public.seller_profiles (id) ON DELETE RESTRICT,
  buyer_id               UUID                            NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  mode                   public.delivery_mode_enum       NOT NULL,
  status                 public.delivery_status_enum     NOT NULL DEFAULT 'created',
  country_code           TEXT                            NOT NULL DEFAULT 'TG' REFERENCES public.delivery_countries (country_code),
  coverage_level         TEXT                            NOT NULL DEFAULT 'local' CHECK (coverage_level IN ('local','national','international')),
  zone_id                UUID                            REFERENCES public.delivery_zones (id) ON DELETE SET NULL,
  rate_id                UUID                            REFERENCES public.delivery_rates (id) ON DELETE SET NULL,
  pickup_point_id        UUID                            REFERENCES public.seller_pickup_points (id) ON DELETE SET NULL,

  -- Snapshot du point de collecte (§6) : figé, le vendeur peut déménager ensuite.
  pickup_address         TEXT                            NOT NULL,
  pickup_city            TEXT,
  pickup_lat             NUMERIC(10,7),
  pickup_lng             NUMERIC(10,7),
  pickup_contact_name    TEXT,
  pickup_contact_phone   TEXT,
  pickup_instructions    TEXT,

  -- Snapshot du point de livraison (§5 et §6).
  dropoff_address        TEXT                            NOT NULL,
  dropoff_city           TEXT,
  dropoff_country_code   TEXT                            NOT NULL DEFAULT 'TG',
  dropoff_lat            NUMERIC(10,7),
  dropoff_lng            NUMERIC(10,7),
  dropoff_instructions   TEXT,
  dropoff_contact_name   TEXT,
  dropoff_contact_phone  TEXT,

  -- Colis (§12 : informations transmises au livreur avant acceptation).
  parcel_description     TEXT,
  parcel_value           NUMERIC(14,2)                   NOT NULL DEFAULT 0 CHECK (parcel_value >= 0),
  parcel_weight_kg       NUMERIC(10,2)                   CHECK (parcel_weight_kg IS NULL OR parcel_weight_kg > 0),
  parcel_is_fragile      BOOLEAN                         NOT NULL DEFAULT FALSE,

  -- Tarification (§3, §20) : snapshot serveur.
  rate_model             public.delivery_rate_model_enum NOT NULL DEFAULT 'quote',
  currency               TEXT                            NOT NULL DEFAULT 'XOF',
  distance_km            NUMERIC(10,2)                   CHECK (distance_km IS NULL OR distance_km >= 0),
  duration_minutes       INTEGER                         CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  product_amount         NUMERIC(14,2)                   NOT NULL DEFAULT 0 CHECK (product_amount >= 0),
  delivery_fee           NUMERIC(14,2)                   CHECK (delivery_fee IS NULL OR delivery_fee >= 0),
  platform_fee           NUMERIC(14,2)                   CHECK (platform_fee IS NULL OR platform_fee >= 0),
  seller_amount          NUMERIC(14,2)                   CHECK (seller_amount IS NULL OR seller_amount >= 0),
  driver_amount          NUMERIC(14,2)                   CHECK (driver_amount IS NULL OR driver_amount >= 0),
  requires_quote         BOOLEAN                         NOT NULL DEFAULT FALSE,
  quote_amount           NUMERIC(14,2)                   CHECK (quote_amount IS NULL OR quote_amount > 0),
  quote_validated_by     UUID                            REFERENCES public.profiles (id) ON DELETE SET NULL,
  quote_validated_at     TIMESTAMPTZ,

  -- Attribution du livreur (Phase 4).
  driver_id              UUID                            REFERENCES public.delivery_drivers (id) ON DELETE SET NULL,
  assigned_at            TIMESTAMPTZ,

  confirmed_at           TIMESTAMPTZ,
  cancelled_at           TIMESTAMPTZ,
  cancel_reason          TEXT,
  created_by             UUID                            REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ                     NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ                     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_orders_order    ON public.delivery_orders (order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_seller   ON public.delivery_orders (seller_id);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_buyer    ON public.delivery_orders (buyer_id);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_status   ON public.delivery_orders (status);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_driver   ON public.delivery_orders (driver_id);

DROP TRIGGER IF EXISTS trg_delivery_orders_updated_at ON public.delivery_orders;
CREATE TRIGGER trg_delivery_orders_updated_at
  BEFORE UPDATE ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Protection du snapshot (§7 : ne pas recalculer le prix après paiement) ──
CREATE OR REPLACE FUNCTION public.delivery_orders_protect_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Le service role (API serveur) et l'administration restent maîtres du cycle ;
  -- la règle métier « pas de recalcul après paiement » est appliquée par l'API.
  IF public.is_admin() OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF OLD.status <> 'created' THEN
    IF NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
       OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id
       OR NEW.mode IS DISTINCT FROM OLD.mode
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.rate_model IS DISTINCT FROM OLD.rate_model
       OR NEW.product_amount IS DISTINCT FROM OLD.product_amount
       OR NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee
       OR NEW.platform_fee IS DISTINCT FROM OLD.platform_fee
       OR NEW.seller_amount IS DISTINCT FROM OLD.seller_amount
       OR NEW.driver_amount IS DISTINCT FROM OLD.driver_amount
       OR NEW.pickup_address IS DISTINCT FROM OLD.pickup_address
       OR NEW.dropoff_address IS DISTINCT FROM OLD.dropoff_address THEN
      RAISE EXCEPTION 'Snapshot de mission protege : ces informations ne peuvent plus etre modifiees apres confirmation.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_orders_protect_snapshot ON public.delivery_orders;
CREATE TRIGGER trg_delivery_orders_protect_snapshot
  BEFORE UPDATE ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.delivery_orders_protect_snapshot();

-- ─── RLS : lecture seule pour les parties prenantes (§33) ────────────────────
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_orders_read" ON public.delivery_orders;
CREATE POLICY "delivery_orders_read"
  ON public.delivery_orders FOR SELECT TO authenticated
  USING (
    buyer_id = auth.uid()
    OR public.is_seller_owner(seller_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "delivery_orders_driver_read" ON public.delivery_orders;
CREATE POLICY "delivery_orders_driver_read"
  ON public.delivery_orders FOR SELECT TO authenticated
  USING (
    driver_id IS NOT NULL
    AND driver_id IN (
      SELECT d.id FROM public.delivery_drivers d WHERE d.user_id = auth.uid()
    )
  );

-- AUCUNE policy INSERT/UPDATE/DELETE : toutes les écritures passent par l'API
-- serveur (service role) après vérification des droits et de la machine d'état.

-- ─── Qui peut lire les données d'une mission ? (utilisé par les policies) ────
CREATE OR REPLACE FUNCTION public.can_read_delivery(p_delivery_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR EXISTS (
    SELECT 1 FROM public.delivery_orders d
    WHERE d.id = p_delivery_id
      AND (
        d.buyer_id = auth.uid()
        OR public.is_seller_owner(d.seller_id)
        OR (
          d.driver_id IS NOT NULL
          AND d.driver_id IN (
            SELECT dd.id FROM public.delivery_drivers dd WHERE dd.user_id = auth.uid()
          )
        )
      )
  );
$$;

-- =============================================================================
-- 16b – Journal d'événements IMMUABLE (§27)
-- =============================================================================
-- Chaque changement d'état, action, preuve ou incident produit un événement.
-- Le journal est APPEND-ONLY : les triggers bloquent UPDATE et DELETE pour tout
-- le monde (y compris le service role) — la seule opération possible est INSERT.
--
-- Conséquence assumée : une mission possédant des événements ne peut plus être
-- supprimée (cascade bloquée), ce qui est exactement le comportement attendu.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_events (
  id          UUID                            PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id UUID                            NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  order_id    UUID                            REFERENCES public.orders (id) ON DELETE SET NULL,
  event_type  TEXT                            NOT NULL,
  actor_type  TEXT                            NOT NULL CHECK (actor_type IN ('buyer','seller','driver','admin','system','provider')),
  actor_id    UUID,
  status_from public.delivery_status_enum,
  status_to   public.delivery_status_enum,
  source      TEXT                            NOT NULL DEFAULT 'api' CHECK (source IN ('api','webhook','cron','admin_console','database_trigger')),
  metadata    JSONB                           NOT NULL DEFAULT '{}'::jsonb,
  -- Localisation disponible au moment de l'événement (§27).
  lat         NUMERIC(10,7),
  lng         NUMERIC(10,7),
  created_at  TIMESTAMPTZ                     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery ON public.delivery_events (delivery_id, created_at);
CREATE INDEX IF NOT EXISTS idx_delivery_events_order    ON public.delivery_events (order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_events_type     ON public.delivery_events (event_type);

-- ─── Immuabilité (§27 : les utilisateurs ne modifient pas l'historique) ──────
CREATE OR REPLACE FUNCTION public.delivery_events_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Journal de livraison immuable : les evenements ne peuvent pas etre modifies ni supprimes.';
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_events_immutable ON public.delivery_events;
CREATE TRIGGER trg_delivery_events_immutable
  BEFORE UPDATE OR DELETE ON public.delivery_events
  FOR EACH ROW EXECUTE FUNCTION public.delivery_events_immutable();

-- ─── RLS : lecture par les parties prenantes uniquement ──────────────────────
ALTER TABLE public.delivery_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_events_read" ON public.delivery_events;
CREATE POLICY "delivery_events_read"
  ON public.delivery_events FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

DROP POLICY IF EXISTS "delivery_events_admin_read" ON public.delivery_events;
CREATE POLICY "delivery_events_admin_read"
  ON public.delivery_events FOR SELECT TO authenticated
  USING (public.is_admin());

-- AUCUNE policy INSERT/UPDATE/DELETE : les événements sont écrits par l'API
-- serveur (service role), à l'intérieur des services de mission.

-- =============================================================================
-- 16c – Transition de statut ATOMIQUE + journal (§27, §33)
-- =============================================================================
-- Le changement de statut et l'écriture de l'événement ont lieu dans UNE SEULE
-- transaction. Le paramètre `p_expected_status` agit comme un verrou optimiste :
-- si deux requêtes concurrentes tentent la même transition, une seule réussit
-- (protection contre les doubles actions, §33).
--
-- La matrice de transitions reste dans le domaine TypeScript
-- (app/lib/delivery/stateMachine.ts), qui est la source de vérité testée.
-- Cette fonction est appelée UNIQUEMENT par l'API serveur (service role).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_apply_transition(
  p_delivery_id    UUID,
  p_expected_status public.delivery_status_enum,
  p_new_status     public.delivery_status_enum,
  p_event_type     TEXT,
  p_actor_type     TEXT,
  p_actor_id       UUID,
  p_metadata       JSONB DEFAULT '{}'::jsonb,
  p_mark_confirmed BOOLEAN DEFAULT FALSE,
  p_mark_cancelled BOOLEAN DEFAULT FALSE,
  p_cancel_reason  TEXT DEFAULT NULL,
  p_source         TEXT DEFAULT 'api'
)
RETURNS SETOF public.delivery_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.delivery_orders;
BEGIN
  UPDATE public.delivery_orders
     SET status        = p_new_status,
         confirmed_at  = CASE WHEN p_mark_confirmed THEN NOW() ELSE confirmed_at END,
         cancelled_at  = CASE WHEN p_mark_cancelled THEN NOW() ELSE cancelled_at END,
         cancel_reason = CASE WHEN p_mark_cancelled THEN p_cancel_reason ELSE cancel_reason END
   WHERE id = p_delivery_id
     AND status = p_expected_status
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Transition impossible : la mission % n''est pas au statut attendu %.',
      p_delivery_id, p_expected_status;
  END IF;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_row.id, v_row.order_id, p_event_type, p_actor_type, p_actor_id,
    p_expected_status, p_new_status, COALESCE(p_source, 'api'), COALESCE(p_metadata, '{}'::jsonb)
  );

  RETURN NEXT v_row;
END;
$$;

