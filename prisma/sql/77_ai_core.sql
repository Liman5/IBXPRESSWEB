-- =============================================================================
-- 77 – IBX AI CORE : réglages, prix, journal d'appels, cache de traduction
-- A executer apres 76_order_payment_write_off.sql
--
-- POURQUOI
--   IBXpress branche des fonctionnalites d'IA (traduction, recherche, fiches
--   produit, assistant vendeur, images). Ces fonctions coutent de l'argent et
--   touchent la confiance des acheteurs : elles doivent donc etre :
--     * PILOTABLES par l'administration (interrupteur global + par fonction),
--       sans redemarrer le serveur — meme arbitrage que `wallet_settings` (69) ;
--     * BORNEES (plafonds jour/mois, quota par personne) : un interrupteur
--       oublie ne doit jamais devenir une facture illimitee ;
--     * TRACEES : un appel = une ligne dans `ai_usage_events`, avec le cout
--       ESTIME (jamais presente comme un cout facture) ;
--     * HONNETES : un prix inconnu reste NULL (aucun cout invente), et un
--       appel refuse/non configure est consigne comme tel, pas comme un succes.
--
--   Aucune cle d'API n'est stockee ici : elles restent dans l'environnement du
--   serveur (.env.example). Ces tables portent l'ETAT et la TRACABILITE.
--
-- Re-executable sans risque : aucune valeur de reglage existante n'est ecrasee.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) REGLAGES DE L'IA (ligne unique id = 1)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ai_settings (
  -- Reglages UNIQUES de la plateforme : une seule ligne, identifiant fige a 1.
  id                        INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),

  -- Interrupteur GENERAL. Defaut FALSE : apres la migration, l'IA reste
  -- ETEINTE tant que l'administration ne l'allume pas explicitement.
  enabled                   BOOLEAN NOT NULL DEFAULT FALSE,

  -- Fonctions explicitement COUPEES (liste de noms de taches, ex. 'chat').
  -- Elles sont refusees AVANT tout appel au fournisseur.
  disabled_tasks            TEXT[] NOT NULL DEFAULT '{}',

  -- Fournisseurs AUTORISES. Une liste vide = « tous ceux qui sont configures »
  -- (une cle presente dans l'environnement). Une liste non vide est limitative.
  enabled_providers         TEXT[] NOT NULL DEFAULT '{}',

  -- Plafonds de depense ESTIMEE en dollars. NULL = aucune limite.
  -- Un montant renseigne doit etre strictement positif (0 n'a pas de sens :
  -- ce serait une limite impossible a tenir ou une limite de fait).
  daily_budget_usd          NUMERIC(12,4)
    CHECK (daily_budget_usd IS NULL OR daily_budget_usd > 0),
  monthly_budget_usd        NUMERIC(12,4)
    CHECK (monthly_budget_usd IS NULL OR monthly_budget_usd > 0),

  -- Quota d'appels par personne et par jour (0 = aucune limite).
  user_daily_request_limit  INTEGER NOT NULL DEFAULT 0
    CHECK (user_daily_request_limit >= 0),

  -- Routage par fonction : { "translation": { "provider": "deepseek",
  -- "model": "deepseek-chat" }, ... }. Vide = premier fournisseur disponible.
  routing                   JSONB NOT NULL DEFAULT '{}'::jsonb,

  updated_by                UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ligne unique creee une seule fois : relancer le fichier ne rallume pas l'IA.
INSERT INTO public.ai_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_ai_settings_updated_at ON public.ai_settings;
CREATE TRIGGER trg_ai_settings_updated_at
  BEFORE UPDATE ON public.ai_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ai_settings IS
  'Reglages de l''IBX AI Core pilotables par l''administration (interrupteur, plafonds, routage). Ligne unique id=1. Une cle d''API ne figure JAMAIS ici : elle vit dans l''environnement serveur.';
COMMENT ON COLUMN public.ai_settings.enabled IS
  'Interrupteur general de l''IA. FALSE par defaut : apres la migration, l''IA reste eteinte jusqu''a activation depuis le Centre de controle IA.';
COMMENT ON COLUMN public.ai_settings.disabled_tasks IS
  'Fonctions IA coupees (noms de taches, ex. chat, listing). Refusees AVANT tout appel au fournisseur.';
COMMENT ON COLUMN public.ai_settings.daily_budget_usd IS
  'Plafond de cout ESTIME par jour (USD). NULL = illimite. Un appel est refuse avant consommation si le plafond est atteint.';
COMMENT ON COLUMN public.ai_settings.user_daily_request_limit IS
  'Nombre maximal d''appels IA par personne et par jour. 0 = aucune limite.';
COMMENT ON COLUMN public.ai_settings.routing IS
  'Routage par fonction : tache -> { provider, model }. Permet de changer de fournisseur sans redeployer les agents.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) PRIX DES MODELES (cout ESTIME — jamais un cout facture)
-- ─────────────────────────────────────────────────────────────────────────────
-- Aucune ligne n'est pre-remplie : IBXpress n'invente pas un prix. Tant qu'un
-- modele n'a pas de prix, son cout reste NULL et le Centre de controle l'affiche
-- comme « coût inconnu » — c'est une information honnete, pas un zero trompeur.
CREATE TABLE IF NOT EXISTS public.ai_provider_prices (
  provider          TEXT NOT NULL,
  model             TEXT NOT NULL,
  -- Prix pour 1 000 jetons. NULL = inconnu (donc cout global inconnu).
  input_per_1k_usd  NUMERIC(12,6)
    CHECK (input_per_1k_usd IS NULL OR input_per_1k_usd >= 0),
  output_per_1k_usd NUMERIC(12,6)
    CHECK (output_per_1k_usd IS NULL OR output_per_1k_usd >= 0),
  -- Prix par IMAGE generee (facturation a l'unite, pas au jeton).
  per_image_usd     NUMERIC(12,6)
    CHECK (per_image_usd IS NULL OR per_image_usd >= 0),
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by        UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, model)
);

DROP TRIGGER IF EXISTS trg_ai_provider_prices_updated_at ON public.ai_provider_prices;
CREATE TRIGGER trg_ai_provider_prices_updated_at
  BEFORE UPDATE ON public.ai_provider_prices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ai_provider_prices IS
  'Prix des modeles utilises pour le cout ESTIME affiche dans le Centre de controle IA. Un prix NULL signifie « inconnu » : le cout reste NULL, jamais invente.';
COMMENT ON COLUMN public.ai_provider_prices.per_image_usd IS
  'Prix d''une image generee (facturation a l''unite). NULL = inconnu.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) JOURNAL DES APPELS (monitoring + garde-fous de budget)
-- ─────────────────────────────────────────────────────────────────────────────
-- Une ligne = une tentative. Aucun appel direct au fournisseur n'existe hors de
-- l'IBX AI Core : ce journal est donc la vue COMPLETE de la consommation.
CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id                 BIGSERIAL PRIMARY KEY,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Fonction appelee (translation, chat, listing…).
  task               TEXT NOT NULL,
  provider           TEXT,
  model              TEXT,
  status             TEXT NOT NULL
    CHECK (status IN ('ok', 'skipped', 'failed', 'refused')),
  -- Motif lisible, y compris pour un refus de budget ou une absence de cle.
  reason             TEXT,
  -- Personne a l'origine de la demande. VOLONTAIREMENT SANS CLE ETRANGERE :
  -- journaliser ne doit JAMAIS echouer (et ne doit jamais bloquer une requete
  -- utilisateur) parce qu'un compte a ete supprime entre-temps.
  user_id            UUID,
  -- Surface d'appel : web, mobile, admin, server.
  surface            TEXT,
  -- Jetons reellement rapportes par le fournisseur (NULL = non communiques).
  tokens_in          INTEGER CHECK (tokens_in IS NULL OR tokens_in >= 0),
  tokens_out         INTEGER CHECK (tokens_out IS NULL OR tokens_out >= 0),
  -- Images produites (facturation a l'unite).
  images             INTEGER CHECK (images IS NULL OR images >= 0),
  latency_ms         INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  -- Cout ESTIME (USD). NULL = prix inconnu ou consommation non communiquee.
  cost_estimate_usd  NUMERIC(14,6)
    CHECK (cost_estimate_usd IS NULL OR cost_estimate_usd >= 0),
  -- Servi depuis le cache : aucun appel paye.
  cache_hit          BOOLEAN NOT NULL DEFAULT FALSE,
  request_id         TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_created  ON public.ai_usage_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_task     ON public.ai_usage_events (task, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_provider ON public.ai_usage_events (provider, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user     ON public.ai_usage_events (user_id, created_at DESC);

COMMENT ON TABLE public.ai_usage_events IS
  'Journal de TOUS les appels IA (y compris refuses et non configures). Une ligne = une tentative. Le cout est ESTIME, jamais un cout facture.';
COMMENT ON COLUMN public.ai_usage_events.cost_estimate_usd IS
  'Cout ESTIME en USD d''apres ai_provider_prices. NULL quand le prix ou la consommation est inconnu : jamais un cout invente.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) CACHE DES TRADUCTIONS
-- ─────────────────────────────────────────────────────────────────────────────
-- Traduire deux fois le meme message est un cout inutile. La cle est un condensat
-- du texte ET du moteur utilise : changer de fournisseur ne ressert donc pas une
-- traduction produite par un autre.
CREATE TABLE IF NOT EXISTS public.ai_translations (
  cache_key         TEXT PRIMARY KEY,
  source_language   TEXT,
  target_language   TEXT NOT NULL,
  -- Texte d'origine : donnees potentiellement privees (messages du chat).
  source_text       TEXT NOT NULL,
  translated_text   TEXT NOT NULL,
  provider          TEXT,
  model             TEXT,
  hits              INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_translations_target
  ON public.ai_translations (target_language, last_used_at DESC);

COMMENT ON TABLE public.ai_translations IS
  'Cache des traductions : evite de payer deux fois la meme traduction. Contient potentiellement des messages prives : AUCUN acces client (service role uniquement).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) VUES DE MONITORING (Centre de controle IA)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.v_ai_usage_daily AS
SELECT
  date_trunc('day', created_at)                      AS day,
  provider,
  model,
  task,
  count(*)::BIGINT                                   AS requests,
  count(*) FILTER (WHERE status = 'ok')::BIGINT      AS ok_count,
  count(*) FILTER (WHERE status <> 'ok')::BIGINT     AS not_ok_count,
  count(*) FILTER (WHERE cache_hit)::BIGINT          AS cache_hits,
  coalesce(sum(tokens_in), 0)::BIGINT                AS tokens_in,
  coalesce(sum(tokens_out), 0)::BIGINT               AS tokens_out,
  coalesce(sum(images), 0)::BIGINT                   AS images,
  sum(cost_estimate_usd)                             AS cost_estimate_usd,
  count(*) FILTER (
    WHERE cost_estimate_usd IS NULL AND status = 'ok' AND cache_hit = FALSE
  )::BIGINT                                          AS unknown_cost_calls
FROM public.ai_usage_events
GROUP BY 1, 2, 3, 4;

COMMENT ON VIEW public.v_ai_usage_daily IS
  'Consommation IA agregee par jour, fournisseur, modele et fonction. cost_estimate_usd est une ESTIMATION ; unknown_cost_calls compte les succes dont le cout est inconnu (prix non renseigne).';

CREATE OR REPLACE VIEW public.v_ai_usage_users AS
SELECT
  date_trunc('day', created_at)             AS day,
  count(DISTINCT user_id)::BIGINT           AS users
FROM public.ai_usage_events
WHERE user_id IS NOT NULL
GROUP BY 1;

COMMENT ON VIEW public.v_ai_usage_users IS
  'Nombre de personnes distinctes ayant utilise l''IA, par jour (users = null exclus).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) SECURITE : RLS + aucun acces client
-- ─────────────────────────────────────────────────────────────────────────────
-- L'application lit et ecrit ces tables avec la cle SERVICE ROLE, dans les Route
-- Handlers, APRES verification de l'identite et des autorisations (permission
-- `ai.view` / `ai.settings`). Le navigateur et le telephone ne les touchent
-- JAMAIS directement : ils passent par /api/admin/ai.

ALTER TABLE public.ai_settings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_provider_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_events    ENABLE ROW LEVEL SECURITY;
-- Table de cache : RLS active SANS aucune politique = aucun acces client, meme
-- pour un administrateur (elle contient des messages prives du chat).
ALTER TABLE public.ai_translations    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_settings_admin" ON public.ai_settings;
CREATE POLICY "ai_settings_admin"
  ON public.ai_settings FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "ai_provider_prices_admin" ON public.ai_provider_prices;
CREATE POLICY "ai_provider_prices_admin"
  ON public.ai_provider_prices FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "ai_usage_events_admin_read" ON public.ai_usage_events;
CREATE POLICY "ai_usage_events_admin_read"
  ON public.ai_usage_events FOR SELECT TO authenticated
  USING (public.is_admin());

-- Les vues de monitoring n'ont pas de RLS : on retire tout droit aux roles
-- exposes (anon, authenticated). Le service role (serveur) garde l'acces.
REVOKE ALL ON public.v_ai_usage_daily FROM anon, authenticated;
REVOKE ALL ON public.v_ai_usage_users FROM anon, authenticated;

-- Controle (lecture seule) :
--   SELECT enabled, disabled_tasks, enabled_providers, daily_budget_usd,
--          monthly_budget_usd, user_daily_request_limit, routing, updated_at
--     FROM public.ai_settings WHERE id = 1;
--   SELECT * FROM public.v_ai_usage_daily ORDER BY day DESC LIMIT 50;

