-- Après 20, 65, 72, 116 et 156. Aucun recalcul rétroactif.

BEGIN;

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

  IF v_delivery.mode IS DISTINCT FROM 'ibxpress_driver' OR v_delivery.driver_id IS NULL
     OR v_delivery.status IS DISTINCT FROM 'delivered' OR v_delivery.delivered_at IS NULL THEN
    RETURN NULL;
  END IF;

  v_amount := COALESCE(v_delivery.driver_amount, 0);

  -- La première comptabilisation fixe le montant, la devise et le bénéficiaire.
  SELECT * INTO v_row FROM public.delivery_payouts WHERE delivery_id=p_delivery_id FOR UPDATE;
  IF FOUND THEN
    IF (v_row.driver_id, v_row.amount, v_row.currency) IS DISTINCT FROM
       (v_delivery.driver_id, v_amount, v_delivery.currency) THEN
      RAISE EXCEPTION 'EARNING_CONFLICT';
    END IF;
    RETURN v_row;
  END IF;
  INSERT INTO public.delivery_payouts (delivery_id, driver_id, amount, currency, status, eligible_at)
  VALUES (p_delivery_id, v_delivery.driver_id, v_amount, v_delivery.currency, 'pending', v_delivery.delivered_at)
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

  IF v_payout.status <> 'pending' OR v_delivery.mode IS DISTINCT FROM 'ibxpress_driver'
     OR v_delivery.driver_id IS DISTINCT FROM v_payout.driver_id
     OR v_delivery.delivered_at IS NULL OR v_delivery.status IS DISTINCT FROM 'delivered' THEN
    RAISE EXCEPTION 'DELIVERY_NOT_COMPLETED';
  END IF;

  v_hold := GREATEST(0, COALESCE(p_hold_hours, 24));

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

CREATE OR REPLACE FUNCTION public.wallet_hold_courier_earning(
  p_driver_id   UUID,
  p_delivery_id UUID,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user    UUID;
  v_wallet  public.wallets;
  v_from    UUID;
  v_avail   UUID;
  v_pending UUID;
  v_hold    UUID;
  v_amount  NUMERIC;
  v_entries JSONB;
BEGIN
  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre gelee.';
  END IF;

  v_wallet  := public.wallet_for_user(v_user, 'courier', p_currency);
  v_avail   := public.wallet_account(v_wallet.id, 'available', p_currency);
  v_pending := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_hold    := public.wallet_account(v_wallet.id, 'hold', p_currency);

  SELECT t.amount INTO v_amount
    FROM public.ledger_transactions t
   WHERE t.idempotency_key = 'COUR-' || p_delivery_id::TEXT;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Aucune remuneration enregistree pour cette course.';
  END IF;

  -- La libération de cette mission détermine le compte source.
  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = 'COURH-' || p_delivery_id::text) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = 'COURH-' || p_delivery_id::text);
  END IF;
  v_from := CASE WHEN EXISTS (
    SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = 'COURR-' || p_delivery_id::text
  ) THEN v_avail ELSE v_pending END;
  PERFORM 1 FROM public.wallet_accounts WHERE id=v_from FOR UPDATE;
  IF public.wallet_account_balance(v_from) < v_amount THEN
    RAISE EXCEPTION 'EARNING_INSUFFICIENT_BALANCE';
  END IF;
  v_entries := jsonb_build_array(
                 jsonb_build_object('account_id', v_from, 'direction', 'debit',  'amount', v_amount),
                 jsonb_build_object('account_id', v_hold, 'direction', 'credit', 'amount', v_amount)
               );

  RETURN public.ledger_post(
    p_idempotency_key => 'COURH-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => v_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison gelee (retenue administrative)',
    p_entries         => v_entries,
    p_delivery_id     => public.order_delivery_id_for_mission(p_delivery_id),
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_hold_courier_earning(UUID, UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.delivery_payout_bridge_to_wallet()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
      RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
      PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
    ELSE
      -- Le gain peut devenir retirable, ou etre gele par une retenue motivee.
      IF NEW.status = 'available' AND OLD.status IS DISTINCT FROM 'available' THEN
        PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
        PERFORM public.wallet_release_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.currency);
      ELSIF NEW.status = 'withheld' AND OLD.status IS DISTINCT FROM 'withheld' THEN
        PERFORM public.wallet_credit_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.amount, NEW.currency);
        PERFORM public.wallet_hold_courier_earning(NEW.driver_id, NEW.delivery_id, NEW.currency);
      END IF;
    END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delivery_sync_driver_earning(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delivery_release_driver_earning(UUID, UUID, NUMERIC, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delivery_mark_driver_earning_paid(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delivery_withhold_driver_earning(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.wallet_credit_courier_earning(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.wallet_release_courier_earning(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.wallet_hold_courier_earning(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.wallet_mark_courier_payouts_paid(UUID, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.delivery_sync_driver_earning(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_release_driver_earning(UUID, UUID, NUMERIC, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_mark_driver_earning_paid(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_withhold_driver_earning(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_credit_courier_earning(UUID, UUID, NUMERIC, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_release_courier_earning(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_hold_courier_earning(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_mark_courier_payouts_paid(UUID, NUMERIC, TEXT) TO service_role;

COMMIT;
