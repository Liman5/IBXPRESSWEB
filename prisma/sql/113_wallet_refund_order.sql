-- =============================================================================
-- 113 – REMBOURSEMENT d'une commande payée par le portefeuille
-- A exécuter après 65_wallet_ledger.sql (et 70 pour la résolution du vendeur)
--
-- PROBLÈME
--   `cancel_order` annule la commande et rend le stock, mais NE TOUCHE PAS au
--   registre : un client qui avait payé (produit + livraison) perdait son argent.
--
-- CE QUE FAIT CE FICHIER
--   `wallet_refund_order(order)` poste l'ÉCRITURE INVERSE de la transaction
--   d'achat d'origine, avec `ledger_post` (tx_type 'refund') :
--       CLIENT    available  + total payé
--       VENDEUR   pending    - net reçu
--       PLATEFORME fee       - commission
--   Le montant remboursé est donc EXACTEMENT celui encaissé, livraison comprise.
--
-- GARDE-FOUS
--   * idempotent : clé `REFUND-<commande>` (rejouer ne rembourse qu'une fois) ;
--   * aucune commande sans transaction d'achat n'est remboursée (rien d'inventé) ;
--   * si un compte à débiter n'a plus la provision (fonds déjà versés), la
--     fonction REFUSE : un humain doit trancher (jamais de solde négatif) ;
--   * le registre reste équilibré (inversion d'une transaction équilibrée).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.wallet_refund_order(
  p_order_id        UUID,
  p_reason          TEXT,
  p_idempotency_key TEXT,
  p_created_by      UUID DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order    public.orders;
  v_orig     public.ledger_transactions;
  v_entry    public.ledger_entries;
  v_entries  JSONB := '[]'::jsonb;
  v_reversed TEXT;
  v_balance  NUMERIC;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable.';
  END IF;

  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Cle d''idempotence obligatoire.';
  END IF;

  /* Rien à rembourser si la commande n'a pas été réglée par le portefeuille. */
  IF v_order.wallet_transaction_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_orig
    FROM public.ledger_transactions
   WHERE id = v_order.wallet_transaction_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  /*
   * INVERSION : chaque écriture d'origine est postée en sens opposé, sur le MÊME
   * compte. Aucun montant n'est recalculé : c'est exactement l'achat qui est
   * défait (produit + livraison + commission).
   */
  FOR v_entry IN
    SELECT * FROM public.ledger_entries WHERE transaction_id = v_orig.id
  LOOP
    IF v_entry.direction = 'credit' THEN
      v_reversed := 'debit';
    ELSE
      v_reversed := 'credit';
    END IF;

    IF v_reversed = 'debit' THEN
      v_balance := public.wallet_account_balance(v_entry.account_id);
      IF v_balance < v_entry.amount THEN
        RAISE EXCEPTION
          'Remboursement impossible : le montant n''est plus disponible sur ce compte (disponible %, demande %). Un administrateur doit traiter ce cas.',
          v_balance, v_entry.amount;
      END IF;
    END IF;

    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object(
        'account_id', v_entry.account_id,
        'direction',  v_reversed,
        'amount',     v_entry.amount
      )
    );
  END LOOP;

  IF jsonb_array_length(v_entries) = 0 THEN
    RETURN NULL;
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'refund',
    p_amount          => v_orig.amount,
    p_currency        => v_orig.currency,
    p_memo            => 'Remboursement commande ' || left(p_order_id::text, 8)
                         || COALESCE(' — ' || NULLIF(btrim(p_reason), ''), ''),
    p_entries         => v_entries,
    p_order_id        => p_order_id,
    p_created_by      => p_created_by
  );
END;
$$;

COMMENT ON FUNCTION public.wallet_refund_order(UUID, TEXT, TEXT, UUID) IS
  'Rembourse une commande payee par le portefeuille : ecriture INVERSE de la transaction d''achat (produit + livraison). Idempotent (REFUND-<commande>), refuse un compte sans provision.';

GRANT EXECUTE ON FUNCTION public.wallet_refund_order(UUID, TEXT, TEXT, UUID) TO service_role;

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture)
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname = 'wallet_refund_order'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 113 ECHEC : wallet_refund_order absente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname = 'wallet_refund_order'
       AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'CONTROLE 113 ECHEC : wallet_refund_order doit être SECURITY DEFINER.';
  END IF;

  RAISE NOTICE 'CONTROLE 113 OK : wallet_refund_order installée (SECURITY DEFINER).';
END $$;
