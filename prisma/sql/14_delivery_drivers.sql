-- =============================================================================
-- 14 – Livraison : Livreurs IBXpress (§8 a §10)
-- A executer apres 13_delivery_catalog.sql
--
-- Configuration CENTRALISEE des niveaux de livreur : les montants (valeur
-- maximale de colis, nombre de missions simultanees, poids maximal) ne vivent
-- QUE dans public.driver_levels. Aucun montant n'est code en dur ailleurs.
-- =============================================================================

-- ─── Niveaux de capacite d'un livreur (§9) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.driver_levels (
  id                         UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  level                      INTEGER       NOT NULL UNIQUE CHECK (level BETWEEN 1 AND 10),
  code                       TEXT          NOT NULL UNIQUE,
  name                       TEXT          NOT NULL,
  max_parcel_value           NUMERIC(14,2) NOT NULL,          -- valeur declaree max du colis
  max_active_deliveries      INTEGER       NOT NULL DEFAULT 1 CHECK (max_active_deliveries >= 0),
  max_weight_kg              NUMERIC(10,2),                   -- NULL = pas de limite de poids
  allowed_zones              TEXT[],                          -- NULL = toutes les zones autorisees
  required_verification_level INTEGER      NOT NULL DEFAULT 0 CHECK (required_verification_level >= 0),
  can_handle_fragile         BOOLEAN       NOT NULL DEFAULT FALSE,
  is_active                  BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at                 TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_driver_levels_updated_at ON public.driver_levels;
CREATE TRIGGER trg_driver_levels_updated_at
  BEFORE UPDATE ON public.driver_levels
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.driver_levels
  (level, code, name, max_parcel_value, max_active_deliveries, max_weight_kg, allowed_zones, required_verification_level, can_handle_fragile)
VALUES
  (1, 'new',         'Nouveau',      50000,    1,   20,  ARRAY['TG-MARITIME'], 0, FALSE),
  (2, 'verified',    'Vérifié',      200000,   2,   50,  ARRAY['TG-MARITIME','TG-PLATEAUX','TG-CENTRALE'], 1, FALSE),
  (3, 'experienced', 'Expérimenté',  500000,   3,   150, NULL, 2, TRUE),
  (4, 'premium',     'Premium',      1500000,  5,   NULL, NULL, 3, TRUE)
ON CONFLICT (level) DO NOTHING;

-- ─── Profil livreur (§8 – inscription & verification) ────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_drivers (
  id                 UUID                              PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id            UUID                              NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE CASCADE,
  status             public.delivery_driver_status_enum NOT NULL DEFAULT 'pending',
  level              INTEGER                           NOT NULL DEFAULT 1 REFERENCES public.driver_levels (level),
  full_name          TEXT                              NOT NULL,
  phone              TEXT                              NOT NULL,
  country_code       TEXT                              NOT NULL DEFAULT 'TG' REFERENCES public.delivery_countries (country_code),
  city               TEXT,
  verification_level INTEGER                           NOT NULL DEFAULT 0 CHECK (verification_level BETWEEN 0 AND 5),
  is_available       BOOLEAN                           NOT NULL DEFAULT FALSE,
  active_deliveries  INTEGER                           NOT NULL DEFAULT 0 CHECK (active_deliveries >= 0),
  terms_accepted_at  TIMESTAMPTZ,
  approved_at        TIMESTAMPTZ,
  suspended_at       TIMESTAMPTZ,
  review_note        TEXT,
  created_at         TIMESTAMPTZ                       NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ                       NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_drivers_status     ON public.delivery_drivers (status);
CREATE INDEX IF NOT EXISTS idx_delivery_drivers_available  ON public.delivery_drivers (is_available) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS idx_delivery_drivers_country    ON public.delivery_drivers (country_code);

DROP TRIGGER IF EXISTS trg_delivery_drivers_updated_at ON public.delivery_drivers;
CREATE TRIGGER trg_delivery_drivers_updated_at
  BEFORE UPDATE ON public.delivery_drivers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Vehicules du livreur (§8 etape 3) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.driver_vehicles (
  id                  UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  driver_id           UUID        NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  vehicle_type        TEXT        NOT NULL CHECK (vehicle_type IN ('velo','moto','tricycle','voiture','camionnette','camion','pieton','autre')),
  brand               TEXT,
  model               TEXT,
  plate_number        TEXT,
  capacity_weight_kg  NUMERIC(10,2),
  capacity_volume_m3  NUMERIC(10,3),
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_driver_vehicles_driver ON public.driver_vehicles (driver_id);

DROP TRIGGER IF EXISTS trg_driver_vehicles_updated_at ON public.driver_vehicles;
CREATE TRIGGER trg_driver_vehicles_updated_at
  BEFORE UPDATE ON public.driver_vehicles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Documents justificatifs (§8 etape 4) ────────────────────────────────────
-- Les fichiers sont stockes dans un bucket PRIVE. On ne conserve qu'un chemin
-- (storage_path) : aucune URL publique n'est stockee en base et aucune policy
-- RLS n'expose ces donnees. L'acces se fera par URL signee temporaire generee
-- cote serveur (Phase 2).
CREATE TABLE IF NOT EXISTS public.driver_documents (
  id             UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  driver_id      UUID        NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  doc_type       TEXT        NOT NULL CHECK (doc_type IN (
                   'id_card','driver_license','vehicle_registration','insurance',
                   'vehicle_photo','criminal_record','address_proof','other')),
  storage_bucket TEXT        NOT NULL DEFAULT 'driver-documents',
  storage_path   TEXT        NOT NULL,
  status         TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  expires_at     TIMESTAMPTZ,
  reviewed_by    UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  reviewed_at    TIMESTAMPTZ,
  review_note    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (driver_id, doc_type)
);

CREATE INDEX IF NOT EXISTS idx_driver_documents_driver ON public.driver_documents (driver_id);
CREATE INDEX IF NOT EXISTS idx_driver_documents_status ON public.driver_documents (status);

-- ─── Score de performance (§10) ──────────────────────────────────────────────
-- Le livreur ne peut JAMAIS ecrire ici : aucune policy d'ecriture n'existe,
-- seuls le service role cote serveur et l'administration peuvent le faire.
CREATE TABLE IF NOT EXISTS public.driver_scores (
  driver_id            UUID          PRIMARY KEY REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  deliveries_completed INTEGER       NOT NULL DEFAULT 0,
  deliveries_cancelled INTEGER       NOT NULL DEFAULT 0,
  deliveries_failed    INTEGER       NOT NULL DEFAULT 0,
  deliveries_delayed   INTEGER       NOT NULL DEFAULT 0,
  incidents_count      INTEGER       NOT NULL DEFAULT 0,
  suspensions_count    INTEGER       NOT NULL DEFAULT 0,
  rating               NUMERIC(3,2)  NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  acceptance_rate      NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (acceptance_rate BETWEEN 0 AND 100),
  success_rate         NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (success_rate BETWEEN 0 AND 100),
  score                NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  member_since         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_driver_scores_updated_at ON public.driver_scores;
CREATE TRIGGER trg_driver_scores_updated_at
  BEFORE UPDATE ON public.driver_scores
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── Helpers RLS lies aux livreurs ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.owns_driver_profile(p_driver_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.delivery_drivers d
    WHERE d.id = p_driver_id AND d.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_driver()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.delivery_drivers d
    WHERE d.user_id = auth.uid() AND d.status = 'approved'
  );
$$;

-- ─── Protection des colonnes sensibles (§33 : autorisation cote serveur) ─────
-- Meme si la RLS autorise le livreur a modifier sa propre ligne (telephone,
-- ville, disponibilite), il ne doit jamais pouvoir s'auto-approuver, se donner
-- un niveau ou gonfler son compteur de missions.
CREATE OR REPLACE FUNCTION public.delivery_drivers_protect_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.level IS DISTINCT FROM OLD.level
     OR NEW.verification_level IS DISTINCT FROM OLD.verification_level
     OR NEW.active_deliveries IS DISTINCT FROM OLD.active_deliveries
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
    RAISE EXCEPTION 'Champs proteges : seul IBXpress peut modifier le statut, le niveau ou la verification d''un livreur.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_drivers_protect ON public.delivery_drivers;
CREATE TRIGGER trg_delivery_drivers_protect
  BEFORE UPDATE ON public.delivery_drivers
  FOR EACH ROW EXECUTE FUNCTION public.delivery_drivers_protect_columns();
