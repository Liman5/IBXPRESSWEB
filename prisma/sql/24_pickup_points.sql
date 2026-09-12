-- =============================================================================
-- 24 – Livraison : points relais (§32)
-- A executer apres 23_delivery_returns_disputes.sql
--
-- Flux : vendeur → collecte → point relais → le client récupère son colis avec
-- son code de retrait → livré. Le code de retrait est le CODE DE LIVRAISON du
-- client (§18) : un seul code, une seule règle, aucune duplication.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.pickup_points (
  code         TEXT        PRIMARY KEY,
  name         TEXT        NOT NULL,
  address      TEXT        NOT NULL,
  city         TEXT,
  country_code TEXT        NOT NULL DEFAULT 'TG'
                           REFERENCES public.delivery_countries (country_code),
  lat          NUMERIC(10,7),
  lng          NUMERIC(10,7),
  phone        TEXT,
  -- Horaires libres, documentés tels quels (pas de normalisation implicite).
  opening_hours JSONB      NOT NULL DEFAULT '{}'::jsonb,
  capacity     INTEGER     CHECK (capacity IS NULL OR capacity >= 0),
  status       TEXT        NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active','suspended','closed')),
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pickup_points_status ON public.pickup_points (status, country_code);

DROP TRIGGER IF EXISTS trg_pickup_points_updated_at ON public.pickup_points;
CREATE TRIGGER trg_pickup_points_updated_at
  BEFORE UPDATE ON public.pickup_points
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.pickup_points ENABLE ROW LEVEL SECURITY;

-- Les points relais sont visibles par tout utilisateur connecté (points publics),
-- mais seuls l'API serveur (service_role) et l'administration les modifient.
DROP POLICY IF EXISTS "pickup_points_read" ON public.pickup_points;
CREATE POLICY "pickup_points_read"
  ON public.pickup_points FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "pickup_points_admin_write" ON public.pickup_points;
CREATE POLICY "pickup_points_admin_write"
  ON public.pickup_points FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =============================================================================
-- 24b – Rattachement d'une mission à un point relais
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS relay_point_id TEXT
    REFERENCES public.pickup_points (code) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_orders_relay ON public.delivery_orders (relay_point_id);

-- Un point relais n'est rattachable qu'à une mission en mode `pickup_point`,
-- et uniquement s'il est actif.
CREATE OR REPLACE FUNCTION public.delivery_orders_check_relay()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_point public.pickup_points;
BEGIN
  IF NEW.relay_point_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.mode <> 'pickup_point' THEN
    RAISE EXCEPTION 'RELAY_WRONG_MODE';
  END IF;

  SELECT * INTO v_point FROM public.pickup_points WHERE code = NEW.relay_point_id;

  IF v_point.code IS NULL THEN
    RAISE EXCEPTION 'RELAY_NOT_FOUND';
  END IF;

  IF v_point.status <> 'active' THEN
    RAISE EXCEPTION 'RELAY_NOT_ACTIVE';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_orders_relay ON public.delivery_orders;
CREATE TRIGGER trg_delivery_orders_relay
  BEFORE INSERT OR UPDATE OF relay_point_id, mode ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.delivery_orders_check_relay();
