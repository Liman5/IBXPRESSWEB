-- =============================================================================
-- 70 – CORRECTIF : le vendeur d'une commande n'est pas un utilisateur
-- A executer apres 69_wallet_settings.sql
--
-- LE BUG (constate en conditions reelles)
--   Payer une commande avec le solde echouait TOUJOURS avec :
--     insert or update on table "wallets" violates foreign key constraint
--     "wallets_owner_id_fkey"
--
--   Pourquoi : `wallets.owner_id` reference `public.profiles (id)` — un COMPTE
--   utilisateur — alors que `order_items.seller_id` est un `public.seller_profiles
--   (id)` — une BOUTIQUE. Les fonctions du registre recevaient donc l'identifiant
--   de la boutique et tentaient de creer un portefeuille pour un profil qui
--   n'existe pas : la cle etrangere refusait l'insertion, et TOUTE la transaction
--   echouait. Consequence : aucun debit, aucune commande marquee payee, rien
--   d'« en attente » chez le vendeur.
--
-- LE CORRECTIF
--   Une fonction de resolution `public.seller_wallet_owner()` accepte les DEUX
--   formats d'identifiant (boutique OU compte) et renvoie toujours le COMPTE
--   proprietaire du portefeuille. Les deux fonctions du registre qui recoivent un
--   vendeur sont redefinies pour l'utiliser.
--
--   Aucun montant, aucun solde, aucune ecriture n'est modifie par ce script :
--   seules trois fonctions sont creees/redefinies (CREATE OR REPLACE).
-- =============================================================================

-- ─── Resolution : identifiant de boutique OU de compte → compte proprietaire ──
CREATE OR REPLACE FUNCTION public.seller_wallet_owner(p_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Deja un compte utilisateur (cas de tous les appels cote application).
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_id) THEN
    RETURN p_id;
  END IF;

  -- Sinon : identifiant de boutique → le compte qui la detient.
  RETURN (SELECT sp.user_id FROM public.seller_profiles sp WHERE sp.id = p_id);
END;
$$;

COMMENT ON FUNCTION public.seller_wallet_owner(UUID) IS
  'Rend le COMPTE (profiles.id) proprietaire du portefeuille, que l''identifiant fourni soit celui d''une boutique (seller_profiles.id) ou d''un compte (profiles.id). Corrige l''echec de paiement par le solde (migration 70).';

GRANT EXECUTE ON FUNCTION public.seller_wallet_owner(UUID) TO service_role;

-- ─── Reecriture de wallet_charge_order (identique + resolution du vendeur) ────
CREATE OR REPLACE FUNCTION public.wallet_charge_order(
  p_order_id        UUID,
  p_buyer_id        UUID,
  p_seller_id       UUID,
  p_amount          NUMERIC,
  p_platform_fee    NUMERIC,
  p_idempotency_key TEXT,
  p_currency        TEXT DEFAULT 'XOF'
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer   public.wallets;
  v_seller     public.wallets;
  v_platform   public.wallets;
  v_acc_cust   UUID;
  v_acc_seller UUID;
  v_acc_fee    UUID;
  v_seller_net NUMERIC;
  v_available  NUMERIC;
  v_entries    JSONB;
BEGIN
  IF p_platform_fee < 0 THEN
    RAISE EXCEPTION 'La commission ne peut pas etre negative.';
  END IF;
  IF p_platform_fee >= p_amount THEN
    RAISE EXCEPTION 'La commission doit rester inferieure au montant paye.';
  END IF;

  v_seller_net := ROUND(p_amount - p_platform_fee, 2);

  v_customer := public.wallet_for_user(p_buyer_id, 'customer', p_currency);
  -- ⚠️ CORRECTIF 70 : `p_seller_id` peut etre un seller_profiles.id.
  v_seller   := public.wallet_for_user(
                  public.seller_wallet_owner(p_seller_id), 'seller', p_currency
                );
  v_platform := public.wallet_for_user(NULL, 'platform', p_currency);

  v_acc_cust   := public.wallet_account(v_customer.id, 'available', p_currency);
  v_acc_seller := public.wallet_account(v_seller.id, 'pending', p_currency);
  v_acc_fee    := public.wallet_account(v_platform.id, 'fee', p_currency);

  -- Idempotence d'abord : si l'achat est deja passe, on renvoie la transaction.
  IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE idempotency_key = p_idempotency_key) THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.idempotency_key = p_idempotency_key);
  END IF;

  -- Aucun solde negatif : on refuse d'encaisser sans provision.
  v_available := public.wallet_account_balance(v_acc_cust);
  IF v_available < p_amount THEN
    RAISE EXCEPTION 'Solde insuffisant : disponible %, demande %.', v_available, p_amount;
  END IF;

  v_entries := jsonb_build_array(
                 jsonb_build_object('account_id', v_acc_cust,   'direction', 'debit',  'amount', p_amount),
                 jsonb_build_object('account_id', v_acc_seller, 'direction', 'credit', 'amount', v_seller_net)
               );

  IF p_platform_fee > 0 THEN
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('account_id', v_acc_fee, 'direction', 'credit', 'amount', p_platform_fee)
    );
  END IF;

  RETURN public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'purchase',
    p_amount          => p_amount,
    p_currency        => p_currency,
    p_memo            => 'Achat paye par le portefeuille du client',
    p_entries         => v_entries,
    p_order_id        => p_order_id,
    p_created_by      => p_buyer_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_charge_order(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT, TEXT) TO service_role;

-- ─── Reecriture de wallet_release_sale (identique + resolution du vendeur) ────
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
BEGIN
  -- ⚠️ CORRECTIF 70 : `p_seller_id` peut etre un seller_profiles.id.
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
    p_delivery_id     => p_delivery_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_release_sale(UUID, NUMERIC, TEXT, UUID, UUID, TEXT) TO service_role;

-- =============================================================================
-- Controle (relecture seule) : les fonctions doivent exister.
--   SELECT proname FROM pg_proc
--    WHERE proname IN ('seller_wallet_owner','wallet_charge_order','wallet_release_sale');
-- =============================================================================
