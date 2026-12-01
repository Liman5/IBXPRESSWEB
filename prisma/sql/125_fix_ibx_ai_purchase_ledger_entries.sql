-- =============================================================================
-- 125 – IBX AI : CORRECTION DE L'ACHAT DE FORFAIT (« Écriture sans compte »)
-- =============================================================================
-- CAUSE EXACTE (reproduite en base)
--   `public.ledger_post` lit les écritures avec la clé **`account_id`**
--   (`65_wallet_ledger.sql` lignes 769, 781, 815). La migration 123 envoyait
--   `accountId` (camelCase). Résultat : `v_entry->>'account_id'` valait NULL et
--   `ledger_post` levait :
--       « Ecriture sans compte : l'identifiant de compte est obligatoire. »
--   Le débit n'était donc jamais écrit, la transaction était annulée (aucun
--   débit, aucun abonnement) et l'application affichait
--   « Achat de forfait impossible — écriture sans compte… ».
--
-- CE QUE FAIT CETTE MIGRATION
--   Recrée `ibx_ai_purchase_subscription` à l'IDENTIQUE avec les deux clés
--   corrigées en `account_id`. Aucune autre règle ne change :
--     * prix lu en base (jamais du client) ;
--     * plan actif + payant obligatoire ;
--     * solde vérifié DANS la transaction (verrou sur le portefeuille) ;
--     * idempotence par `request_key` (aucun re-débit) ;
--     * débit + abonnement + crédits = une seule transaction ;
--     * EXECUTE réservé à `service_role`.
--
-- SÉCURITÉ : `SECURITY DEFINER`, search_path figé, droits clients révoqués.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.ibx_ai_purchase_subscription(
  p_user        UUID,
  p_plan_code   TEXT,
  p_request_key TEXT,
  p_currency    TEXT DEFAULT 'XOF'
)
RETURNS TABLE (
  purchase_id     UUID,
  subscription_id UUID,
  plan_code       TEXT,
  amount          INTEGER,
  duration_days   INTEGER,
  credits_granted INTEGER,
  available_after NUMERIC,
  replayed        BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan        public.ibx_ai_plans;
  v_wallet      UUID;
  v_platform_wallet UUID;
  v_available   NUMERIC := 0;
  v_existing    public.ibx_ai_subscription_purchases;
  v_purchase_id UUID;
  v_tx          public.ledger_transactions;
  v_started     TIMESTAMPTZ := NOW();
  v_ends        TIMESTAMPTZ;
  v_live        UUID;
  v_sub         public.ibx_ai_subscriptions;
  v_credits     INTEGER := 0;
  v_acct_cust   UUID;
  v_acct_out    UUID;
  v_key         TEXT;
BEGIN
  IF p_request_key IS NULL OR btrim(p_request_key) = '' THEN
    RAISE EXCEPTION 'IBX_AI_CLE_ACHAT_MANQUANTE';
  END IF;

  -- (1) IDEMPOTENCE : une intention d'achat = un seul débit.
  SELECT * INTO v_existing FROM public.ibx_ai_subscription_purchases
   WHERE request_key = p_request_key;
  IF FOUND THEN
    RETURN QUERY
      SELECT v_existing.id, v_existing.subscription_id, p.code, v_existing.amount_xof,
             v_existing.duration_days, v_existing.credits_granted,
             COALESCE((SELECT s.available FROM public.wallet_summary(w.id) s LIMIT 1), 0),
             TRUE
        FROM public.ibx_ai_plans p
        LEFT JOIN public.wallets w ON w.owner_id = v_existing.user_id AND w.wallet_type = 'customer'
       WHERE p.id = v_existing.plan_id;
    RETURN;
  END IF;

  -- (2) PLAN : lu en base, doit être actif et payant.
  SELECT * INTO v_plan FROM public.ibx_ai_plans
   WHERE code = lower(btrim(p_plan_code)) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'IBX_AI_PLAN_INTROUVABLE';
  END IF;
  IF v_plan.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'IBX_AI_PLAN_INACTIF';
  END IF;
  IF v_plan.price_xof_month IS NULL OR v_plan.price_xof_month <= 0 THEN
    RAISE EXCEPTION 'IBX_AI_PLAN_GRATUIT';
  END IF;

  -- (3) PORTEFEUILLE de la session : verrou + solde calculés dans la transaction.
  SELECT w.id INTO v_wallet FROM public.wallets w
   WHERE w.owner_id = p_user AND w.wallet_type = 'customer' AND w.status = 'active'
   FOR UPDATE;
  IF v_wallet IS NULL THEN
    RAISE EXCEPTION 'IBX_AI_PORTEFEUILLE_ABSENT';
  END IF;

  SELECT COALESCE(s.available, 0) INTO v_available
    FROM public.wallet_summary(v_wallet) s LIMIT 1;

  IF v_available < v_plan.price_xof_month THEN
    RAISE EXCEPTION 'IBX_AI_SOLDE_INSUFFISANT:%:%',
      v_available::INTEGER, v_plan.price_xof_month;
  END IF;

  /* Portefeuille PLATEFORME (créé au besoin par le helper existant) : c'est lui
     qui reçoit le montant de l'abonnement, exactement comme une recharge part
     du compte externe de la plateforme. */
  v_platform_wallet := (public.wallet_for_user(NULL, 'platform', upper(p_currency))).id;

  -- (4) COMPTES À MOUVOIR — via les helpers EXISTANTS du registre (idempotents).
  --     Client : compte « available » de son portefeuille.
  --     Sortie : compte « external » du portefeuille PLATEFORME (même convention
  --     que `wallet_deposit_topup`, qui utilise le compte externe plateforme).
  v_acct_cust := public.wallet_account(v_wallet, 'available', upper(p_currency));
  v_acct_out  := public.wallet_account(v_platform_wallet, 'external', upper(p_currency));

  -- (5) DÉBIT — deux corrections :
  --     a) clé JSON `account_id` (et non l'ancienne clé en camelCase) ;
  --     b) `tx_type` = 'purchase' : c'est LE type existant de tout débit de
  --        paiement par le portefeuille client (`wallet_charge_order`), seul
  --        autorisé par `ledger_transactions_tx_type_check`. Le libellé de
  --        l'opération reste explicite dans le mémo.
  v_key := 'IBXAI-SUB-' || p_request_key;
  SELECT * INTO v_tx FROM public.ledger_post(
    v_key,
    'purchase',
    v_plan.price_xof_month,
    upper(p_currency),
    'Abonnement IBX AI ' || v_plan.name,
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct_cust, 'direction', 'debit',  'amount', v_plan.price_xof_month),
      jsonb_build_object('account_id', v_acct_out,  'direction', 'credit', 'amount', v_plan.price_xof_month)
    ),
    NULL, NULL, NULL, NULL, NULL, p_user
  );

  -- (6) ABONNEMENT : l'ancien est refermé, le nouveau porte la durée du plan.
  UPDATE public.ibx_ai_subscriptions s
     SET status = 'expired', ended_at = v_started
   WHERE s.user_id = p_user AND s.status IN ('active', 'past_due', 'paused')
    RETURNING s.id INTO v_live;

  IF v_plan.duration_days > 0 THEN
    v_ends := v_started + make_interval(days => v_plan.duration_days);
  ELSE
    v_ends := NULL;
  END IF;

  INSERT INTO public.ibx_ai_subscriptions
    (user_id, plan_id, status, started_at, current_period_end, next_renewal_at, source, activated_by, notes)
  VALUES
    (p_user, v_plan.id, 'active', v_started, v_ends, v_ends, 'wallet', NULL,
     'Achat Wallet IBX (' || v_plan.price_xof_month || ' FCFA)')
  RETURNING * INTO v_sub;

  INSERT INTO public.ibx_ai_subscription_events
    (subscription_id, user_id, event, to_plan_id, from_status, to_status, reason)
  VALUES
    (v_sub.id, p_user,
     CASE WHEN v_live IS NULL THEN 'created' ELSE 'plan_changed' END,
     v_plan.id,
     CASE WHEN v_live IS NULL THEN NULL ELSE 'active' END,
     'active', 'Achat Wallet IBX');

  -- (7) CRÉDITS DU NOUVEAU FORFAIT (idempotent par clé d'achat).
  IF v_plan.monthly_credits > 0 THEN
    PERFORM public.ibx_ai_credit_grant(
      p_user,
      v_plan.monthly_credits,
      'purchase',
      CASE WHEN v_ends IS NULL THEN NULL ELSE v_ends + INTERVAL '30 days' END,
      'purchase:' || p_request_key,
      p_user,
      'Forfait ' || v_plan.name,
      v_plan.code,
      to_char(v_started AT TIME ZONE 'utc', 'YYYY-MM')
    );
    v_credits := v_plan.monthly_credits;
  END IF;

  -- (8) JOURNAL D'ACHAT.
  INSERT INTO public.ibx_ai_subscription_purchases
    (user_id, plan_id, subscription_id, amount_xof, currency, request_key, ledger_tx_id,
     status, duration_days, credits_granted)
  VALUES
    (p_user, v_plan.id, v_sub.id, v_plan.price_xof_month, upper(p_currency), p_request_key,
     v_tx.id, 'completed', v_plan.duration_days, v_credits)
  RETURNING id INTO v_purchase_id;

  SELECT COALESCE(s.available, 0) INTO v_available
    FROM public.wallet_summary(v_wallet) s LIMIT 1;

  RETURN QUERY SELECT v_purchase_id, v_sub.id, v_plan.code, v_plan.price_xof_month,
                      v_plan.duration_days, v_credits, v_available, FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.ibx_ai_purchase_subscription(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ibx_ai_purchase_subscription(UUID, TEXT, TEXT, TEXT)
  TO service_role;

COMMENT ON FUNCTION public.ibx_ai_purchase_subscription(UUID, TEXT, TEXT, TEXT) IS
  'Achat atomique d''un forfait IBX AI via le Wallet IBX (ecritures account_id, correction 125).';

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTRÔLE AUTOMATIQUE (aucune donnée métier écrite)
--   1) les écritures utilisent bien la clé `account_id` ;
--   2) un forfait inconnu est refusé AVANT tout débit (chemin sûr) ;
--   3) les clients ne peuvent pas appeler la fonction, le serveur oui.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_src     TEXT;
  v_q       TEXT;
  v_check   TEXT;
  v_client  BOOLEAN;
  v_service BOOLEAN;
  v_caught  TEXT := '';
BEGIN
  SELECT pg_get_functiondef('public.ibx_ai_purchase_subscription(uuid,text,text,text)'::regprocedure)
    INTO v_src;

  /*
   * Contrôle PRÉCIS : on cherche la CLÉ JSON entre apostrophes (`'account_id'`),
   * seule forme lue par `ledger_post` via `v_entry->>'account_id'`. Chercher le
   * mot nu produirait un faux positif sur les commentaires du corps, que
   * PostgreSQL conserve dans la définition de la fonction.
   */
  v_q := chr(39); /* apostrophe */
  IF strpos(v_src, v_q || 'account_id' || v_q) = 0 THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : les ecritures n''utilisent pas la cle account_id.';
  END IF;
  IF strpos(v_src, v_q || 'accountId' || v_q) > 0 THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : la cle accountId (invalide) est encore presente.';
  END IF;

  /*
   * Contrôle du TYPE de transaction : on vérifie que la fonction utilise un
   * type RÉELLEMENT autorisé par la contrainte du registre, et non un type
   * inventé (cause de l'erreur « ledger transaction tx type check »).
   * La contrainte est retrouvée par sa COLONNE, jamais par un nom deviné.
   */
  SELECT pg_get_constraintdef(c.oid) INTO v_check
    FROM pg_constraint c
   WHERE c.conrelid = 'public.ledger_transactions'::regclass
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%tx_type%'
   LIMIT 1;

  IF strpos(v_src, v_q || 'purchase' || v_q) = 0 THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : la fonction n utilise pas le type purchase.';
  END IF;
  IF strpos(v_src, v_q || 'ibx_ai_subscription' || v_q) > 0 THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : un type de transaction invente subsiste.';
  END IF;
  IF v_check IS NULL THEN
    RAISE NOTICE 'CONTROLE 125 : contrainte tx_type non retrouvee, verification du type ignoree.';
  ELSIF strpos(v_check, v_q || 'purchase' || v_q) = 0 THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : purchase n est pas autorise par la contrainte.';
  END IF;

  BEGIN
    PERFORM public.ibx_ai_purchase_subscription(
      gen_random_uuid(), '__controle_125__', 'controle-migration-125', 'XOF');
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;

  IF v_caught NOT LIKE '%IBX_AI_PLAN_INTROUVABLE%' THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : comportement inattendu sur forfait inconnu (%).', v_caught;
  END IF;

  v_client := has_function_privilege('authenticated',
    'public.ibx_ai_purchase_subscription(uuid,text,text,text)', 'EXECUTE');
  v_service := has_function_privilege('service_role',
    'public.ibx_ai_purchase_subscription(uuid,text,text,text)', 'EXECUTE');

  IF v_client THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : un client peut acheter en direct.';
  END IF;
  IF NOT v_service THEN
    RAISE EXCEPTION 'CONTROLE 125 ECHEC : le serveur ne peut pas executer l''achat.';
  END IF;

  RAISE NOTICE 'CONTROLE 125 OK : achat de forfait repare (ecritures account_id), forfait inconnu refuse sans debit, acces serveur uniquement.';
END;
$$;
