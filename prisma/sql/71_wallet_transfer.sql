-- =============================================================================
-- 71 – TRANSFERT D'ARGENT ENTRE PERSONNES (portefeuille IBX)
-- A executer apres 70_fix_seller_wallet_owner.sql
--
-- CE QUE ÇA PERMET
--   Un utilisateur envoie une partie de son solde disponible a un AUTRE
--   utilisateur d'IBXpress, en le designant par son e-mail ou son telephone. Le
--   destinataire peut utiliser ce solde immediatement : payer une commande, ou
--   (s'il est vendeur) le retrouver dans son portefeuille.
--
-- CE QUE ÇA N'EST PAS
--   * ce n'est PAS un retrait : l'argent ne quitte jamais la plateforme, il
--     change simplement de proprietaire (deux ecritures, un debit et un credit) ;
--   * un transfert est DEFINITIF : il n'existe pas d'annulation par l'emetteur.
--     Toute erreur passe par un litige, examine par un administrateur.
--
-- GARDE-FOUS (dans la fonction, pas seulement dans l'interface)
--   * on ne se transfere pas de l'argent a soi-meme ;
--   * le montant doit etre strictement positif ;
--   * le solde DISPONIBLE de l'emetteur est verifie par la base : jamais de solde
--     negatif (les montants « en attente » ou « en litige » ne sont pas
--     transferables) ;
--   * l'operation est IDEMPOTENTE (cle unique) : rejouer l'appel ne debite qu'une
--     fois.
-- =============================================================================

-- ─── 1. Autoriser le type de transaction « transfer » ────────────────────────
-- `tx_type` est un TEXT avec contrainte : on la remplace proprement (on cherche
-- la contrainte existante au lieu de supposer son nom).
DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.ledger_transactions'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%tx_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.ledger_transactions DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.ledger_transactions
  ADD CONSTRAINT ledger_transactions_tx_type_check
  CHECK (tx_type IN (
    'deposit',
    'purchase',
    'sale_release',
    'sale_pending',
    'platform_fee',
    'courier_earning',
    'refund',
    'refund_reserve',
    'withdrawal',
    'withdrawal_return',
    'dispute_hold',
    'dispute_release',
    'adjustment',
    'correction',
    'settlement_diff',
    -- Transfert entre deux personnes : le solde change de proprietaire.
    'transfer'
  ));

-- ─── 2. Traçabilité du transfert (qui a envoyé, à qui) ───────────────────────
ALTER TABLE public.ledger_transactions
  ADD COLUMN IF NOT EXISTS transfer_counterparty_id UUID
  REFERENCES public.profiles (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.ledger_transactions.transfer_counterparty_id IS
  'Pour un transfert entre personnes : le COMPTE d''en face (destinataire vu par l''emetteur, emetteur vu par le destinataire). NULL pour les autres types.';

CREATE INDEX IF NOT EXISTS idx_ledger_tx_transfer
  ON public.ledger_transactions (transfer_counterparty_id)
  WHERE transfer_counterparty_id IS NOT NULL;

-- ─── 3. La fonction de transfert ─────────────────────────────────────────────
/**
 * Transfere un montant du solde DISPONIBLE d'un utilisateur vers le solde
 * disponible d'un autre.
 *
 *   EMETTEUR      disponible  -montant
 *   DESTINATAIRE  disponible  +montant
 *
 * Le total est inchange : aucune creation d'argent, aucune commission. Les
 * montants « en attente » (ventes non livrees) et « en litige » ne sont jamais
 * touches : seuls des fonds reellement disponibles partent.
 */
CREATE OR REPLACE FUNCTION public.wallet_transfer(
  p_from_user       UUID,
  p_to_user         UUID,
  p_amount          NUMERIC,
  p_idempotency_key TEXT,
  p_memo            TEXT DEFAULT NULL,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from       public.wallets;
  v_to         public.wallets;
  v_acc_from   UUID;
  v_acc_to     UUID;
  v_available  NUMERIC;
BEGIN
  IF p_from_user IS NULL OR p_to_user IS NULL THEN
    RAISE EXCEPTION 'Destinataire introuvable : verifiez l''e-mail ou le numero.';
  END IF;

  IF p_from_user = p_to_user THEN
    RAISE EXCEPTION 'Un transfert vers soi-meme n''a pas de sens.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit etre superieur a zero.';
  END IF;

  v_from := public.wallet_for_user(p_from_user, 'customer', p_currency);
  v_to   := public.wallet_for_user(p_to_user, 'customer', p_currency);

  v_acc_from := public.wallet_account(v_from.id, 'available', p_currency);
  v_acc_to   := public.wallet_account(v_to.id, 'available', p_currency);

  -- Idempotence d'abord : rejouer l'appel ne doit pas debiter deux fois.
  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  v_available := public.wallet_account_balance(v_acc_from);
  IF v_available < p_amount THEN
    RAISE EXCEPTION 'Solde insuffisant : disponible %, demande %.', v_available, p_amount;
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'transfer',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => COALESCE(NULLIF(btrim(COALESCE(p_memo, '')), ''), 'Transfert entre personnes'),
    p_entries         => jsonb_build_array(
                           jsonb_build_object('account_id', v_acc_from, 'direction', 'debit',  'amount', p_amount),
                           jsonb_build_object('account_id', v_acc_to,   'direction', 'credit', 'amount', p_amount)
                         ),
    p_created_by      => p_from_user
  );
END;
$$;

COMMENT ON FUNCTION public.wallet_transfer(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) IS
  'Transfert entre personnes : debite le solde disponible de l''emetteur, credite celui du destinataire. Idempotent.';

GRANT EXECUTE ON FUNCTION public.wallet_transfer(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;

-- ─── 4. Le compte d'en face, tel qu'il doit s'afficher ───────────────────────
/**
 * Renseigne `transfer_counterparty_id` APRES l'ecriture : le destinataire doit
 * voir qui lui a envoyé l'argent, et l'emetteur a qui il l'a envoyé.
 */
CREATE OR REPLACE FUNCTION public.wallet_link_transfer_counterparty(
  p_transaction_id UUID,
  p_counterparty   UUID
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ledger_transactions
     SET transfer_counterparty_id = p_counterparty
   WHERE id = p_transaction_id
     AND tx_type = 'transfer';
$$;

GRANT EXECUTE ON FUNCTION public.wallet_link_transfer_counterparty(UUID, UUID) TO service_role;

-- =============================================================================
-- Controle (relecture seule) :
--   SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conrelid = 'public.ledger_transactions'::regclass AND contype = 'c';
--   SELECT proname FROM pg_proc WHERE proname = 'wallet_transfer';
--
-- PURGE des transferts de TEST (apres la mise en service, quand le mode
-- simulation aura servi) : on passe par une transaction de CORRECTION, jamais par
-- une suppression d'ecritures. A executer par un administrateur, en connaissance
-- de cause :
--
--   -- 1. reperer les transferts a purger
--   SELECT t.id, t.reference, t.amount, t.created_at, t.transfer_counterparty_id
--     FROM public.ledger_transactions t
--    WHERE t.tx_type = 'transfer'
--    ORDER BY t.created_at DESC;
--
--   -- 2. neutraliser un transfert : rejouer l'inverse avec `wallet_correction`
--   --    (deux ecritures opposees), puis retablir les soldes.
-- =============================================================================
