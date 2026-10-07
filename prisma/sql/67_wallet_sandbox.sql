-- =============================================================================
-- 67 – Portefeuille : tracabilite des paiements et MODE SIMULATION
-- A executer apres 66_wallet_payment_method.sql
--
-- 1. TRACABILITE : une commande payee par le portefeuille porte la transaction du
--    registre qui l'a reglee. On peut donc toujours repondre a « avec quel
--    mouvement d'argent cette commande a-t-elle ete payee ? ».
--
-- 2. MODE SIMULATION (temporaire, par decision d'exploitation)
--    Tant qu'aucun agregateur (Paystack, Flutterwave…) n'est branche, il est
--    impossible de recharger un vrai solde : impossible donc de tester le
--    portefeuille de bout en bout.
--
--    La simulation n'introduit AUCUN raccourci dangereux :
--      * elle passe par les MEMES fonctions que le reel (`wallet_deposit_topup`,
--        `wallet_withdrawal_reserve`/`settle`) : le registre reste equilibre ;
--      * chaque mouvement simule porte `provider = 'sandbox'` et une reference
--        prefixee `SIM-`, donc il est IDENTIFIABLE ;
--      * elle n'existe que si la variable serveur `IBX_WALLET_SANDBOX=1` est
--        definie : sans elle, la route de simulation repond 404 et l'interface ne
--        montre aucun bouton ;
--      * elle est plafonnee (montant par operation et total par jour et par
--        personne) pour qu'une variable oubliee en production ne devienne pas une
--        fabrique a argent.
--
--    Le jour du passage en reel : retirer la variable, puis neutraliser les
--    mouvements simules (voir la section « Purge » en fin de fichier).
-- =============================================================================

-- ─── 1. Tracabilite du paiement par portefeuille ─────────────────────────────
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS wallet_transaction_id UUID
  REFERENCES public.ledger_transactions (id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_wallet_tx ON public.orders (wallet_transaction_id);

COMMENT ON COLUMN public.orders.wallet_transaction_id IS
  'Transaction du registre qui a regle cette commande (portefeuille). NULL pour les autres moyens.';

-- ─── 2. Marquage des operations simulees ────────────────────────────────────
-- Un moyen de paiement « sandbox » sur l'intention : c'est ce qui rend la
-- simulation identifiable, donc retirable, sans jamais toucher au registre luimeme.
ALTER TABLE public.payment_intents DROP CONSTRAINT IF EXISTS payment_intents_purpose_check;
ALTER TABLE public.payment_intents ADD CONSTRAINT payment_intents_purpose_check
  CHECK (purpose IN ('wallet_topup','order_payment'));

COMMENT ON COLUMN public.payment_intents.provider IS
  'Partenaire de paiement. La valeur ''sandbox'' designe un encaissement SIMULE (aucun argent reel).';

-- ─── 3. Controle : lister les mouvements simules ────────────────────────────
--   SELECT t.reference, t.tx_type, t.amount, t.memo, t.created_at
--     FROM public.ledger_transactions t
--    WHERE t.memo ILIKE '%SIMULATION%' OR t.idempotency_key LIKE 'SIM-%'
--    ORDER BY t.created_at DESC;
--
--   SELECT id, user_id, amount, provider, status, created_at
--     FROM public.payment_intents WHERE provider = 'sandbox' ORDER BY created_at DESC;
--
--   SELECT id, reference, amount, provider, status FROM public.wallet_withdrawals
--    WHERE provider = 'sandbox' ORDER BY created_at DESC;

-- ─── 4. Purge (le jour du passage en reel) ──────────────────────────────────
-- Le registre est APPEND-ONLY : on ne supprime pas des ecritures, on les ANNULE
-- par une transaction de correction, ce qui laisse l'histoire lisible.
--
-- Pour chaque transaction simulee a annuler :
--   SELECT public.wallet_correction(
--     '<uuid de la transaction>',
--     'Purge du mode simulation avant passage a l agregateur reel',
--     'SIM-PURGE-<uuid>',
--     NULL
--   );
--
-- Puis, pour retrouver l'etat d'avant simulation, les portefeuilles doivent etre
-- VUS AVANT/APRES :
--   SELECT w.id, w.wallet_type, s.available, s.pending, s.total
--     FROM public.wallets w, public.wallet_summary(w.id) s;
--
-- ⚠️ Si une commande reelle a ete payee avec un solde simule, NE la corrigez pas
-- a l'aveugle : traitez-la comme une vente a honorer (l'argent reel arrivera par
-- l'agregateur), et documentez la decision dans `wallet_adjustments`.
-- =============================================================================
