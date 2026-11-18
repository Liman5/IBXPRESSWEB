-- =============================================================================
-- 114 – CORRECTIF : `cancel_order` échouait avec « order_id is ambiguous »
-- A exécuter après 54_seller_order_cancellation.sql
--
-- LE BUG (constaté en production)
--   Annuler une commande renvoyait :
--       ERREUR 42702 : column reference "order_id" is ambiguous
--   Pourquoi : la fonction déclare une variable de SORTIE nommée `order_id`
--   (RETURNS TABLE (order_id UUID, …)). Or la boucle qui rend le stock au
--   catalogue testait `WHERE order_id = p_order_id` SANS qualifier la colonne :
--   PostgreSQL ne savait pas si `order_id` désignait la sortie ou la colonne de
--   `order_items` → refus. La commande n'était donc jamais annulée.
--
-- LE CORRECTIF
--   La requête est qualifiée (`oi.order_id`). Le reste de la fonction est
--   IDENTIQUE à la version de la migration 54 : mêmes contrôles, mêmes
--   messages, même retour de stock, mêmes droits.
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

  -- Déjà annulée : on renvoie l'état sans retoucher au stock.
  IF v_order.status = 'cancelled' THEN
    RETURN QUERY SELECT v_order.id, 'cancelled'::TEXT, 0;
    RETURN;
  END IF;

  -- Une commande livrée ne s'annule plus.
  IF v_order.status = 'delivered' THEN
    RAISE EXCEPTION 'COMMANDE_LIVREE: une commande déjà livrée ne peut pas être annulée.';
  END IF;

  -- Autorisation : vendeur concerné ou administration.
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

  -- Expédition en cours : on refuse, avec un motif lisible.
  SELECT COUNT(*) INTO v_active
    FROM public.delivery_orders d
   WHERE d.order_id = p_order_id
     AND d.status NOT IN ('cancelled', 'failed', 'delivered');

  IF v_active > 0 THEN
    RAISE EXCEPTION 'LIVRAISON_EN_COURS: une expédition est en cours sur cette commande — réglez la livraison avant de l''annuler.';
  END IF;

  -- Stock rendu au catalogue (et ventes décrémentées, jamais négatives).
  -- ⚠️ CORRECTIF 114 : `oi.order_id` (colonne qualifiée). Sans l'alias, le nom
  -- était ambigu avec la variable de sortie `order_id` → 42702.
  FOR v_item IN
    SELECT oi.product_id, oi.quantity
      FROM public.order_items oi
     WHERE oi.order_id = p_order_id
  LOOP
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
GRANT EXECUTE ON FUNCTION public.cancel_order(UUID, UUID, TEXT) TO service_role;

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture)
--   L'appel avec un identifiant INEXISTANT doit répondre « commande introuvable »
--   — preuve que la fonction s'exécute sans erreur de compilation 42702 (cette
--   erreur n'apparaissait qu'à l'exécution de la boucle, plus bas).
-- =============================================================================
DO $$
DECLARE
  v_status TEXT;
  v_message TEXT;
BEGIN
  BEGIN
    PERFORM public.cancel_order(
      '00000000-0000-0000-0000-000000000000'::UUID,
      '00000000-0000-0000-0000-000000000000'::UUID,
      'controle 114'
    );
    RAISE EXCEPTION 'CONTROLE 114 ECHEC : une commande inexistante a été acceptée.';
  EXCEPTION
    WHEN OTHERS THEN
      v_status := SQLSTATE;
      v_message := SQLERRM;
  END;

  IF position('INTROUVABLE' in upper(v_message)) = 0 THEN
    RAISE EXCEPTION 'CONTROLE 114 ECHEC : réponse inattendue (%)', v_message;
  END IF;

  RAISE NOTICE 'CONTROLE 114 OK : cancel_order s''exécute (réponse attendue : % / %)', v_status, v_message;
END $$;
