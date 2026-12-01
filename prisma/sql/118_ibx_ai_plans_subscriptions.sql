-- =============================================================================
-- 118 – IBX AI : PLANS ET ABONNEMENTS (phase 1)
-- =============================================================================
-- OBJECTIF
--   Poser les TABLES des plans et abonnements IBX AI. Aucun crédit, aucun
--   paiement, aucun appel IA n'est introduit ici : uniquement des droits d'accès.
--
-- ⚠️ VALEURS PROVISOIRES
--   Les prix et quotas insérés plus bas sont des VALEURS PROVISOIRES de travail.
--   Ils ne constituent en rien des tarifs validés : l'administration les modifie
--   librement (table `ibx_ai_plans`). Aucune interface ne doit les coder en dur.
--
-- SÉCURITÉ
--   * RLS activée sur les 3 tables ;
--   * l'utilisateur ne peut que LIRE (son plan, SON abonnement, SON historique) ;
--   * AUCUNE policy d'écriture pour `authenticated` : les écritures passent
--     exclusivement par le serveur (service role) après vérification de session
--     ET de permission administrative (`ai.view` / `ai.manage` / `ai.settings`).
--
-- Ré-exécutable sans risque : `IF NOT EXISTS`, `ON CONFLICT`, `DROP POLICY IF
-- EXISTS`. Aucune donnée existante n'est supprimée.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) PLANS
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_plans (
  id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- Code technique stable (« decouverte », « essentiel »…) : jamais un libellé.
  code               TEXT          NOT NULL UNIQUE
    CHECK (code ~ '^[a-z0-9_-]{2,32}$'),
  name               TEXT          NOT NULL,
  description        TEXT,

  -- Prix en FCFA (entiers). 0 = gratuit. NULL = non proposé pour cette période.
  price_xof_month    INTEGER       CHECK (price_xof_month IS NULL OR price_xof_month >= 0),
  price_xof_year     INTEGER       CHECK (price_xof_year IS NULL OR price_xof_year >= 0),

  -- QUOTAS PRÉVUS pour la future phase crédits (aucun débit en phase 1).
  monthly_credits    INTEGER       NOT NULL DEFAULT 0 CHECK (monthly_credits >= 0),
  daily_request_limit INTEGER      NOT NULL DEFAULT 0 CHECK (daily_request_limit >= 0),
  -- Période de grâce (jours) après échéance : 0 = coupure immédiate.
  grace_days         INTEGER       NOT NULL DEFAULT 0 CHECK (grace_days >= 0 AND grace_days <= 90),

  -- Droits d'accès (aucun appel IA n'est encore branché sur ces clés).
  features           JSONB         NOT NULL DEFAULT '{}'::jsonb,

  display_order      INTEGER       NOT NULL DEFAULT 0,
  is_active          BOOLEAN       NOT NULL DEFAULT TRUE,
  -- Plan offert automatiquement à tout nouveau compte (un seul autorisé).
  is_default_free    BOOLEAN       NOT NULL DEFAULT FALSE,

  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Un SEUL plan « gratuit par défaut » peut exister.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_ibx_ai_plans_default_free
  ON public.ibx_ai_plans ((is_default_free))
  WHERE is_default_free;

CREATE INDEX IF NOT EXISTS idx_ibx_ai_plans_order
  ON public.ibx_ai_plans (is_active, display_order, price_xof_month);

DROP TRIGGER IF EXISTS trg_ibx_ai_plans_updated_at ON public.ibx_ai_plans;
CREATE TRIGGER trg_ibx_ai_plans_updated_at
  BEFORE UPDATE ON public.ibx_ai_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ibx_ai_plans IS
  'Plans IBX AI (prix et quotas configurables par l''administration). Les valeurs livrées sont PROVISOIRES.';
COMMENT ON COLUMN public.ibx_ai_plans.features IS
  'Droits d''accès du plan : {"chat":true,"product_publish":false,...}. Un droit absent vaut FALSE.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) ABONNEMENTS
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_subscriptions (
  id                 UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id            UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  plan_id            UUID          NOT NULL REFERENCES public.ibx_ai_plans (id) ON DELETE RESTRICT,

  status             TEXT          NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'past_due', 'cancelled', 'expired', 'paused')),

  started_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  -- Fin de la période en cours. NULL = sans échéance (plan gratuit).
  current_period_end TIMESTAMPTZ,
  -- Échéance INFORMATIVE : aucune facturation ni renouvellement automatique.
  next_renewal_at    TIMESTAMPTZ,
  grace_until        TIMESTAMPTZ,
  cancelled_at       TIMESTAMPTZ,
  ended_at           TIMESTAMPTZ,

  -- Origine de l'activation : jamais fournie par le client (décidée serveur).
  source             TEXT          NOT NULL DEFAULT 'auto_free'
    CHECK (source IN ('auto_free', 'admin', 'promotion', 'wallet', 'psp')),

  -- Administrateur ayant activé/modifié (NULL = système).
  activated_by       UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  notes              TEXT,

  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- UN SEUL abonnement « vivant » par personne : active, past_due ou paused.
-- (cancelled / expired sont conservés pour l'historique, sans conflit.)
CREATE UNIQUE INDEX IF NOT EXISTS uniq_ibx_ai_subscriptions_live
  ON public.ibx_ai_subscriptions (user_id)
  WHERE status IN ('active', 'past_due', 'paused');

CREATE INDEX IF NOT EXISTS idx_ibx_ai_subscriptions_user
  ON public.ibx_ai_subscriptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ibx_ai_subscriptions_status
  ON public.ibx_ai_subscriptions (status, current_period_end);

DROP TRIGGER IF EXISTS trg_ibx_ai_subscriptions_updated_at ON public.ibx_ai_subscriptions;
CREATE TRIGGER trg_ibx_ai_subscriptions_updated_at
  BEFORE UPDATE ON public.ibx_ai_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ibx_ai_subscriptions IS
  'Abonnement IBX AI d''un compte. Un seul abonnement vivant (active/past_due/paused) par personne ; les états cancelled/expired restent en historique.';
COMMENT ON COLUMN public.ibx_ai_subscriptions.next_renewal_at IS
  'Date d''échéance INFORMATIVE. Aucun renouvellement ni prélèvement automatique n''existe en phase 1.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) HISTORIQUE (jamais effacé lors d'une résiliation)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_subscription_events (
  id               BIGSERIAL     PRIMARY KEY,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  subscription_id  UUID          NOT NULL
    REFERENCES public.ibx_ai_subscriptions (id) ON DELETE CASCADE,
  user_id          UUID          NOT NULL,
  event            TEXT          NOT NULL
    CHECK (event IN ('created', 'plan_changed', 'status_changed', 'cancelled',
                     'expired', 'suspended', 'resumed', 'renewed')),
  from_plan_id     UUID,
  to_plan_id       UUID,
  from_status      TEXT,
  to_status        TEXT,
  -- Administrateur auteur (NULL = système / automatique).
  actor_id         UUID,
  reason           TEXT
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_sub_events_sub
  ON public.ibx_ai_subscription_events (subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ibx_ai_sub_events_user
  ON public.ibx_ai_subscription_events (user_id, created_at DESC);

COMMENT ON TABLE public.ibx_ai_subscription_events IS
  'Historique des changements de plan et de statut IBX AI. Jamais supprimé lors d''une résiliation.';


-- ─────────────────────────────────────────────────────────────────────────────
-- 4) PLANS INITIAUX — ⚠️ VALEURS PROVISOIRES, MODIFIABLES EN ADMINISTRATION
-- ─────────────────────────────────────────────────────────────────────────────
-- `ON CONFLICT (code) DO NOTHING` : relancer ce fichier ne réécrit JAMAIS un
-- prix ou un quota déjà ajusté par l'administration.
INSERT INTO public.ibx_ai_plans
  (code, name, description, price_xof_month, price_xof_year, monthly_credits,
   daily_request_limit, grace_days, features, display_order, is_active, is_default_free)
VALUES
  (
    'decouverte', 'Découverte',
    'Découverte d''IBX AI : questions simples, sans génération d''image ni publication.',
    0, 0, 30, 5, 0,
    '{"chat":true,"search":true,"product_draft":false,"product_publish":false,
      "chat_send":false,"invoices":false,"image_edit":false,"image_generate":false,
      "advanced_model":false}'::jsonb,
    10, TRUE, TRUE
  ),
  (
    'essentiel', 'Essentiel',
    'Assistant du quotidien : brouillons de fiches produit et réponses aux clients.',
    3000, 30000, 300, 40, 3,
    '{"chat":true,"search":true,"product_draft":true,"product_publish":true,
      "chat_send":true,"invoices":false,"image_edit":false,"image_generate":false,
      "advanced_model":false}'::jsonb,
    20, TRUE, FALSE
  ),
  (
    'pro', 'Pro',
    'Vendeur actif : factures, retouche d''images et volume de crédits plus élevé.',
    8000, 80000, 900, 100, 3,
    '{"chat":true,"search":true,"product_draft":true,"product_publish":true,
      "chat_send":true,"invoices":true,"image_edit":true,"image_generate":false,
      "advanced_model":false}'::jsonb,
    30, TRUE, FALSE
  ),
  (
    'business', 'Business',
    'Usage intensif : génération d''images, analyses avancées et quotas élevés.',
    20000, 200000, 2500, 250, 5,
    '{"chat":true,"search":true,"product_draft":true,"product_publish":true,
      "chat_send":true,"invoices":true,"image_edit":true,"image_generate":true,
      "advanced_model":true}'::jsonb,
    40, TRUE, FALSE
  )
ON CONFLICT (code) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) SÉCURITÉ : RLS + LECTURE SEULE POUR L'UTILISATEUR
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ibx_ai_plans               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_subscriptions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_subscription_events ENABLE ROW LEVEL SECURITY;

-- Les plans ACTIFS sont lisibles par tout compte connecté (page d'offres).
-- Les plans inactifs ne restent visibles que de l'administration.
DROP POLICY IF EXISTS "ibx_ai_plans_read" ON public.ibx_ai_plans;
CREATE POLICY "ibx_ai_plans_read"
  ON public.ibx_ai_plans FOR SELECT TO authenticated
  USING (is_active = TRUE OR public.is_admin());

-- Je ne vois QUE mon abonnement (l'administration voit tout).
DROP POLICY IF EXISTS "ibx_ai_subscriptions_own_read" ON public.ibx_ai_subscriptions;
CREATE POLICY "ibx_ai_subscriptions_own_read"
  ON public.ibx_ai_subscriptions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Je ne vois QUE mon historique.
DROP POLICY IF EXISTS "ibx_ai_subscription_events_own_read" ON public.ibx_ai_subscription_events;
CREATE POLICY "ibx_ai_subscription_events_own_read"
  ON public.ibx_ai_subscription_events FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- AUCUNE policy INSERT/UPDATE/DELETE : un compte ne peut donc PAS modifier son
-- abonnement, son plan ou son historique, même en appelant l'API Supabase
-- directement. Toutes les écritures passent par le serveur (service role) après
-- contrôle de session + permission administrative.

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) CONTRÔLE AUTOMATIQUE
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_plans      INTEGER;
  v_policies   INTEGER;
  v_live_index BOOLEAN;
  v_rls        INTEGER;
BEGIN
  SELECT count(*) INTO v_plans FROM public.ibx_ai_plans;

  SELECT count(*) INTO v_policies
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('ibx_ai_plans', 'ibx_ai_subscriptions', 'ibx_ai_subscription_events');

  SELECT count(*) INTO v_rls
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename IN ('ibx_ai_plans', 'ibx_ai_subscriptions', 'ibx_ai_subscription_events')
     AND rowsecurity = TRUE;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'uniq_ibx_ai_subscriptions_live'
  ) INTO v_live_index;

  IF v_plans < 4 THEN
    RAISE EXCEPTION 'CONTROLE 118 ECHEC : % plan(s) au lieu de 4.', v_plans;
  END IF;
  IF v_rls < 3 THEN
    RAISE EXCEPTION 'CONTROLE 118 ECHEC : RLS absente sur % table(s) au lieu de 3.', v_rls;
  END IF;
  IF v_policies < 3 THEN
    RAISE EXCEPTION 'CONTROLE 118 ECHEC : % politique(s) RLS au lieu de 3.', v_policies;
  END IF;
  IF NOT v_live_index THEN
    RAISE EXCEPTION 'CONTROLE 118 ECHEC : index d''unicité de l''abonnement vivant absent.';
  END IF;

  RAISE NOTICE 'CONTROLE 118 OK : 3 tables, % plans provisoires, RLS + % politiques, index d''unicité en place.', v_plans, v_policies;
END;
$$;

