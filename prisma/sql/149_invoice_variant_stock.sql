BEGIN;
CREATE OR REPLACE FUNCTION public.create_invoice_order(
  p_invoice_id UUID,
  p_actor_id   UUID
)
RETURNS TABLE (order_id UUID, total_amount NUMERIC, currency TEXT, item_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv      public.chat_invoices;
  v_seller   UUID;
  v_order_id UUID;
  v_total    NUMERIC(12,2);
  v_count    INTEGER := 0;
  v_payment  public.payment_method_enum := NULL;
  v_line     JSONB;
  v_prod     RECORD;
  v_pid UUID;
  v_variant public.product_variants;
  v_qty      INTEGER;
  v_unit     NUMERIC(12,2);
BEGIN
  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE: facture manquante.';
  END IF;

  SELECT * INTO v_inv FROM public.chat_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'FACTURE_INTROUVABLE: cette facture n''existe plus.';
  END IF;

  -- Seul le vendeur de la facture peut confirmer.
  SELECT sp.user_id INTO v_seller FROM public.seller_profiles sp WHERE sp.id = v_inv.seller_id;
  IF v_seller IS NULL OR v_seller <> p_actor_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE: seul le vendeur peut confirmer cette facture.';
  END IF;

  -- Idempotence : une facture déjà confirmée renvoie SA commande.
  IF v_inv.order_id IS NOT NULL THEN
    RETURN QUERY
      SELECT o.id, o.total_amount, o.currency,
             COALESCE((SELECT SUM(oi.quantity)::INTEGER FROM public.order_items oi WHERE oi.order_id = o.id), 0)
        FROM public.orders o WHERE o.id = v_inv.order_id;
    RETURN;
  END IF;

  IF v_inv.status <> 'declared' THEN
    RAISE EXCEPTION 'FACTURE_ETAT: le client n''a pas encore annoncé son paiement.';
  END IF;

  -- L'adresse de livraison est indispensable : sans elle, aucune expédition.
  IF v_inv.delivery_address_id IS NULL THEN
    RAISE EXCEPTION 'ADRESSE_MANQUANTE: le client n''a pas fourni d''adresse de livraison.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.addresses a WHERE a.id = v_inv.delivery_address_id) THEN
    RAISE EXCEPTION 'ADRESSE_INTROUVABLE: l''adresse de livraison de cette facture n''existe plus.';
  END IF;

  IF v_inv.items IS NULL OR jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE: aucune ligne à commander.';
  END IF;

  IF v_inv.payment_method IS NOT NULL THEN
    v_payment := v_inv.payment_method::public.payment_method_enum;
  END IF;

  INSERT INTO public.orders (user_id, address_id, status, total_amount, currency, payment_method, note)
  VALUES (
    v_inv.buyer_id,
    v_inv.delivery_address_id,
    'pending',
    0,
    v_inv.currency,
    v_payment,
    'Facture ' || upper(left(v_inv.id::text, 8))
  )
  RETURNING id INTO v_order_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_pid  := NULLIF(v_line ->> 'product_id', '')::UUID;
    v_qty  := COALESCE((v_line ->> 'quantity')::INTEGER, 0);
    v_unit := COALESCE((v_line ->> 'unit_price')::NUMERIC, 0);

    IF v_pid IS NULL OR v_qty <= 0 OR v_unit < 0 THEN
      RAISE EXCEPTION 'FACTURE_INVALIDE: ligne de facture incorrecte.';
    END IF;

    SELECT id, seller_id, name, stock, is_active
      INTO v_prod
      FROM public.products
     WHERE id = v_pid
       FOR UPDATE;

    IF v_prod.id IS NULL THEN
      RAISE EXCEPTION 'PRODUIT_INTROUVABLE: un produit de la facture n''existe plus.';
    END IF;

    IF v_prod.seller_id <> v_inv.seller_id THEN
      RAISE EXCEPTION 'FACTURE_INTERDITE: un produit facturé n''appartient pas à ce vendeur.';
    END IF;

    IF v_prod.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'PRODUIT_INDISPONIBLE: « % » n''est plus en vente.', v_prod.name;
    END IF;

    IF NULLIF(v_line->>'variant_id','') IS NOT NULL THEN
      SELECT * INTO v_variant FROM public.product_variants
        WHERE id=(v_line->>'variant_id')::uuid AND product_id=v_pid AND is_active FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'VARIANTE_INDISPONIBLE'; END IF;
      PERFORM public.ibx_take_variant_stock(v_variant.id,v_qty);
      INSERT INTO public.order_items(order_id,seller_id,product_id,product_name,quantity,unit_price,total_price,currency,variant_id,variant_label,variant_sku)
      VALUES(v_order_id,v_inv.seller_id,v_pid,v_prod.name,v_qty,v_unit,round(v_qty*v_unit,2),v_inv.currency,
        v_variant.id,concat_ws(' / ',v_variant.option1_value,v_variant.option2_value,v_variant.option3_value),v_variant.sku);
      UPDATE public.products SET sold=coalesce(sold,0)+v_qty WHERE id=v_pid;
      v_count:=v_count+v_qty;
      CONTINUE;
    END IF;
    IF EXISTS(SELECT 1 FROM public.product_variants WHERE product_id=v_pid) THEN
      RAISE EXCEPTION 'VARIANTE_REQUISE';
    END IF;
    IF COALESCE(v_prod.stock, 0) < v_qty THEN
      RAISE EXCEPTION 'STOCK_INSUFFISANT: « % » (stock disponible : %).', v_prod.name, COALESCE(v_prod.stock, 0);
    END IF;

    INSERT INTO public.order_items (
      order_id, seller_id, product_id, product_name, quantity, unit_price, total_price, currency
    ) VALUES (
      v_order_id, v_inv.seller_id, v_prod.id, v_prod.name, v_qty, v_unit,
      ROUND(v_unit * v_qty, 2), v_inv.currency
    );

    UPDATE public.products
       SET stock = stock - v_qty,
           sold  = sold + v_qty
     WHERE id = v_prod.id;

    v_count := v_count + v_qty;
  END LOOP;

  v_total := ROUND(v_inv.total_amount, 2);
  IF v_total <= 0 THEN
    SELECT ROUND(COALESCE(SUM(total_price), 0), 2) INTO v_total
      FROM public.order_items oi WHERE oi.order_id = v_order_id;
  END IF;

  UPDATE public.orders SET total_amount = v_total WHERE id = v_order_id;

  UPDATE public.chat_invoices
     SET status = 'paid', order_id = v_order_id, paid_at = NOW()
   WHERE id = v_inv.id;

  RETURN QUERY SELECT v_order_id, v_total, v_inv.currency, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice_order(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_invoice_order(uuid,uuid) TO service_role;
COMMIT;
