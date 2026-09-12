-- =============================================================================
-- 19 – Livraison : suivi de position pendant la mission (§15, §16, §34)
-- A executer apres 18_delivery_codes_proofs.sql
--
-- PRINCIPES DE MINIMISATION (§15, §34) :
--  - une position n'est enregistrée QUE pour une mission active de ce livreur ;
--  - la position exacte n'est JAMAIS exposée au client ni au vendeur : ils
--    reçoivent une position ARRONDIE, et uniquement pendant la mission ;
--  - la conservation est limitée (90 jours par défaut) via une fonction de purge.
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS location_last_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS location_status   TEXT NOT NULL DEFAULT 'unknown';

DO $$ BEGIN
  ALTER TABLE public.delivery_orders
    ADD CONSTRAINT delivery_orders_location_status_check
    CHECK (location_status IN ('unknown','active','stale','unavailable'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.delivery_drivers
  ADD COLUMN IF NOT EXISTS location_unavailable_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS location_block_reason   TEXT;

-- ─── Points de position (§15) ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_locations (
  id          UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  driver_id   UUID          NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  lat         NUMERIC(10,7) NOT NULL,
  lng         NUMERIC(10,7) NOT NULL,
  accuracy_m  NUMERIC(10,2) CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  speed_mps   NUMERIC(6,2)  CHECK (speed_mps IS NULL OR speed_mps >= 0),
  heading_deg NUMERIC(5,2)  CHECK (heading_deg IS NULL OR (heading_deg >= 0 AND heading_deg <= 360)),
  source      TEXT          NOT NULL DEFAULT 'driver_app',
  recorded_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_locations_delivery
  ON public.delivery_locations (delivery_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_locations_driver
  ON public.delivery_locations (driver_id, recorded_at DESC);

ALTER TABLE public.delivery_locations ENABLE ROW LEVEL SECURITY;

-- Aucun accès client : ni l'acheteur, ni le vendeur, ni le livreur ne lisent la
-- table. L'administration peut consulter les points pour traiter un litige (§16).
DROP POLICY IF EXISTS "delivery_locations_admin_read" ON public.delivery_locations;
CREATE POLICY "delivery_locations_admin_read"
  ON public.delivery_locations FOR SELECT TO authenticated
  USING (public.is_admin());

-- ─── Incidents (§16, complétés en Phase 12) ──────────────────────────────────
-- Créés ici car §16 exige un incident lorsqu'un livreur reste sans localisation.
-- La Phase 12 ajoutera la résolution, les litiges et l'impact financier.
CREATE TABLE IF NOT EXISTS public.delivery_incidents (
  id                UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id       UUID        NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  driver_id         UUID        REFERENCES public.delivery_drivers (id) ON DELETE SET NULL,
  seller_id         UUID        REFERENCES public.seller_profiles (id) ON DELETE SET NULL,
  buyer_id          UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  incident_type     TEXT        NOT NULL CHECK (incident_type IN (
                                  'location_unavailable','package_damaged','package_lost',
                                  'delivery_failed','address_issue','buyer_absent',
                                  'seller_unavailable','payment_issue','other')),
  severity          TEXT        NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high')),
  status            TEXT        NOT NULL DEFAULT 'open'
                                CHECK (status IN ('open','investigating','resolved','rejected')),
  -- Reste 'unknown' jusqu'à décision humaine (§23 : aucune culpabilité automatique).
  responsible_party TEXT        NOT NULL DEFAULT 'unknown'
                                CHECK (responsible_party IN ('buyer','seller','driver','platform','unknown')),
  description       TEXT,
  evidence          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  reported_by       UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  detected_by       TEXT        NOT NULL DEFAULT 'system'
                                CHECK (detected_by IN ('buyer','seller','driver','admin','system')),
  resolved_at       TIMESTAMPTZ,
  resolution        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_incidents_delivery ON public.delivery_incidents (delivery_id);
CREATE INDEX IF NOT EXISTS idx_delivery_incidents_status   ON public.delivery_incidents (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_incidents_driver   ON public.delivery_incidents (driver_id);

DROP TRIGGER IF EXISTS trg_delivery_incidents_updated_at ON public.delivery_incidents;
CREATE TRIGGER trg_delivery_incidents_updated_at
  BEFORE UPDATE ON public.delivery_incidents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_incidents_read" ON public.delivery_incidents;
CREATE POLICY "delivery_incidents_read"
  ON public.delivery_incidents FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

-- AUCUNE policy d'écriture : les incidents sont créés par l'API serveur.

-- =============================================================================
-- 19b – Conservation limitée (§34) : purge des positions
-- =============================================================================
-- À planifier (pg_cron Supabase ou tâche planifiée) :
--   SELECT public.delivery_purge_locations();
-- La valeur par défaut (90 jours) doit rester alignée sur
-- DELIVERY_CONFIG.location.retentionDays.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_purge_locations(p_days INTEGER DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days    INTEGER;
  v_deleted INTEGER;
BEGIN
  v_days := COALESCE(p_days, 90);

  IF v_days < 1 THEN
    RAISE EXCEPTION 'La duree de conservation doit etre au moins de 1 jour.';
  END IF;

  DELETE FROM public.delivery_locations
   WHERE recorded_at < NOW() - (v_days || ' days')::interval;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

-- =============================================================================
-- 19c – Enregistrement d'un point de position (§15)
-- =============================================================================
-- Atomique et strictement borné :
--  - la mission doit être ACTIVE et appartenir au livreur ;
--  - un intervalle minimal entre deux points évite tout stockage abusif ;
--  - un livreur qui reprend le suivi est automatiquement débloqué (§16).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_record_location(
  p_delivery_id          UUID,
  p_driver_id            UUID,
  p_lat                  NUMERIC,
  p_lng                  NUMERIC,
  p_accuracy             NUMERIC DEFAULT NULL,
  p_speed                NUMERIC DEFAULT NULL,
  p_heading              NUMERIC DEFAULT NULL,
  p_min_interval_seconds INTEGER DEFAULT 30,
  p_max_points           INTEGER DEFAULT 5000,
  p_log_event            BOOLEAN DEFAULT FALSE,
  p_actor_id             UUID DEFAULT NULL
)
RETURNS TABLE (recorded BOOLEAN, reason TEXT, resumed BOOLEAN, mission public.delivery_orders)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mission     public.delivery_orders;
  v_last_at     TIMESTAMPTZ;
  v_was_blocked BOOLEAN;
BEGIN
  SELECT * INTO v_mission
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_mission.id IS NULL THEN
    RETURN QUERY SELECT FALSE, 'mission_not_found'::TEXT, FALSE, NULL::public.delivery_orders;
    RETURN;
  END IF;

  IF v_mission.driver_id IS NULL OR v_mission.driver_id <> p_driver_id THEN
    RETURN QUERY SELECT FALSE, 'not_your_mission'::TEXT, FALSE, v_mission;
    RETURN;
  END IF;

  IF v_mission.status NOT IN (
       'driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup',
       'pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification'
     ) THEN
    RETURN QUERY SELECT FALSE, 'mission_not_active'::TEXT, FALSE, v_mission;
    RETURN;
  END IF;

  SELECT recorded_at INTO v_last_at
    FROM public.delivery_locations
   WHERE delivery_id = p_delivery_id
   ORDER BY recorded_at DESC
   LIMIT 1;

  IF v_last_at IS NOT NULL
     AND NOW() - v_last_at < (GREATEST(COALESCE(p_min_interval_seconds, 0), 0) || ' seconds')::interval THEN
    RETURN QUERY SELECT FALSE, 'throttled'::TEXT, FALSE, v_mission;
    RETURN;
  END IF;

  -- Plafond de collecte par mission (§34) : valeur issue de la configuration.
  IF COALESCE(p_max_points, 0) > 0
     AND (SELECT COUNT(*) FROM public.delivery_locations WHERE delivery_id = p_delivery_id) >= p_max_points THEN
    RETURN QUERY SELECT FALSE, 'point_limit_reached'::TEXT, FALSE, v_mission;
    RETURN;
  END IF;

  SELECT (location_unavailable_at IS NOT NULL) INTO v_was_blocked
    FROM public.delivery_drivers
   WHERE id = p_driver_id;

  INSERT INTO public.delivery_locations (
    delivery_id, driver_id, lat, lng, accuracy_m, speed_mps, heading_deg, source
  ) VALUES (
    p_delivery_id, p_driver_id, p_lat, p_lng, p_accuracy, p_speed, p_heading, 'driver_app'
  );

  UPDATE public.delivery_orders
     SET location_last_at = NOW(),
         location_status  = 'active'
   WHERE id = p_delivery_id
  RETURNING * INTO v_mission;

  IF v_was_blocked THEN
    UPDATE public.delivery_drivers
       SET location_unavailable_at = NULL,
           location_block_reason   = NULL
     WHERE id = p_driver_id;
  END IF;

  IF p_log_event OR v_was_blocked THEN
    INSERT INTO public.delivery_events (
      delivery_id, order_id, event_type, actor_type, actor_id,
      status_from, status_to, source, metadata
    ) VALUES (
      v_mission.id, v_mission.order_id, 'LOCATION_UPDATED', 'driver', p_actor_id,
      v_mission.status, v_mission.status, 'api',
      jsonb_build_object('resumed', COALESCE(v_was_blocked, FALSE), 'source', 'driver_app')
    );
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT, COALESCE(v_was_blocked, FALSE), v_mission;
END;
$$;

-- =============================================================================
-- 19d – Localisation indisponible pendant une mission (§16)
-- =============================================================================
-- Appelée par l'application livreur APRÈS un avertissement et des tentatives de
-- récupération côté client. Le serveur ne prétend jamais forcer le GPS.
-- Effets, dans une seule transaction :
--  1. la mission passe en location_status = 'unavailable' ;
--  2. le livreur est bloqué pour les NOUVELLES missions ;
--  3. un incident 'location_unavailable' est créé (responsable inconnu, §23) ;
--  4. un événement LOCATION_UNAVAILABLE est journalisé.
-- Une nouvelle position reçue (delivery_record_location) débloque le livreur.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_declare_location_unavailable(
  p_delivery_id UUID,
  p_driver_id   UUID,
  p_reason      TEXT DEFAULT NULL,
  p_actor_id    UUID DEFAULT NULL
)
RETURNS TABLE (recorded BOOLEAN, reason TEXT, incident_id UUID, blocked BOOLEAN, mission public.delivery_orders)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mission     public.delivery_orders;
  v_was_blocked BOOLEAN;
  v_incident_id UUID;
BEGIN
  SELECT * INTO v_mission
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_mission.id IS NULL THEN
    RETURN QUERY SELECT FALSE, 'mission_not_found'::TEXT, NULL::UUID, FALSE, NULL::public.delivery_orders;
    RETURN;
  END IF;

  IF v_mission.driver_id IS NULL OR v_mission.driver_id <> p_driver_id THEN
    RETURN QUERY SELECT FALSE, 'not_your_mission'::TEXT, NULL::UUID, FALSE, v_mission;
    RETURN;
  END IF;

  IF v_mission.status NOT IN (
       'driver_assigned','driver_accepted','driver_en_route_to_pickup','driver_arrived_pickup',
       'pickup_verification','picked_up','in_transit','driver_arrived_delivery','delivery_verification'
     ) THEN
    RETURN QUERY SELECT FALSE, 'mission_not_active'::TEXT, NULL::UUID, FALSE, v_mission;
    RETURN;
  END IF;

  SELECT (location_unavailable_at IS NOT NULL) INTO v_was_blocked
    FROM public.delivery_drivers
   WHERE id = p_driver_id;

  UPDATE public.delivery_drivers
     SET location_unavailable_at = COALESCE(location_unavailable_at, NOW()),
         location_block_reason   = COALESCE(p_reason, 'Localisation indisponible pendant une mission')
   WHERE id = p_driver_id;

  UPDATE public.delivery_orders
     SET location_status = 'unavailable'
   WHERE id = p_delivery_id
  RETURNING * INTO v_mission;

  -- Un seul incident tant que la situation n'a pas été résolue.
  IF NOT COALESCE(v_was_blocked, FALSE) THEN
    INSERT INTO public.delivery_incidents (
      delivery_id, driver_id, seller_id, buyer_id, incident_type, severity,
      status, responsible_party, description, evidence, detected_by, reported_by
    ) VALUES (
      v_mission.id, p_driver_id, v_mission.seller_id, v_mission.buyer_id,
      'location_unavailable', 'medium', 'open', 'unknown',
      COALESCE(p_reason, 'Localisation indisponible pendant une mission'),
      jsonb_build_object('missionStatus', v_mission.status),
      'system', p_actor_id
    )
    RETURNING id INTO v_incident_id;

    INSERT INTO public.delivery_events (
      delivery_id, order_id, event_type, actor_type, actor_id,
      status_from, status_to, source, metadata
    ) VALUES (
      v_mission.id, v_mission.order_id, 'LOCATION_UNAVAILABLE', 'driver', p_actor_id,
      v_mission.status, v_mission.status, 'api',
      jsonb_build_object('incidentId', v_incident_id, 'reason', COALESCE(p_reason, 'unavailable'))
    );
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_incident_id, TRUE, v_mission;
END;
$$;

-- =============================================================================
-- 19e – Dernier point connu d'une mission (lecture bornée)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_last_location(p_delivery_id UUID)
RETURNS TABLE (lat NUMERIC, lng NUMERIC, accuracy_m NUMERIC, recorded_at TIMESTAMPTZ)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.lat, l.lng, l.accuracy_m, l.recorded_at
    FROM public.delivery_locations l
   WHERE l.delivery_id = p_delivery_id
   ORDER BY l.recorded_at DESC
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.delivery_record_location(
  UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, INTEGER, INTEGER, BOOLEAN, UUID
) TO service_role;

GRANT EXECUTE ON FUNCTION public.delivery_declare_location_unavailable(UUID, UUID, TEXT, UUID)
  TO service_role;

GRANT EXECUTE ON FUNCTION public.delivery_last_location(UUID) TO service_role;


