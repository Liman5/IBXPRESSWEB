-- =============================================================================
-- 123 – IBX AI : ACHAT D'ABONNEMENT VIA LE WALLET IBX (atomique) + DURÉE
-- =============================================================================
-- OBJECTIF
--   Permettre à un compte d'ACHETER un forfait IBX AI avec son solde Wallet IBX
--   (compte « available »), sans jamais créer un second système de portefeuille :
--   le débit passe par `public.ledger_post` (registre double-entrée existant).
--
-- GARANTIES
--   * le PRIX n'est jamais fourni par le client : il est lu dans `ibx_ai_plans` ;
--   * le plan doit être ACTIF et payant (un plan gratuit n'est jamais acheté) ;
--   * le solde est vérifié DANS la transaction, verrou pris sur le portefeuille ;
--   * idempotence par `p_request_key` : deux clics / un rejeu = une seule
--     écriture comptable et un seul abonnement ;
--   * débit + activation + dotation de crédits sont dans LA MÊME transaction :
--     si l'activation échoue, le débit est annulé (aucun débit orphelin) ;
--   * aucun renouvellement automatique, aucun prélèvement implicite.
--
-- SÉCURITÉ
--   `SECURITY DEFINER` mais EXECUTE réservé à `service_role` : aucun client ne
--   peut appeler cette fonction en direct.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) DURÉE DE VALIDITÉ D'UN FORFAIT
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ibx_ai_plans
  ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 30
    CHECK (duration_days >= 0 AND duration_days <= 3660);

COMMENT ON COLUMN public.ibx_ai_plans.duration_days IS
  'Durée de validité en jours lors d''un achat. 0 = sans échéance (plan gratuit).';

-- Le plan gratuit n'a pas d'échéance.
UPDATE public.ibx_ai_plans SET duration_days = 0 WHERE price_xof_month = 0 OR price_xof_month IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) JOURNAL DES ACHATS (idempotence + historique lisible)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_subscription_purchases (
  id               UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id          UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  plan_id          UUID          NOT NULL REFERENCES public.ibx_ai_plans (id) ON DELETE RESTRICT,
  subscription_id  UUID          REFERENCES public.ibx_ai_subscriptions (id) ON DELETE SET NULL,
  amount_xof       INTEGER       NOT NULL CHECK (amount_xof > 0),
  currency         TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  -- Clé fournie par le client (une par intention d'achat) : anti double-clic.
  request_key      TEXT          NOT NULL UNIQUE,
  ledger_tx_id     UUID          REFERENCES public.ledger_transactions (id) ON DELETE SET NULL,
  status           TEXT          NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'failed', 'refunded')),
  duration_days    INTEGER       NOT NULL DEFAULT 30,
  credits_granted  INTEGER       NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_purchases_user
  ON public.ibx_ai_subscription_purchases (user_id, created_at DESC);

COMMENT ON TABLE public.ibx_ai_subscription_purchases IS
  'Historique des achats de forfaits IBX AI payés par le Wallet IBX (request_key = idempotence).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) ACHAT ATOMIQUE D'UN FORFAIT
-- ─────────────────────────────────────────────────────────────────────────────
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

  -- (1) IDEMPOTENCE : une intention d'achat = une seule écriture.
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

  -- (3) PORTEFEUILLE : verrou pris sur la ligne, solde calculé DANS la transaction.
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


  -- (4) COMPTES À MOUVOIR (créés au besoin, jamais dupliqués : UNIQUE en base).
  INSERT INTO public.wallet_accounts (wallet_id, kind, currency)
  VALUES (v_wallet, 'available', upper(p_currency))
  ON CONFLICT (wallet_id, kind, currency) DO NOTHING;
  SELECT a.id INTO v_acct_cust FROM public.wallet_accounts a
   WHERE a.wallet_id = v_wallet AND a.kind = 'available' AND a.currency = upper(p_currency);

  INSERT INTO public.wallet_accounts (wallet_id, kind, currency)
  VALUES (v_wallet, 'external', upper(p_currency))
  ON CONFLICT (wallet_id, kind, currency) DO NOTHING;
  SELECT a.id INTO v_acct_out FROM public.wallet_accounts a
   WHERE a.wallet_id = v_wallet AND a.kind = 'external' AND a.currency = upper(p_currency);

  -- (5) DÉBIT (registre double-entrée existant, idempotent).
  v_key := 'IBXAI-SUB-' || p_request_key;
  SELECT * INTO v_tx FROM public.ledger_post(
    v_key,
    'ibx_ai_subscription',
    v_plan.price_xof_month,
    upper(p_currency),
    'Abonnement IBX AI ' || v_plan.name,
    jsonb_build_array(
      jsonb_build_object('accountId', v_acct_cust, 'direction', 'debit',  'amount', v_plan.price_xof_month),
      jsonb_build_object('accountId', v_acct_out,  'direction', 'credit', 'amount', v_plan.price_xof_month)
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

REVOKE ALL ON FUNCTION public.ibx_ai_purchase_subscription(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ibx_ai_purchase_subscription(UUID, TEXT, TEXT, TEXT) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) SÉCURITÉ DU JOURNAL D'ACHATS
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ibx_ai_subscription_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ibx_ai_purchases_own_read" ON public.ibx_ai_subscription_purchases;
CREATE POLICY "ibx_ai_purchases_own_read" ON public.ibx_ai_subscription_purchases
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());


-- ─────────────────────────────────────────────────────────────────────────────
-- 5) CONTRÔLE AUTOMATIQUE (n'écrit AUCUNE donnée métier)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_duration BOOLEAN;
  v_table    BOOLEAN;
  v_rls      BOOLEAN;
  v_client   BOOLEAN;
  v_service  BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ibx_ai_plans'
       AND column_name = 'duration_days'
  ) INTO v_duration;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'ibx_ai_subscription_purchases'
  ) INTO v_table;

  SELECT rowsecurity INTO v_rls FROM pg_tables
   WHERE schemaname = 'public' AND tablename = 'ibx_ai_subscription_purchases';

  v_client := has_function_privilege('authenticated',
    'public.ibx_ai_purchase_subscription(uuid,text,text,text)', 'EXECUTE');
  v_service := has_function_privilege('service_role',
    'public.ibx_ai_purchase_subscription(uuid,text,text,text)', 'EXECUTE');

  IF NOT v_duration THEN
    RAISE EXCEPTION 'CONTROLE 123 ECHEC : colonne duration_days absente.';
  END IF;
  IF NOT v_table THEN
    RAISE EXCEPTION 'CONTROLE 123 ECHEC : table des achats absente.';
  END IF;
  IF v_rls IS NOT TRUE THEN
    RAISE EXCEPTION 'CONTROLE 123 ECHEC : RLS absente sur les achats.';
  END IF;
  IF v_client THEN
    RAISE EXCEPTION 'CONTROLE 123 ECHEC : un client peut acheter en appelant la fonction directement.';
  END IF;
  IF NOT v_service THEN
    RAISE EXCEPTION 'CONTROLE 123 ECHEC : le serveur ne peut pas exécuter l''achat.';
  END IF;

  RAISE NOTICE 'CONTROLE 123 OK : durée des forfaits, journal d''achats protégé, achat réservé au serveur.';
END;
$$;

