-- =============================================================================
-- 54 – Annulation d'une commande par le vendeur (stock rendu, traçable)
-- A executer apres 53_chat_invoices_passive_payment.sql
--
-- POURQUOI UNE FONCTION
--   Annuler une commande ne se résume pas à changer un statut : le stock réservé
--   par `create_order` doit REVENIR au catalogue, et le compteur de ventes
--   redescendre. Fait côté client, ce calcul serait à la fois non atomique et
--   falsifiable. Tout se passe donc dans une seule transaction, côté serveur.
--
-- RÈGLES
--   1. seul un VENDEUR ayant des articles dans la commande (ou l'administration)
--      peut annuler ;
--   2. une commande DÉJÀ LIVRÉE ne s'annule pas (elle se rembourse, autre sujet) ;
--   3. une commande dont une EXPÉDITION est en cours ne s'annule pas ici : il
--      faut d'abord régler la livraison, sinon le livreur se déplacerait pour
--      rien ;
--   4. l'annulation est IDEMPOTENTE : rappeler la fonction ne rend pas le stock
--      une deuxième fois ;
--   5. le motif est conservé dans la note de la commande.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.cancel_order(
  p_order_id UUID,
  p_actor_id UUID,
  p_reason   TEXT DEFAULT NULL
)
RETURNS TABLE (order_id UUID, status TEXT, restored_items INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order     public.orders;
  v_is_admin  BOOLEAN := FALSE;
  v_is_seller BOOLEAN := FALSE;
  v_active    INTEGER := 0;
  v_item      RECORD;
  v_restored  INTEGER := 0;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: commande manquante.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'COMMANDE_INTROUVABLE: cette commande n''existe plus.';
  END IF;

  -- 4. Déjà annulée : on renvoie l'état sans retoucher au stock.
  IF v_order.status = 'cancelled' THEN
    RETURN QUERY SELECT v_order.id, 'cancelled'::TEXT, 0;
    RETURN;
  END IF;

  -- 2. Une commande livrée ne s'annule plus.
  IF v_order.status = 'delivered' THEN
    RAISE EXCEPTION 'COMMANDE_LIVREE: une commande déjà livrée ne peut pas être annulée.';
  END IF;

  -- 1. Autorisation : vendeur concerné ou administration.
  SELECT public.is_admin() INTO v_is_admin;

  SELECT EXISTS (
    SELECT 1
      FROM public.order_items oi
      JOIN public.seller_profiles sp ON sp.id = oi.seller_id
     WHERE oi.order_id = p_order_id
       AND sp.user_id = p_actor_id
  ) INTO v_is_seller;

  IF NOT (COALESCE(v_is_admin, FALSE) OR v_is_seller) THEN
    RAISE EXCEPTION 'COMMANDE_INTERDITE: seul le vendeur concerné ou l''administration peut annuler cette commande.';
  END IF;

  -- 3. Expédition en cours : on refuse, avec un motif lisible.
  SELECT COUNT(*) INTO v_active
    FROM public.delivery_orders d
   WHERE d.order_id = p_order_id
     AND d.status NOT IN ('cancelled', 'failed', 'delivered');

  IF v_active > 0 THEN
    RAISE EXCEPTION 'LIVRAISON_EN_COURS: une expédition est en cours sur cette commande — réglez la livraison avant de l''annuler.';
  END IF;

  -- 5. Stock rendu au catalogue (et ventes décrémentées, jamais négatives).
  FOR v_item IN SELECT product_id, quantity FROM public.order_items WHERE order_id = p_order_id LOOP
    UPDATE public.products
       SET stock = COALESCE(stock, 0) + v_item.quantity,
           sold  = GREATEST(COALESCE(sold, 0) - v_item.quantity, 0)
     WHERE id = v_item.product_id;
    v_restored := v_restored + 1;
  END LOOP;

  UPDATE public.orders
     SET status = 'cancelled',
         note   = COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), note)
   WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'cancelled'::TEXT, v_restored;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order(UUID, UUID, TEXT) FROM PUBLIC;

-- Seul le serveur (clé service_role) peut annuler une commande : on lui redonne
-- explicitement le droit d'exécution après le retrait du grant par défaut.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.cancel_order(UUID, UUID, TEXT) TO service_role;
  END IF;
END $$;

-- =============================================================================
-- 54b – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT * FROM public.cancel_order('<commande>', '<profil_vendeur>', 'Rupture de stock');
-- =============================================================================
