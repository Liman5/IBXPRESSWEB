BEGIN;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS read_at timestamptz;
CREATE OR REPLACE FUNCTION public.guard_chat_receipts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.delivered_at := NULL;
      NEW.read_at := NULL;
    ELSE
      NEW.delivered_at := OLD.delivered_at;
      NEW.read_at := OLD.read_at;
      NEW.conversation_id := OLD.conversation_id;
      NEW.sender_id := OLD.sender_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_chat_receipts ON public.messages;
CREATE TRIGGER guard_chat_receipts BEFORE INSERT OR UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_chat_receipts();

ALTER TABLE public.chat_invoices ADD COLUMN IF NOT EXISTS wallet_transaction_id uuid
  REFERENCES public.ledger_transactions(id);

CREATE OR REPLACE FUNCTION public.pay_chat_invoice_wallet(
  p_invoice_id uuid, p_buyer_id uuid, p_address_id uuid, p_address jsonb, p_fee_percent numeric
)
RETURNS TABLE (order_id uuid, applied boolean)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  inv public.chat_invoices;
  seller_user uuid;
  order_key uuid;
  charge public.ledger_transactions;
  fee numeric;
  cash_fee numeric := 0;
  charge_amount numeric;
BEGIN
  SELECT * INTO inv FROM public.chat_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF inv.id IS NULL OR inv.buyer_id IS DISTINCT FROM p_buyer_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE';
  END IF;
  IF inv.wallet_transaction_id IS NOT NULL AND inv.order_id IS NOT NULL THEN
    RETURN QUERY SELECT inv.order_id, false;
    RETURN;
  END IF;
  IF inv.status <> 'sent' OR inv.order_id IS NOT NULL OR inv.expires_at <= now() THEN
    RAISE EXCEPTION 'FACTURE_ETAT';
  END IF;
  IF inv.payment_method = 'cash_on_delivery' THEN
    cash_fee := inv.delivery_fee;
    IF cash_fee IS NULL OR cash_fee <= 0 OR cash_fee >= inv.total_amount THEN
      RAISE EXCEPTION 'FACTURE_INVALIDE';
    END IF;
  END IF;
  charge_amount := inv.total_amount - cash_fee;
  IF inv.total_amount <= 0 OR p_fee_percent IS NULL OR p_fee_percent NOT BETWEEN 0 AND 50 THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.addresses WHERE id = p_address_id AND user_id = p_buyer_id) THEN
    RAISE EXCEPTION 'ADRESSE_INTROUVABLE';
  END IF;
  SELECT user_id INTO seller_user FROM public.seller_profiles WHERE id = inv.seller_id;
  IF seller_user IS NULL OR seller_user = p_buyer_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE';
  END IF;

  UPDATE public.chat_invoices
     SET status = 'declared', delivery_address_id = p_address_id, delivery_address = p_address
   WHERE id = inv.id;
  SELECT created.order_id INTO STRICT order_key FROM public.create_invoice_order(inv.id, seller_user) created;

  -- Sérialise les paiements simultanés de factures du même acheteur.
  PERFORM pg_advisory_xact_lock(hashtextextended('chat-invoice-wallet:' || p_buyer_id::text, 0));
  fee := case when inv.currency='XOF' then least(round(charge_amount * p_fee_percent / 100), charge_amount-1)
    else least(round(charge_amount * p_fee_percent / 100, 2), charge_amount - 0.01) end;
  charge := public.wallet_charge_order(
    order_key, p_buyer_id, inv.seller_id, charge_amount, fee, 'ORD-' || order_key::text, inv.currency
  );
  IF charge.id IS NULL OR charge.order_id IS DISTINCT FROM order_key OR charge.status <> 'posted' THEN
    RAISE EXCEPTION 'FACTURE_TRANSACTION';
  END IF;

  IF cash_fee > 0 THEN
    UPDATE public.orders SET payment_method = 'cash_on_delivery', payment_status = 'cod_pending',
      cod_expected_amount = cash_fee, wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = order_key;
  ELSE
    UPDATE public.orders SET payment_method = 'wallet', payment_status = 'paid',
      wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = order_key;
  END IF;
  UPDATE public.chat_invoices SET wallet_transaction_id = charge.id, paid_at = charge.created_at WHERE id = inv.id;
  UPDATE public.conversations SET order_id = order_key WHERE id = inv.conversation_id;
  RETURN QUERY SELECT order_key, true;
END;
$$;

REVOKE ALL ON FUNCTION public.pay_chat_invoice_wallet(uuid,uuid,uuid,jsonb,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_chat_invoice_wallet(uuid,uuid,uuid,jsonb,numeric) TO service_role;

COMMIT;
