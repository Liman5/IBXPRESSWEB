-- =============================================================================
-- 20 – Livraison : rémunération du livreur (§21)
-- A executer apres 19_delivery_tracking.sql
--
-- PRINCIPE (assumé et explicite) :
--  - AUCUN escrow simulé. Ce système enregistre l'ÉLIGIBILITÉ et l'ÉTAT de la
--    rémunération du livreur ; le versement réel dépend du prestataire de
--    paiement utilisé par IBXpress (aucun n'est intégré à ce stade).
--  - La rémunération n'est JAMAIS disponible avant la livraison effective.
--  - Un délai de sécurité (litiges) sépare la livraison de la disponibilité.
--  - Le passage en `paid` n'est possible qu'après un versement RÉEL enregistré
--    par l'administration (référence du prestataire obligatoire).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_payouts (
  id                UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id       UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  driver_id         UUID          NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  amount            NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency          TEXT          NOT NULL DEFAULT 'XOF',
  status            TEXT          NOT NULL DEFAULT 'pending'
                                  CHECK (status IN ('pending','available','paid','withheld','cancelled')),
  eligible_at       TIMESTAMPTZ,
  available_at      TIMESTAMPTZ,
  paid_at           TIMESTAMPTZ,
  withheld_reason   TEXT,
  notes             TEXT,
  -- Renseignés uniquement après un versement réel par le prestataire.
  payment_provider  TEXT,
  payment_reference TEXT,
  released_by       UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  paid_by           UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (delivery_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_payouts_driver ON public.delivery_payouts (driver_id, status);
CREATE INDEX IF NOT EXISTS idx_delivery_payouts_status ON public.delivery_payouts (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_delivery_payouts_updated_at ON public.delivery_payouts;
CREATE TRIGGER trg_delivery_payouts_updated_at
  BEFORE UPDATE ON public.delivery_payouts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_payouts ENABLE ROW LEVEL SECURITY;

-- Le livreur ne lit QUE ses propres lignes ; l'administration voit tout.
-- Aucune policy d'écriture : tout passe par l'API serveur (service_role).
DROP POLICY IF EXISTS "delivery_payouts_own_read" ON public.delivery_payouts;
CREATE POLICY "delivery_payouts_own_read"
  ON public.delivery_payouts FOR SELECT TO authenticated
  USING (public.owns_driver_profile(driver_id));

DROP POLICY IF EXISTS "delivery_payouts_admin_read" ON public.delivery_payouts;
CREATE POLICY "delivery_payouts_admin_read"
  ON public.delivery_payouts FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 20b – Initialisation d'une rémunération après livraison (§21)
-- =============================================================================
-- Idempotent : appelable plusieurs fois sans dupliquer ni payer deux fois.
-- La rémunération reste `pending` : elle n'est jamais disponible à la livraison.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_sync_driver_earning(p_delivery_id UUID)
RETURNS public.delivery_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.delivery_orders;
  v_row      public.delivery_payouts;
  v_amount   NUMERIC(12,2);
BEGIN
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'DELIVERY_NOT_FOUND';
  END IF;

  IF v_delivery.driver_id IS NULL OR v_delivery.status <> 'delivered' THEN
    RETURN NULL;
  END IF;

  v_amount := COALESCE(v_delivery.driver_amount, 0);

  INSERT INTO public.delivery_payouts (delivery_id, driver_id, amount, currency, status, eligible_at)
  VALUES (p_delivery_id, v_delivery.driver_id, v_amount, v_delivery.currency, 'pending', v_delivery.delivered_at)
  ON CONFLICT (delivery_id, driver_id) DO UPDATE
    SET amount = EXCLUDED.amount,
        eligible_at = COALESCE(public.delivery_payouts.eligible_at, EXCLUDED.eligible_at)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- =============================================================================
-- 20c – Mise à disposition de la rémunération (§21)
-- =============================================================================
-- La disponibilité exige : mission livrée + délai de sécurité écoulé.
-- Une dérogation est possible pour l'administration, mais UNIQUEMENT avec un
-- motif écrit (journalisé) : aucune libération silencieuse.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_release_driver_earning(
  p_delivery_id UUID,
  p_actor_id    UUID,
  p_hold_hours  NUMERIC DEFAULT 24,
  p_force       BOOLEAN DEFAULT FALSE,
  p_note        TEXT DEFAULT NULL
)
RETURNS public.delivery_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payout   public.delivery_payouts;
  v_delivery public.delivery_orders;
  v_hold     NUMERIC;
BEGIN
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'DELIVERY_NOT_FOUND';
  END IF;

  SELECT * INTO v_payout
    FROM public.delivery_payouts
   WHERE delivery_id = p_delivery_id
     FOR UPDATE;

  IF v_payout.id IS NULL THEN
    RAISE EXCEPTION 'EARNING_NOT_INITIALIZED';
  END IF;

  IF v_payout.status = 'available' THEN
    RETURN v_payout;  -- idempotent
  END IF;

  IF v_payout.status = 'paid' THEN
    RAISE EXCEPTION 'EARNING_ALREADY_PAID';
  END IF;

  IF v_payout.status = 'withheld' THEN
    RAISE EXCEPTION 'EARNING_WITHHELD';
  END IF;

  IF v_delivery.status <> 'delivered' THEN
    RAISE EXCEPTION 'DELIVERY_NOT_COMPLETED';
  END IF;

  v_hold := COALESCE(p_hold_hours, 24);

  IF NOT COALESCE(p_force, FALSE)
     AND v_delivery.delivered_at IS NOT NULL
     AND NOW() < v_delivery.delivered_at + (v_hold || ' hours')::interval THEN
    RAISE EXCEPTION 'EARNING_HOLD_PERIOD';
  END IF;

  IF COALESCE(p_force, FALSE) AND (p_note IS NULL OR length(btrim(p_note)) = 0) THEN
    RAISE EXCEPTION 'ADMIN_REASON_REQUIRED';
  END IF;

  UPDATE public.delivery_payouts
     SET status = 'available',
         available_at = NOW(),
         released_by = p_actor_id,
         notes = COALESCE(p_note, notes)
   WHERE id = v_payout.id
  RETURNING * INTO v_payout;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id, status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, 'DRIVER_EARNING_AVAILABLE',
    CASE WHEN COALESCE(p_force, FALSE) THEN 'admin' ELSE 'system' END,
    p_actor_id, v_delivery.status, v_delivery.status, 'api',
    jsonb_build_object(
      'amount', v_payout.amount,
      'currency', v_payout.currency,
      'holdHours', v_hold,
      'forced', COALESCE(p_force, FALSE),
      'note', p_note
    )
  );

  RETURN v_payout;
END;
$$;

-- =============================================================================
-- 20d – Enregistrement d'un versement RÉEL (§21)
-- =============================================================================
-- Aucune simulation : la référence du prestataire est obligatoire. La
-- rémunération doit être `available` (jamais une rémunération retenue).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_mark_driver_earning_paid(
  p_payout_id UUID,
  p_actor_id  UUID,
  p_provider  TEXT,
  p_reference TEXT,
  p_note      TEXT DEFAULT NULL
)
RETURNS public.delivery_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payout   public.delivery_payouts;
  v_delivery public.delivery_orders;
BEGIN
  IF p_reference IS NULL OR length(btrim(p_reference)) = 0 THEN
    RAISE EXCEPTION 'PAYMENT_REFERENCE_REQUIRED';
  END IF;

  IF p_provider IS NULL OR length(btrim(p_provider)) = 0 THEN
    RAISE EXCEPTION 'PAYMENT_PROVIDER_REQUIRED';
  END IF;

  SELECT * INTO v_payout
    FROM public.delivery_payouts
   WHERE id = p_payout_id
     FOR UPDATE;

  IF v_payout.id IS NULL THEN
    RAISE EXCEPTION 'EARNING_NOT_FOUND';
  END IF;

  IF v_payout.status = 'paid' THEN
    RETURN v_payout;  -- idempotent : ne jamais payer deux fois
  END IF;

  IF v_payout.status <> 'available' THEN
    RAISE EXCEPTION 'EARNING_NOT_AVAILABLE';
  END IF;

  UPDATE public.delivery_payouts
     SET status = 'paid',
         paid_at = NOW(),
         paid_by = p_actor_id,
         payment_provider = btrim(p_provider),
         payment_reference = btrim(p_reference),
         notes = COALESCE(p_note, notes)
   WHERE id = v_payout.id
  RETURNING * INTO v_payout;

  SELECT * INTO v_delivery FROM public.delivery_orders WHERE id = v_payout.delivery_id;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id, status_from, status_to, source, metadata
  ) VALUES (
    v_payout.delivery_id, v_delivery.order_id, 'DRIVER_EARNING_PAID', 'admin', p_actor_id,
    v_delivery.status, v_delivery.status, 'api',
    jsonb_build_object(
      'amount', v_payout.amount,
      'currency', v_payout.currency,
      'provider', btrim(p_provider),
      'reference', btrim(p_reference)
    )
  );

  RETURN v_payout;
END;
$$;

-- =============================================================================
-- 20e – Retenue motivée (§21, §24)
-- =============================================================================
-- Une retenue n'est jamais automatique : elle est enregistrée par
-- l'administration avec un motif, et reste consultable par le livreur.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_withhold_driver_earning(
  p_delivery_id UUID,
  p_actor_id    UUID,
  p_reason      TEXT
)
RETURNS public.delivery_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payout   public.delivery_payouts;
  v_delivery public.delivery_orders;
BEGIN
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'ADMIN_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_payout
    FROM public.delivery_payouts
   WHERE delivery_id = p_delivery_id
     FOR UPDATE;

  IF v_payout.id IS NULL THEN
    RAISE EXCEPTION 'EARNING_NOT_INITIALIZED';
  END IF;

  IF v_payout.status = 'paid' THEN
    RAISE EXCEPTION 'EARNING_ALREADY_PAID';
  END IF;

  UPDATE public.delivery_payouts
     SET status = 'withheld',
         withheld_reason = btrim(p_reason)
   WHERE id = v_payout.id
  RETURNING * INTO v_payout;

  SELECT * INTO v_delivery FROM public.delivery_orders WHERE id = p_delivery_id;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id, status_from, status_to, source, metadata
  ) VALUES (
    p_delivery_id, v_delivery.order_id, 'DRIVER_EARNING_WITHHELD', 'admin', p_actor_id,
    v_delivery.status, v_delivery.status, 'api',
    jsonb_build_object('amount', v_payout.amount, 'reason', btrim(p_reason))
  );

  RETURN v_payout;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delivery_sync_driver_earning(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_release_driver_earning(UUID, UUID, NUMERIC, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_mark_driver_earning_paid(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_withhold_driver_earning(UUID, UUID, TEXT) TO service_role;


