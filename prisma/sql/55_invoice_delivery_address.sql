-- =============================================================================
-- 55 – Facture : adresse de livraison OBLIGATOIRE avant paiement
-- A executer apres 53_chat_invoices_passive_payment.sql
--
-- CONSTAT (signalé par l'usage)
--   Une commande créée depuis une facture n'avait AUCUNE adresse : le vendeur ne
--   pouvait donc pas créer d'expédition (le formulaire exige une adresse de
--   livraison), et la commande restait bloquée, invisible pour les livreurs.
--
-- CE QUI CHANGE
--   1. la facture porte l'adresse de livraison choisie ou saisie par le client
--      (`delivery_address_id`) + un instantané lisible (`delivery_address`) ;
--   2. la commande créée à la confirmation du vendeur reprend CETTE adresse ;
--   3. sans adresse complète, la confirmation est REFUSÉE : mieux vaut bloquer
--      au moment du paiement que livrer une commande inexpédiable.
--
-- L'instantané est conservé même si le client supprime ensuite son adresse : une
-- commande passée doit rester lisible des années plus tard.
-- =============================================================================

ALTER TABLE public.chat_invoices
  ADD COLUMN IF NOT EXISTS delivery_address_id UUID REFERENCES public.addresses (id) ON DELETE SET NULL;

ALTER TABLE public.chat_invoices
  ADD COLUMN IF NOT EXISTS delivery_address JSONB;

CREATE INDEX IF NOT EXISTS idx_chat_invoices_address
  ON public.chat_invoices (delivery_address_id) WHERE delivery_address_id IS NOT NULL;

-- =============================================================================
-- 55b – Commande depuis une facture : l'adresse est reprise
-- =============================================================================
-- Remplace la version de la migration 53. Les règles restent les mêmes, avec
-- deux ajouts :
--   * l'adresse de livraison est OBLIGATOIRE (erreur ADRESSE_MANQUANTE sinon) ;
--   * la commande créée porte cette adresse (`orders.address_id`), ce qui rend
--     l'expédition possible côté vendeur sans rien ressaisir.
-- =============================================================================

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
  v_pid      UUID;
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
      FROM public.order_items WHERE order_id = v_order_id;
  END IF;

  UPDATE public.orders SET total_amount = v_total WHERE id = v_order_id;

  UPDATE public.chat_invoices
     SET status = 'paid', order_id = v_order_id, paid_at = NOW()
   WHERE id = v_inv.id;

  RETURN QUERY SELECT v_order_id, v_total, v_inv.currency, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice_order(UUID, UUID) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.create_invoice_order(UUID, UUID) TO service_role;
  END IF;
END $$;

-- =============================================================================
-- 55c – Contrôle des commandes DÉJÀ créées sans adresse (facultatif, lecture)
-- =============================================================================
--   SELECT id, status, created_at FROM public.orders
--    WHERE address_id IS NULL ORDER BY created_at DESC;
--
-- Ces commandes ne peuvent pas être expédiées : le vendeur doit demander
-- l'adresse au client (bouton « Écrire au client ») avant de créer l'expédition.
-- =============================================================================
