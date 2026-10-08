-- =============================================================================
-- 83 – Régie publicitaire : payer depuis LE BON portefeuille
-- A executer apres 82_sponsored_banners.sql
--
-- LE PROBLEME CORRIGE
--   La version de `wallet_charge_banner_campaign` livrée avec la 82 débitait
--   TOUJOURS le portefeuille VENDEUR (les gains des ventes). Or l'argent qu'une
--   personne voit sur son portefeuille — et qu'elle recharge — se trouve dans son
--   portefeuille CLIENT (c'est aussi celui que le panier utilise pour régler ses
--   commandes). Un vendeur avec 2 000 FCFA de solde client et 0 FCFA de gains
--   voyait donc « solde 0 » et ne pouvait rien payer.
--
-- LA CORRECTION
--   * la fonction accepte désormais le portefeuille à débiter
--     (`p_wallet_type`) ; laissé vide, le choix est AUTOMATIQUE :
--         1. le portefeuille CLIENT s'il suffit (le solde que la personne voit) ;
--         2. sinon le portefeuille VENDEUR s'il suffit (ses gains) ;
--         3. sinon le plus garni des deux, pour que le message d'erreur annonce
--            le montant RÉEL qui manque.
--   * le message d'erreur nomme le portefeuille concerné.
--
-- Re-executable sans risque.
-- =============================================================================

-- L'ancienne signature (3 arguments) est retirée : la garder créerait une
-- SURCHARGE ambiguë (un appel à 3 arguments deviendrait indéterminé).
DROP FUNCTION IF EXISTS public.wallet_charge_banner_campaign(UUID, UUID, TEXT);

/**
 * Règlement d'une campagne publicitaire depuis le solde IBX.
 *
 *   PAYEUR (portefeuille client ou vendeur)  disponible  -prix
 *   PLATEFORME (commissions)                 fee         +prix
 *
 * On ne fait JAMAIS « solde = solde - prix » : le débit passe par `ledger_post`
 * (double-entrée + clé d'idempotence). Rejouer l'appel renvoie la transaction
 * existante au lieu de débiter deux fois. Une campagne à 0 F (offerte) est
 * simplement marquée payée, sans mouvement d'argent — un montant nul serait
 * refusé par le registre.
 */
CREATE OR REPLACE FUNCTION public.wallet_charge_banner_campaign(
  p_campaign_id     UUID,
  p_payer_id        UUID,
  p_idempotency_key TEXT,
  p_wallet_type     TEXT DEFAULT NULL
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign    public.banner_campaigns;
  v_payer       public.wallets;
  v_platform    public.wallets;
  v_acc_payer   UUID;
  v_acc_fee     UUID;
  v_available   NUMERIC;
  v_customer    NUMERIC := 0;
  v_seller      NUMERIC := 0;
  v_wallet_type TEXT;
  v_entries     JSONB;
  v_tx          public.ledger_transactions;
  v_existing    public.ledger_transactions;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Cle d''idempotence obligatoire.';
  END IF;

  -- (1) Idempotence : une campagne ne se paie qu'une fois.
  SELECT * INTO v_existing FROM public.ledger_transactions
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN v_existing; END IF;

  SELECT * INTO v_campaign FROM public.banner_campaigns
   WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campagne introuvable.'; END IF;

  IF v_campaign.wallet_transaction_id IS NOT NULL THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.id = v_campaign.wallet_transaction_id);
  END IF;

  IF v_campaign.status NOT IN ('pending_payment','paid') THEN
    RAISE EXCEPTION 'Cette campagne ne peut pas etre reglee (statut %).', v_campaign.status;
  END IF;

  IF p_payer_id IS NULL OR v_campaign.payer_id IS DISTINCT FROM p_payer_id THEN
    RAISE EXCEPTION 'Seul le titulaire de la campagne peut la regler.';
  END IF;

  IF v_campaign.price IS NULL OR v_campaign.price < 0 THEN
    RAISE EXCEPTION 'Le prix de la campagne est invalide.';
  END IF;

  -- Campagne offerte (prix nul) : rien a debiter, elle est payee d'office.
  IF v_campaign.price = 0 THEN
    UPDATE public.banner_campaigns SET status = 'paid'
     WHERE id = v_campaign.id RETURNING * INTO v_campaign;
    RETURN NULL;
  END IF;

  IF p_wallet_type IS NOT NULL AND p_wallet_type NOT IN ('customer','seller') THEN
    RAISE EXCEPTION 'Portefeuille de paiement inconnu : % (attendu customer ou seller).', p_wallet_type;
  END IF;

  -- (2) Soldes des deux portefeuilles réellement possédés par la personne.
  SELECT COALESCE(s.available, 0) INTO v_customer
    FROM public.wallet_for_user(p_payer_id, 'customer', v_campaign.currency) w
    JOIN public.wallet_summary(w.id) s ON TRUE;

  SELECT COALESCE(s.available, 0) INTO v_seller
    FROM public.wallet_for_user(p_payer_id, 'seller', v_campaign.currency) w
    JOIN public.wallet_summary(w.id) s ON TRUE;

  -- (3) Choix du portefeuille.
  v_wallet_type := p_wallet_type;
  IF v_wallet_type IS NULL THEN
    IF v_customer >= v_campaign.price THEN
      v_wallet_type := 'customer';   -- le solde que la personne voit et recharge
    ELSIF v_seller >= v_campaign.price THEN
      v_wallet_type := 'seller';     -- ses gains de vente
    ELSIF v_customer >= v_seller THEN
      v_wallet_type := 'customer';
    ELSE
      v_wallet_type := 'seller';
    END IF;
  END IF;

  v_payer    := public.wallet_for_user(p_payer_id, v_wallet_type, v_campaign.currency);
  v_platform := public.wallet_for_user(NULL, 'platform', v_campaign.currency);

  v_acc_payer := public.wallet_account(v_payer.id, 'available', v_campaign.currency);
  v_acc_fee   := public.wallet_account(v_platform.id, 'fee', v_campaign.currency);

  -- (4) Aucun solde negatif : on refuse d'encaisser sans provision.
  v_available := public.wallet_account_balance(v_acc_payer);
  IF v_available < v_campaign.price THEN
    RAISE EXCEPTION 'Solde insuffisant : portefeuille % disponible %, campagne %.',
      CASE v_wallet_type WHEN 'seller' THEN 'vendeur (gains)' ELSE 'client' END,
      v_available, v_campaign.price;
  END IF;

  v_entries := jsonb_build_array(
    jsonb_build_object('account_id', v_acc_payer, 'direction', 'debit',  'amount', v_campaign.price),
    jsonb_build_object('account_id', v_acc_fee,   'direction', 'credit', 'amount', v_campaign.price)
  );

  v_tx := public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'banner_campaign',
    p_amount          => v_campaign.price,
    p_currency        => v_campaign.currency,
    p_memo            => 'Campagne publicitaire ' || v_campaign.placement_code
                         || ' (portefeuille ' || v_wallet_type || ')',
    p_entries         => v_entries,
    p_created_by      => p_payer_id
  );

  -- Tracabilite : la transaction sait quelle campagne elle a payee.
  UPDATE public.ledger_transactions SET banner_campaign_id = v_campaign.id WHERE id = v_tx.id;

  UPDATE public.banner_campaigns
     SET status = 'paid', wallet_transaction_id = v_tx.id
   WHERE id = v_campaign.id;

  RETURN v_tx;
END;
$$;

COMMENT ON FUNCTION public.wallet_charge_banner_campaign(UUID, UUID, TEXT, TEXT) IS
  'Reglement d''une campagne publicitaire. p_wallet_type : customer | seller | NULL (choix automatique : client d''abord, puis gains vendeur).';
