-- =============================================================================
-- 119 – IBX AI : MOTEUR (crédits, conversations, outils, actions)
-- =============================================================================
-- CONTENU
--   1) Crédits : allocations séparées (grants) + journal immuable + fonctions
--      SQL atomiques (grant / reserve / commit / release / expire).
--   2) Catalogue d'outils : coûts en crédits configurables côté serveur.
--   3) Conversations et messages (isolation par utilisateur).
--   4) Actions préparées + approbations (hash, expiration, statut).
--   5) Quota journalier.
--   6) RLS + contrôle automatique.
--
-- RÈGLES
--   * Les crédits IBX AI ne sont PAS de l'argent : aucune table du portefeuille
--     financier n'est touchée.
--   * Aucune écriture client : les tables sont en LECTURE seule pour
--     `authenticated` ; toutes les mutations passent par le serveur (service
--     role) ou par les fonctions SECURITY DEFINER ci-dessous.
--   * Ré-exécutable : IF NOT EXISTS / ON CONFLICT / DROP POLICY IF EXISTS.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) PORTEFEUILLE DE CRÉDITS (verrou de sérialisation par personne)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_credit_wallets (
  user_id    UUID          PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  -- Crédits actuellement RÉSERVÉS (opération en cours). Jamais négatif.
  reserved   INTEGER       NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  created_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ibx_ai_credit_wallets_updated_at ON public.ibx_ai_credit_wallets;
CREATE TRIGGER trg_ibx_ai_credit_wallets_updated_at
  BEFORE UPDATE ON public.ibx_ai_credit_wallets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) ALLOCATIONS DE CRÉDITS (chaque lot est suivi séparément)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_credit_grants (
  id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  origin          TEXT          NOT NULL
    CHECK (origin IN ('plan', 'bonus', 'admin', 'promo', 'purchase')),
  credits         INTEGER       NOT NULL CHECK (credits > 0),
  remaining       INTEGER       NOT NULL CHECK (remaining >= 0),
  granted_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  -- NULL = n'expire jamais.
  expires_at      TIMESTAMPTZ,
  -- Code du plan et période (« 2026-06 ») : traçabilité des attributions mensuelles.
  plan_code       TEXT,
  period_key      TEXT,
  -- Idempotence : rejouer la même attribution ne crée pas de second lot.
  idempotency_key TEXT          UNIQUE,
  created_by      UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  note            TEXT,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_grants_user_fefo
  ON public.ibx_ai_credit_grants (user_id, expires_at NULLS LAST, granted_at)
  WHERE remaining > 0;
CREATE INDEX IF NOT EXISTS idx_ibx_ai_grants_user
  ON public.ibx_ai_credit_grants (user_id, granted_at DESC);

COMMENT ON TABLE public.ibx_ai_credit_grants IS
  'Allocations de crédits IBX AI suivies séparément (origine, restant, expiration) et consommées par expiration la plus proche (FEFO).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) JOURNAL DES CRÉDITS (immuable, vérifiable)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_credit_entries (
  id               BIGSERIAL     PRIMARY KEY,
  user_id          UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  grant_id         UUID          REFERENCES public.ibx_ai_credit_grants (id) ON DELETE SET NULL,
  kind             TEXT          NOT NULL
    CHECK (kind IN ('grant', 'reserve', 'commit', 'release', 'expire', 'adjust')),
  -- Variation de crédits RÉELLE (négative pour commit/expire, positive pour
  -- grant/release d'un ajustement).
  credits_delta    INTEGER       NOT NULL DEFAULT 0,
  -- Variation de la réserve (positive à la réservation, négative à la clôture).
  reserved_delta   INTEGER       NOT NULL DEFAULT 0,
  -- Solde disponible observé après l'opération (audit lisible).
  available_after  INTEGER,
  tool             TEXT,
  conversation_id  UUID,
  idempotency_key  TEXT          UNIQUE,
  created_by       UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  note             TEXT,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_entries_user
  ON public.ibx_ai_credit_entries (user_id, created_at DESC);

COMMENT ON TABLE public.ibx_ai_credit_entries IS
  'Journal immuable des mouvements de crédits IBX AI. Une opération réservée puis validée laisse 2 lignes (reserve + commit) : le total est vérifiable.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) FONCTIONS ATOMIQUES DE CRÉDITS
-- ─────────────────────────────────────────────────────────────────────────────
-- Toutes ces fonctions sérialisent les opérations d'une MÊME personne via un
-- verrou sur `ibx_ai_credit_wallets` (SELECT … FOR UPDATE) : deux requêtes
-- simultanées ne peuvent jamais consommer le même solde.

-- Solde disponible / réservé / prochaine expiration.
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_balance(p_user UUID)
RETURNS TABLE (available INTEGER, reserved INTEGER, next_expiry TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reserved INTEGER;
BEGIN
  SELECT COALESCE(w.reserved, 0) INTO v_reserved
    FROM public.ibx_ai_credit_wallets w WHERE w.user_id = p_user;

  RETURN QUERY
  SELECT
    COALESCE((
      SELECT SUM(g.remaining)::INTEGER
        FROM public.ibx_ai_credit_grants g
       WHERE g.user_id = p_user
         AND g.remaining > 0
         AND (g.expires_at IS NULL OR g.expires_at > NOW())
    ), 0) - COALESCE(v_reserved, 0) AS available,
    COALESCE(v_reserved, 0) AS reserved,
    (
      SELECT MIN(g.expires_at)
        FROM public.ibx_ai_credit_grants g
       WHERE g.user_id = p_user
         AND g.remaining > 0
         AND g.expires_at IS NOT NULL
         AND g.expires_at > NOW()
    ) AS next_expiry;
END;
$$;

-- Attribue un lot de crédits (idempotent sur `p_idempotency_key`).
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_grant(
  p_user UUID,
  p_credits INTEGER,
  p_origin TEXT,
  p_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_plan_code TEXT DEFAULT NULL,
  p_period_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant_id UUID;
  v_available INTEGER;
BEGIN
  IF p_credits IS NULL OR p_credits <= 0 THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INVALIDES: le nombre de crédits doit être positif.';
  END IF;

  -- Lot déjà attribué (rejeu) : on renvoie l'identifiant existant.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT g.id INTO v_grant_id
      FROM public.ibx_ai_credit_grants g
     WHERE g.idempotency_key = p_idempotency_key;
    IF v_grant_id IS NOT NULL THEN
      RETURN v_grant_id;
    END IF;
  END IF;

  INSERT INTO public.ibx_ai_credit_wallets (user_id)
  VALUES (p_user)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.ibx_ai_credit_grants
    (user_id, origin, credits, remaining, expires_at, plan_code, period_key,
     idempotency_key, created_by, note)
  VALUES
    (p_user, p_origin, p_credits, p_credits, p_expires_at, p_plan_code, p_period_key,
     p_idempotency_key, p_created_by, p_note)
  RETURNING id INTO v_grant_id;

  SELECT b.available INTO v_available FROM public.ibx_ai_credit_balance(p_user) b;

  INSERT INTO public.ibx_ai_credit_entries
    (user_id, grant_id, kind, credits_delta, reserved_delta, available_after,
     idempotency_key, created_by, note)
  VALUES
    (p_user, v_grant_id, 'grant', p_credits, 0, v_available,
     p_idempotency_key, p_created_by, p_note);

  RETURN v_grant_id;
END;
$$;

-- Réserve des crédits avant une opération coûteuse.
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_reserve(
  p_user UUID,
  p_credits INTEGER,
  p_tool TEXT,
  p_conversation_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_available INTEGER;
  v_reserved INTEGER;
  v_available_after INTEGER;
BEGIN
  IF p_credits IS NULL OR p_credits < 0 THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INVALIDES: montant de réservation invalide.';
  END IF;

  -- Sérialise toutes les opérations de cette personne.
  INSERT INTO public.ibx_ai_credit_wallets (user_id)
  VALUES (p_user)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT w.reserved INTO v_reserved
    FROM public.ibx_ai_credit_wallets w
   WHERE w.user_id = p_user
   FOR UPDATE;

  SELECT b.available INTO v_available FROM public.ibx_ai_credit_balance(p_user) b;

  IF p_credits > 0 AND v_available < p_credits THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INSUFFISANTS: % crédit(s) requis, % disponible(s).',
      p_credits, GREATEST(v_available, 0);
  END IF;

  UPDATE public.ibx_ai_credit_wallets
     SET reserved = reserved + p_credits
   WHERE user_id = p_user;

  v_available_after := v_available - p_credits;

  INSERT INTO public.ibx_ai_credit_entries
    (user_id, kind, credits_delta, reserved_delta, available_after, tool,
     conversation_id, idempotency_key, note)
  VALUES
    (p_user, 'reserve', 0, p_credits, v_available_after, p_tool,
     p_conversation_id, p_idempotency_key, NULL);

  RETURN v_available_after;
END;
$$;


-- Valide une réservation : consomme réellement les lots (expiration la plus proche
-- d'abord). Appelée UNIQUEMENT quand l'opération a réussi.
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_commit(
  p_user UUID,
  p_credits INTEGER,
  p_tool TEXT,
  p_conversation_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reserved INTEGER;
  v_remaining_to_consume INTEGER;
  v_take INTEGER;
  v_grant RECORD;
  v_available INTEGER;
  v_last_commit_id BIGINT := NULL;
BEGIN
  IF p_credits IS NULL OR p_credits < 0 THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INVALIDES: montant à consommer invalide.';
  END IF;

  INSERT INTO public.ibx_ai_credit_wallets (user_id)
  VALUES (p_user)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT w.reserved INTO v_reserved
    FROM public.ibx_ai_credit_wallets w
   WHERE w.user_id = p_user
   FOR UPDATE;

  IF p_credits > 0 AND COALESCE(v_reserved, 0) < p_credits THEN
    RAISE EXCEPTION 'IBX_AI_RESERVATION_MANQUANTE: % crédit(s) à consommer, % réservé(s).',
      p_credits, COALESCE(v_reserved, 0);
  END IF;

  v_remaining_to_consume := p_credits;

  -- FEFO : le lot qui expire le plus tôt part en premier.
  FOR v_grant IN
    SELECT g.id, g.remaining
      FROM public.ibx_ai_credit_grants g
     WHERE g.user_id = p_user
       AND g.remaining > 0
       AND (g.expires_at IS NULL OR g.expires_at > NOW())
     ORDER BY g.expires_at NULLS LAST, g.granted_at
     FOR UPDATE
  LOOP
    EXIT WHEN v_remaining_to_consume <= 0;
    v_take := LEAST(v_grant.remaining, v_remaining_to_consume);

    UPDATE public.ibx_ai_credit_grants
       SET remaining = remaining - v_take
     WHERE id = v_grant.id;

    INSERT INTO public.ibx_ai_credit_entries
      (user_id, grant_id, kind, credits_delta, reserved_delta, tool,
       conversation_id, idempotency_key, note)
    VALUES
      (p_user, v_grant.id, 'commit', -v_take, 0, p_tool, p_conversation_id,
       p_idempotency_key, NULL)
    RETURNING id INTO v_last_commit_id;

    v_remaining_to_consume := v_remaining_to_consume - v_take;
  END LOOP;

  IF v_remaining_to_consume > 0 THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INSUFFISANTS: % crédit(s) non couverts par les lots disponibles.',
      v_remaining_to_consume;
  END IF;

  UPDATE public.ibx_ai_credit_wallets
     SET reserved = reserved - p_credits
   WHERE user_id = p_user;

  SELECT b.available INTO v_available FROM public.ibx_ai_credit_balance(p_user) b;

  /* On ne réécrit QUE l'entrée créée par CETTE exécution (audit exact). */
  IF v_last_commit_id IS NOT NULL THEN
    UPDATE public.ibx_ai_credit_entries
       SET available_after = v_available
     WHERE id = v_last_commit_id;
  END IF;

  RETURN v_available;
END;
$$;

-- Libère une réservation (échec, annulation, quota) : AUCUN crédit consommé.
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_release(
  p_user UUID,
  p_credits INTEGER,
  p_tool TEXT DEFAULT NULL,
  p_conversation_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reserved INTEGER;
  v_to_release INTEGER;
  v_available INTEGER;
BEGIN
  IF p_credits IS NULL OR p_credits < 0 THEN
    RAISE EXCEPTION 'IBX_AI_CREDITS_INVALIDES: montant à libérer invalide.';
  END IF;

  SELECT w.reserved INTO v_reserved
    FROM public.ibx_ai_credit_wallets w
   WHERE w.user_id = p_user
   FOR UPDATE;

  -- On ne libère jamais plus que ce qui est réellement réservé (rejeu inclus).
  v_to_release := LEAST(COALESCE(p_credits, 0), COALESCE(v_reserved, 0));
  IF v_to_release <= 0 THEN
    SELECT b.available INTO v_available FROM public.ibx_ai_credit_balance(p_user) b;
    RETURN COALESCE(v_available, 0);
  END IF;

  UPDATE public.ibx_ai_credit_wallets
     SET reserved = reserved - v_to_release
   WHERE user_id = p_user;

  SELECT b.available INTO v_available FROM public.ibx_ai_credit_balance(p_user) b;

  INSERT INTO public.ibx_ai_credit_entries
    (user_id, kind, credits_delta, reserved_delta, available_after, tool,
     conversation_id, idempotency_key, note)
  VALUES
    (p_user, 'release', 0, -v_to_release, v_available, p_tool,
     p_conversation_id, p_idempotency_key, p_note);

  RETURN v_available;
END;
$$;

-- Solde expiré : les lots périmés ne comptent plus (remaining → 0 + journal).
CREATE OR REPLACE FUNCTION public.ibx_ai_credit_expire(p_user UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR v_grant IN
    SELECT g.id, g.user_id, g.remaining
      FROM public.ibx_ai_credit_grants g
     WHERE g.remaining > 0
       AND g.expires_at IS NOT NULL
       AND g.expires_at <= NOW()
       AND (p_user IS NULL OR g.user_id = p_user)
     FOR UPDATE
  LOOP
    UPDATE public.ibx_ai_credit_grants
       SET remaining = 0
     WHERE id = v_grant.id;

    INSERT INTO public.ibx_ai_credit_entries
      (user_id, grant_id, kind, credits_delta, reserved_delta, note)
    VALUES
      (v_grant.user_id, v_grant.id, 'expire', -v_grant.remaining, 0, 'Expiration automatique');

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 5) CATALOGUE D'OUTILS (coûts configurables côté serveur)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_tool_catalog (
  name              TEXT          PRIMARY KEY
    -- Nom simple (« answer ») OU nom à points (« products.publish »,
    -- « chat.draftReply ») : lettres, chiffres et souligné, jamais d'espace.
    CHECK (name ~ '^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$'),
  label             TEXT          NOT NULL,
  kind              TEXT          NOT NULL CHECK (kind IN ('read', 'draft', 'write')),
  credits           INTEGER       NOT NULL DEFAULT 1 CHECK (credits >= 0),
  is_enabled        BOOLEAN       NOT NULL DEFAULT TRUE,
  requires_approval BOOLEAN       NOT NULL DEFAULT FALSE,
  -- Plan minimal (code) ; NULL = tous les plans.
  min_plan_code     TEXT,
  daily_limit       INTEGER       NOT NULL DEFAULT 0 CHECK (daily_limit >= 0),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ibx_ai_tool_catalog_updated_at ON public.ibx_ai_tool_catalog;
CREATE TRIGGER trg_ibx_ai_tool_catalog_updated_at
  BEFORE UPDATE ON public.ibx_ai_tool_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ibx_ai_tool_catalog IS
  'Coûts en crédits et activation des outils IBX AI. Modifiable par l''administration (permission ai.settings). Aucun coût n''est codé dans l''interface.';

INSERT INTO public.ibx_ai_tool_catalog (name, label, kind, credits, requires_approval, min_plan_code)
VALUES
  ('answer',            'Question simple',                    'read',  1, FALSE, NULL),
  ('search.products',   'Recherche de produits',              'read',  1, FALSE, NULL),
  ('products.compare',  'Comparaison de produits',            'read',  2, FALSE, NULL),
  ('orders.list',       'Consultation des commandes',         'read',  1, FALSE, NULL),
  ('orders.analyze',    'Analyse des commandes',              'read',  2, FALSE, NULL),
  ('inventory.list',    'Consultation du stock',              'read',  1, FALSE, 'essentiel'),
  ('sales.stats',       'Analyse des ventes',                 'read',  2, FALSE, 'essentiel'),
  ('chat.context',      'Lecture d''une conversation client',  'read',  1, FALSE, 'essentiel'),
  ('products.draft',    'Préparation d''une fiche produit',    'draft', 5, FALSE, 'essentiel'),
  ('chat.draftReply',   'Préparation d''une réponse client',   'draft', 1, FALSE, 'essentiel'),
  ('invoices.draft',    'Préparation d''une facture',          'draft', 2, FALSE, 'pro'),
  ('products.publish',  'Publication d''un produit',           'write', 1, TRUE,  'essentiel'),
  ('chat.send',         'Envoi d''une réponse client',         'write', 1, TRUE,  'essentiel'),
  ('invoices.create',   'Création d''une facture',             'write', 2, TRUE,  'pro')
ON CONFLICT (name) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) CONVERSATIONS ET MESSAGES
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_conversations (
  id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  title           TEXT          NOT NULL DEFAULT 'Nouvelle conversation',
  -- Résumé roulant : évite de renvoyer tout l'historique au modèle.
  summary         TEXT,
  summary_until   TIMESTAMPTZ,
  message_count   INTEGER       NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  archived        BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_conv_user
  ON public.ibx_ai_conversations (user_id, last_message_at DESC);

DROP TRIGGER IF EXISTS trg_ibx_ai_conversations_updated_at ON public.ibx_ai_conversations;
CREATE TRIGGER trg_ibx_ai_conversations_updated_at
  BEFORE UPDATE ON public.ibx_ai_conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.ibx_ai_messages (
  id               UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id  UUID          NOT NULL
    REFERENCES public.ibx_ai_conversations (id) ON DELETE CASCADE,
  user_id          UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  role             TEXT          NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content          TEXT          NOT NULL DEFAULT '',
  -- Cartes produit / action / image renvoyées avec le message (JSON borné).
  payload          JSONB,
  tool             TEXT,
  credits          INTEGER       NOT NULL DEFAULT 0,
  tokens_in        INTEGER,
  tokens_out       INTEGER,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_messages_conv
  ON public.ibx_ai_messages (conversation_id, created_at);


-- ─────────────────────────────────────────────────────────────────────────────
-- 7) ACTIONS PRÉPARÉES ET APPROBATIONS
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_actions (
  id               UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id          UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  conversation_id  UUID          REFERENCES public.ibx_ai_conversations (id) ON DELETE SET NULL,
  tool             TEXT          NOT NULL,
  target_type      TEXT,
  target_id        TEXT,
  -- Contenu EXACT de l'action : c'est lui qui est affiché puis exécuté.
  payload          JSONB         NOT NULL DEFAULT '{}'::jsonb,
  -- Empreinte du contenu : une approbation ne vaut que pour ce contenu.
  payload_hash     TEXT          NOT NULL,
  status           TEXT          NOT NULL DEFAULT 'prepared'
    CHECK (status IN ('prepared', 'approved', 'executed', 'rejected', 'expired', 'failed')),
  credit_estimate  INTEGER       NOT NULL DEFAULT 0,
  result           JSONB,
  error            TEXT,
  approved_at      TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ,
  executed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_actions_user
  ON public.ibx_ai_actions (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_ibx_ai_actions_updated_at ON public.ibx_ai_actions;
CREATE TRIGGER trg_ibx_ai_actions_updated_at
  BEFORE UPDATE ON public.ibx_ai_actions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ibx_ai_actions IS
  'Actions préparées par IBX AI. Une écriture n''est exécutée qu''après approbation liée au payload_hash et non expirée.';

CREATE TABLE IF NOT EXISTS public.ibx_ai_action_events (
  id          BIGSERIAL     PRIMARY KEY,
  action_id   UUID          NOT NULL REFERENCES public.ibx_ai_actions (id) ON DELETE CASCADE,
  user_id     UUID          NOT NULL,
  event       TEXT          NOT NULL
    CHECK (event IN ('prepared', 'approved', 'rejected', 'executed', 'failed', 'expired')),
  detail      JSONB,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_action_events_action
  ON public.ibx_ai_action_events (action_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- 8) QUOTA JOURNALIER (compteur + plafond du plan)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ibx_ai_daily_usage (
  user_id   UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  day       DATE          NOT NULL DEFAULT CURRENT_DATE,
  requests  INTEGER       NOT NULL DEFAULT 0 CHECK (requests >= 0),
  credits   INTEGER       NOT NULL DEFAULT 0 CHECK (credits >= 0),
  PRIMARY KEY (user_id, day)
);

-- Incrémente le quota du jour ; lève une exception si le plafond est atteint.
CREATE OR REPLACE FUNCTION public.ibx_ai_bump_daily(
  p_user UUID,
  p_limit INTEGER DEFAULT 0,
  p_credits INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requests INTEGER;
BEGIN
  INSERT INTO public.ibx_ai_daily_usage (user_id, day, requests, credits)
  VALUES (p_user, CURRENT_DATE, 0, 0)
  ON CONFLICT (user_id, day) DO NOTHING;

  SELECT d.requests INTO v_requests
    FROM public.ibx_ai_daily_usage d
   WHERE d.user_id = p_user AND d.day = CURRENT_DATE
   FOR UPDATE;

  IF p_limit IS NOT NULL AND p_limit > 0 AND v_requests >= p_limit THEN
    RAISE EXCEPTION 'IBX_AI_QUOTA_JOURNALIER: % requête(s) aujourd''hui, plafond %.',
      v_requests, p_limit;
  END IF;

  UPDATE public.ibx_ai_daily_usage
     SET requests = requests + 1,
         credits = credits + GREATEST(COALESCE(p_credits, 0), 0)
   WHERE user_id = p_user AND day = CURRENT_DATE;

  RETURN v_requests + 1;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 9) SÉCURITÉ : RLS + LECTURE SEULE POUR LE CLIENT
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ibx_ai_credit_wallets   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_credit_grants    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_credit_entries   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_tool_catalog     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_conversations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_messages         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_actions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_action_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ibx_ai_daily_usage      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ibx_ai_credit_wallets_own_read" ON public.ibx_ai_credit_wallets;
CREATE POLICY "ibx_ai_credit_wallets_own_read"
  ON public.ibx_ai_credit_wallets FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_credit_grants_own_read" ON public.ibx_ai_credit_grants;
CREATE POLICY "ibx_ai_credit_grants_own_read"
  ON public.ibx_ai_credit_grants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_credit_entries_own_read" ON public.ibx_ai_credit_entries;
CREATE POLICY "ibx_ai_credit_entries_own_read"
  ON public.ibx_ai_credit_entries FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Les COÛTS des outils sont lisibles (affichage du prix avant action), mais
-- seul le service role peut les modifier.
DROP POLICY IF EXISTS "ibx_ai_tool_catalog_read" ON public.ibx_ai_tool_catalog;
CREATE POLICY "ibx_ai_tool_catalog_read"
  ON public.ibx_ai_tool_catalog FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "ibx_ai_conversations_own_read" ON public.ibx_ai_conversations;
CREATE POLICY "ibx_ai_conversations_own_read"
  ON public.ibx_ai_conversations FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_messages_own_read" ON public.ibx_ai_messages;
CREATE POLICY "ibx_ai_messages_own_read"
  ON public.ibx_ai_messages FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_actions_own_read" ON public.ibx_ai_actions;
CREATE POLICY "ibx_ai_actions_own_read"
  ON public.ibx_ai_actions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_action_events_own_read" ON public.ibx_ai_action_events;
CREATE POLICY "ibx_ai_action_events_own_read"
  ON public.ibx_ai_action_events FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ibx_ai_daily_usage_own_read" ON public.ibx_ai_daily_usage;
CREATE POLICY "ibx_ai_daily_usage_own_read"
  ON public.ibx_ai_daily_usage FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- AUCUNE policy d'écriture : un compte ne peut ni s'attribuer des crédits, ni
-- modifier son quota, ni réécrire une conversation ou une action, même en
-- appelant l'API Supabase directement. Les mutations passent par les fonctions
-- SECURITY DEFINER ci-dessus ou par le service role du serveur.


-- Les fonctions de crédits ne sont PAS exécutables par le client. Même la
-- lecture du solde passe par l'API serveur (qui utilise l'identifiant de
-- session) : `ibx_ai_credit_balance` n'est donc PAS exposée à `authenticated`,
-- sinon n'importe quel compte pourrait lire le solde d'un AUTRE identifiant.
REVOKE ALL ON FUNCTION public.ibx_ai_credit_balance(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_expire(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_balance(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_expire(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10) VUE D'ADMINISTRATION (consommation par personne)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.v_ibx_ai_credit_usage AS
SELECT
  g.user_id,
  count(*) FILTER (WHERE g.remaining > 0)::BIGINT   AS active_grants,
  COALESCE(sum(g.credits), 0)::BIGINT                AS granted_total,
  COALESCE(sum(g.credits - g.remaining), 0)::BIGINT  AS consumed_total,
  COALESCE(sum(g.remaining), 0)::BIGINT              AS available_total
FROM public.ibx_ai_credit_grants g
GROUP BY 1;

COMMENT ON VIEW public.v_ibx_ai_credit_usage IS
  'Synthèse par personne : crédits attribués, consommés et disponibles. Lecture administration uniquement.';

REVOKE ALL ON public.v_ibx_ai_credit_usage FROM anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 11) CONTRÔLE AUTOMATIQUE
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_tables INTEGER;
  v_rls INTEGER;
  v_tools INTEGER;
  v_funcs INTEGER;
BEGIN
  SELECT count(*) INTO v_tables
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename IN ('ibx_ai_credit_wallets', 'ibx_ai_credit_grants',
                       'ibx_ai_credit_entries', 'ibx_ai_tool_catalog',
                       'ibx_ai_conversations', 'ibx_ai_messages',
                       'ibx_ai_actions', 'ibx_ai_action_events',
                       'ibx_ai_daily_usage');

  SELECT count(*) INTO v_rls
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename LIKE 'ibx_ai_%'
     AND rowsecurity = TRUE;

  SELECT count(*) INTO v_tools FROM public.ibx_ai_tool_catalog;

  SELECT count(*) INTO v_funcs
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('ibx_ai_credit_balance', 'ibx_ai_credit_grant',
                       'ibx_ai_credit_reserve', 'ibx_ai_credit_commit',
                       'ibx_ai_credit_release', 'ibx_ai_credit_expire',
                       'ibx_ai_bump_daily');

  IF v_tables < 9 THEN
    RAISE EXCEPTION 'CONTROLE 119 ECHEC : % table(s) sur 9.', v_tables;
  END IF;
  IF v_rls < 9 THEN
    RAISE EXCEPTION 'CONTROLE 119 ECHEC : RLS sur % table(s) sur 9.', v_rls;
  END IF;
  IF v_tools < 14 THEN
    RAISE EXCEPTION 'CONTROLE 119 ECHEC : % outil(s) au lieu de 14.', v_tools;
  END IF;
  IF v_funcs < 7 THEN
    RAISE EXCEPTION 'CONTROLE 119 ECHEC : % fonction(s) sur 7.', v_funcs;
  END IF;

  RAISE NOTICE 'CONTROLE 119 OK : 9 tables, RLS active, % outils, % fonctions.', v_tools, v_funcs;
END;
$$;

