BEGIN;
-- 10 contenait une virgule finale. Les installations partielles doivent reprendre le socle avant 163.
DO $$ BEGIN
 IF to_regclass('public.seller_profiles') IS NULL OR NOT EXISTS
 (SELECT FROM pg_attribute WHERE attrelid='public.seller_profiles'::regclass AND attname='application_status' AND NOT attisdropped)
 THEN RAISE EXCEPTION 'SELLER_BASELINE_REQUIRED'; END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_seller_profiles_application_status ON public.seller_profiles(application_status);
DROP POLICY IF EXISTS seller_profiles_admin_review ON public.seller_profiles;
DROP POLICY IF EXISTS profiles_admin_role_review ON public.profiles;

CREATE TABLE public.trust_invoice_payments(
 invoice uuid PRIMARY KEY REFERENCES public.chat_invoices, payment uuid UNIQUE NOT NULL REFERENCES public.ledger_transactions,
 rate numeric NOT NULL CHECK(rate BETWEEN 0 AND 50), charged bigint NOT NULL CHECK(charged>0), cash bigint NOT NULL CHECK(cash>=0)
);
ALTER TABLE public.trust_invoice_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trust_invoice_payments FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.trust_invoice_payments TO service_role;
CREATE TRIGGER trust_invoice_locked BEFORE UPDATE OR DELETE ON public.trust_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.trust_protect();
CREATE OR REPLACE FUNCTION public.pay_chat_invoice_wallet(
  p_invoice_id uuid, p_buyer_id uuid, p_address_id uuid, p_address jsonb, p_fee_percent numeric
)
RETURNS TABLE (order_id uuid, applied boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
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
  IF p_address_id is null or p_address is null or p_fee_percent is null or p_fee_percent not between 0 and 50 THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE';
  END IF;
  IF inv.wallet_transaction_id IS NOT NULL AND inv.order_id IS NOT NULL THEN
    IF inv.delivery_address_id IS DISTINCT FROM p_address_id OR inv.delivery_address IS DISTINCT FROM p_address OR
      NOT EXISTS (SELECT FROM public.trust_invoice_payments p WHERE p.invoice=inv.id AND p.rate=p_fee_percent
        AND p.payment=inv.wallet_transaction_id) THEN RAISE EXCEPTION 'INVOICE_REPLAY_REVIEW'; END IF;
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
  IF inv.currency IS DISTINCT FROM 'XOF' OR charge_amount<=0 OR charge_amount<>trunc(charge_amount)
   OR cash_fee<>trunc(cash_fee) OR inv.total_amount<>inv.product_amount+inv.delivery_fee+inv.additional_fee-inv.discount
   OR inv.product_amount IS DISTINCT FROM (SELECT sum(total_price) FROM public.order_items WHERE order_items.order_id=order_key)
   OR EXISTS(SELECT FROM public.order_items i WHERE i.order_id=order_key AND i.seller_id IS DISTINCT FROM inv.seller_id)
   OR NOT EXISTS(SELECT FROM public.seller_profiles WHERE id=inv.seller_id AND application_status='approved' AND NOT is_banned FOR SHARE)
   OR EXISTS(SELECT FROM public.trust_order_terms t WHERE t.order_id=order_key)
   OR NOT EXISTS(SELECT FROM public.orders o WHERE o.id=order_key AND o.total_amount=charge_amount+cash_fee AND o.wallet_transaction_id IS NULL AND o.user_id=p_buyer_id FOR UPDATE)
   THEN RAISE EXCEPTION 'INVOICE_ALLOCATION_REQUIRED'; END IF;
  -- La commande vient d’être créée dans cette transaction sous verrou de facture.
  -- Ce circuit historique ne peut servir à débiter une commande protégée.
  charge := public.wallet_charge_legacy(
    order_key, p_buyer_id, inv.seller_id, charge_amount, fee, 'ORD-' || order_key::text, inv.currency
  );
  IF charge.id IS NULL OR charge.order_id IS DISTINCT FROM order_key OR charge.status <> 'posted' THEN
    RAISE EXCEPTION 'FACTURE_TRANSACTION';
  END IF;

  INSERT INTO public.trust_invoice_payments(invoice,payment,rate,charged,cash) VALUES(inv.id,charge.id,p_fee_percent,charge_amount,cash_fee);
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
