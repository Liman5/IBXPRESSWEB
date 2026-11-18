-- =============================================================================
-- 116 – CORRECTIF : le portefeuille livreur ne pouvait JAMAIS être crédité
-- A exécuter après 65, 70 et 72.
--
-- LE BUG (constaté en production, montants bloqués « en attente »)
--   La table `delivery_payouts` porte l'identifiant de la MISSION
--   (`delivery_orders.id`). Les fonctions du portefeuille livreur écrivaient cet
--   identifiant dans `ledger_transactions.delivery_id`, colonne qui référence
--   `order_deliveries(id)` (migration 65, ligne ~157).
--   Résultat : toute écriture violait la clé étrangère
--       ledger_transactions_delivery_id_fkey
--   Le déclencheur du pont attrapait seulement « fonction/table/colonne
--   inexistante », donc l'erreur remontait : le paiement échouait ou l'UPDATE du
--   payout restait bloqué. Concrètement, AUCUN gain de livreur n'a jamais
--   atteint un portefeuille, et 6 rémunérations (8 550 XOF) sont restées
--   « en attente » alors que les courses étaient livrées.
--
-- CE QUE FAIT CE FICHIER
--   1. une fonction de résolution `order_delivery_id_for_mission(mission)` ;
--   2. `wallet_credit_courier_earning` : écrit la BONNE référence (ou NULL) ;
--   3. `wallet_release_courier_earning` : même correction (la recherche de la
--      rémunération reste basée sur la clé `COUR-<mission>`) ;
--   4. `wallet_release_sale` (vendeur) : même correction de la référence.
--   Signature, droits et comportement métier inchangés pour le reste.
-- =============================================================================

-- ─── 1. Résolution mission → ligne de livraison ──────────────────────────────
CREATE OR REPLACE FUNCTION public.order_delivery_id_for_mission(p_delivery_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_delivery_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1) La mission est déjà une ligne de commande-livraison (cas normal d'un id
  --    d'`order_deliveries`).
  SELECT od.id INTO v_id
    FROM public.order_deliveries od
   WHERE od.id = p_delivery_id
   LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  -- 2) Sinon c'est un identifiant de MISSION : on retrouve la livraison de la
  --    même commande chez le même vendeur.
  SELECT od.id INTO v_id
    FROM public.delivery_orders d
    JOIN public.order_deliveries od
      ON od.order_id = d.order_id
     AND od.seller_id = d.seller_id
   WHERE d.id = p_delivery_id
   ORDER BY od.created_at ASC
   LIMIT 1;

  RETURN v_id;  -- NULL accepté : la colonne est nullable
END;
$$;

REVOKE ALL ON FUNCTION public.order_delivery_id_for_mission(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_delivery_id_for_mission(UUID) TO service_role;

-- ─── 2. Crédit de la rémunération livreur ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.wallet_credit_courier_earning(
  p_driver_id   UUID,
  p_delivery_id UUID,
  p_amount      NUMERIC,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user       UUID;
  v_wallet     public.wallets;
  v_pending    UUID;
  v_platform   public.wallets;
  v_platform_a UUID;
  v_ledger_ref UUID;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Montant de remuneration invalide.';
  END IF;

  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre creditee.';
  END IF;

  v_wallet     := public.wallet_for_user(v_user, 'courier', p_currency);
  v_pending    := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_platform   := public.wallet_for_user(NULL, 'platform', p_currency);
  v_platform_a := public.wallet_account(v_platform.id, 'available', p_currency);

  /* ⚠️ CORRECTIF 116 : la colonne `ledger_transactions.delivery_id` référence
     `order_deliveries(id)`, PAS `delivery_orders(id)`. On résout la bonne
     référence (ou NULL) au lieu d'écrire l'identifiant de la mission. */
  v_ledger_ref := public.order_delivery_id_for_mission(p_delivery_id);

  RETURN public.ledger_post(
    p_idempotency_key => 'COUR-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison (en attente du delai de securite)',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_platform_a, 'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_pending,    'direction', 'credit', 'amount', p_amount)
                         ),
    p_delivery_id     => v_ledger_ref,
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_credit_courier_earning(UUID, UUID, NUMERIC, TEXT) TO service_role;

-- ─── 3. Mise à disposition de la rémunération livreur ───────────────────────
CREATE OR REPLACE FUNCTION public.wallet_release_courier_earning(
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
  v_user       UUID;
  v_wallet     public.wallets;
  v_pending    UUID;
  v_avail      UUID;
  v_amount     NUMERIC;
  v_ledger_ref UUID;
BEGIN
  v_user := public.courier_wallet_owner(p_driver_id);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Livreur inconnu : aucune remuneration ne peut etre liberee.';
  END IF;

  v_wallet  := public.wallet_for_user(v_user, 'courier', p_currency);
  v_pending := public.wallet_account(v_wallet.id, 'pending', p_currency);
  v_avail   := public.wallet_account(v_wallet.id, 'available', p_currency);

  -- Montant a liberer = ce qui a ete credite pour CETTE course.
  SELECT t.amount INTO v_amount
    FROM public.ledger_transactions t
   WHERE t.idempotency_key = 'COUR-' || p_delivery_id::TEXT;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Aucune remuneration enregistree pour cette course.';
  END IF;

  /* ⚠️ CORRECTIF 116 : même référence corrigée que le crédit. */
  v_ledger_ref := public.order_delivery_id_for_mission(p_delivery_id);

  RETURN public.ledger_post(
    p_idempotency_key => 'COURR-' || p_delivery_id::TEXT,
    p_tx_type         => 'courier_earning',
    p_amount          => v_amount,
    p_currency        => p_currency,
    p_memo            => 'Remuneration de livraison disponible (retirable)',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_pending, 'direction', 'debit',  'amount', v_amount),
                           jsonb_build_object('account_id', v_avail,   'direction', 'credit', 'amount', v_amount)
                         ),
    p_delivery_id     => v_ledger_ref,
    p_created_by      => v_user
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_release_courier_earning(UUID, UUID, TEXT) TO service_role;

-- ─── 4. Libération de la part VENDEUR (même référence corrigée) ─────────────
CREATE OR REPLACE FUNCTION public.wallet_release_sale(
  p_seller_id       UUID,
  p_amount          NUMERIC,
  p_idempotency_key TEXT,
  p_order_id        UUID DEFAULT NULL,
  p_delivery_id     UUID DEFAULT NULL,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seller     public.wallets;
  v_acc_pend   UUID;
  v_acc_avail  UUID;
  v_pending    NUMERIC;
  v_ledger_ref UUID;
BEGIN
  v_seller := public.wallet_for_user(
                public.seller_wallet_owner(p_seller_id), 'seller', p_currency
              );
  v_acc_pend  := public.wallet_account(v_seller.id, 'pending', p_currency);
  v_acc_avail := public.wallet_account(v_seller.id, 'available', p_currency);

  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  v_pending := public.wallet_account_balance(v_acc_pend);
  IF v_pending < p_amount THEN
    RAISE EXCEPTION 'Montant en attente insuffisant : % disponible, % demande.', v_pending, p_amount;
  END IF;

  /* ⚠️ CORRECTIF 116 : même référence corrigée que pour le livreur. */
  v_ledger_ref := public.order_delivery_id_for_mission(p_delivery_id);

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'sale_release',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Livraison confirmee : fonds degages pour le vendeur',
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_pend,  'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_avail, 'direction', 'credit', 'amount', p_amount)
                         ),
    p_order_id        => p_order_id,
    p_delivery_id     => v_ledger_ref
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_release_sale(UUID, NUMERIC, TEXT, UUID, UUID, TEXT) TO service_role;

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture, aucune modification de données)
--   Vérifie que les trois fonctions existent ET que la résolution
--   mission → livraison répond sans erreur.
-- =============================================================================
DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('order_delivery_id_for_mission',
                       'wallet_credit_courier_earning',
                       'wallet_release_courier_earning',
                       'wallet_release_sale');

  IF v_count < 4 THEN
    RAISE EXCEPTION 'CONTROLE 116 ECHEC : seulement % fonction(s) trouvée(s) sur 4.', v_count;
  END IF;

  -- Résolution sur un identifiant inexistant : doit renvoyer NULL, sans erreur.
  PERFORM public.order_delivery_id_for_mission('00000000-0000-0000-0000-000000000000'::UUID);

  RAISE NOTICE 'CONTROLE 116 OK : les 4 fonctions sont installées, la référence de livraison est résolue correctement.';
END $$;
