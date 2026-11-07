-- =============================================================================
-- 99 – Moteur de notifications IBXpress (P1)
-- A executer apres 98_live_clusters.sql
--
-- OBJECTIF : etendre `notifications` (migration 25) SANS rien retirer, et
-- ajouter les 5 tables du moteur de regles. Tout est idempotent : le script
-- peut etre rejoue sans erreur.
--
-- PRINCIPES (voir docs/NOTIFICATIONS_ARCHITECTURE.md) :
--  - `notification_rules` : surcharges admin, JAMAIS pour un evenement critique ;
--  - les preferences par categorie vivent dans une table SEPAREE (la cle de
--    `notification_preferences` est (user_id, channel) : on ne la modifie pas) ;
--  - `notification_outbox` : envois differees (quotas, digests) ;
--  - `notification_admin_log` : tracabilite de toute modification de regle ;
--  - purge PAR LOTS : jamais de DELETE massif bloquant.
-- =============================================================================

-- ─────────────────── 1. Colonnes ajoutees a `notifications` ──────────────────
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category     TEXT,
  ADD COLUMN IF NOT EXISTS priority     TEXT,
  ADD COLUMN IF NOT EXISTS level        TEXT,
  ADD COLUMN IF NOT EXISTS event_key    TEXT,
  ADD COLUMN IF NOT EXISTS group_key    TEXT,
  ADD COLUMN IF NOT EXISTS deep_link    TEXT,
  ADD COLUMN IF NOT EXISTS image_url    TEXT,
  ADD COLUMN IF NOT EXISTS expire_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rule_locked  BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.notifications.category IS
  'Categorie metier (commerce, payment, security, promotions, ...)';
COMMENT ON COLUMN public.notifications.priority IS
  'critical | high | normal | low';
COMMENT ON COLUMN public.notifications.level IS
  'critical | transactional | marketing (critique = non modifiable)';
COMMENT ON COLUMN public.notifications.rule_locked IS
  'true = regle issue du catalogue, non modifiable par l''administration';
COMMENT ON COLUMN public.notifications.expire_at IS
  'Au-dela, la notification n''est plus affichee et devient purgeable';
COMMENT ON COLUMN public.notifications.deleted_at IS
  'Suppression LOGIQUE par l''utilisateur (purge physique apres 30 jours)';

-- ─────────────────────────── 2. Index de lecture ────────────────────────────
CREATE INDEX IF NOT EXISTS notifications_cloche_idx
  ON public.notifications (user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_category_idx
  ON public.notifications (user_id, category, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_expire_idx
  ON public.notifications (expire_at)
  WHERE expire_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON public.notifications (user_id)
  WHERE read_at IS NULL AND deleted_at IS NULL;

-- ───────────────────── 3. Surcharges de regles (admin) ───────────────────────
CREATE TABLE IF NOT EXISTS public.notification_rules (
  event_key      TEXT        PRIMARY KEY,
  channels       TEXT[]      NOT NULL DEFAULT ARRAY['in_app','push']::TEXT[],
  retention_days INTEGER     NOT NULL DEFAULT 30
                             CHECK (retention_days BETWEEN 1 AND 3650),
  is_enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
  updated_by     UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.notification_rules IS
  'Surcharges d''administration. Les evenements critiques sont ignores par le code, meme presents ici.';

-- Aucun acces client : lecture/ecriture uniquement par le serveur (service role).
ALTER TABLE public.notification_rules ENABLE ROW LEVEL SECURITY;

-- ──────────────── 4. Preferences par categorie (utilisateur) ────────────────
CREATE TABLE IF NOT EXISTS public.notification_category_preferences (
  user_id      UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  category     TEXT        NOT NULL,
  in_app_enabled BOOLEAN   NOT NULL DEFAULT TRUE,
  push_enabled   BOOLEAN   NOT NULL DEFAULT TRUE,
  email_enabled  BOOLEAN   NOT NULL DEFAULT FALSE,
  muted_until    TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, category)
);

COMMENT ON TABLE public.notification_category_preferences IS
  'Preferences par categorie. Un evenement critique ignore totalement cette table.';

ALTER TABLE public.notification_category_preferences ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'notification_category_preferences'
      AND policyname = 'ntf_cat_prefs_owner'
  ) THEN
    CREATE POLICY ntf_cat_prefs_owner ON public.notification_category_preferences
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- ─────────────── 5. Boite d'attente des envois differees (outbox) ───────────
CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  notification_id UUID        REFERENCES public.notifications (id) ON DELETE CASCADE,
  user_id         UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  channel         TEXT        NOT NULL CHECK (channel IN ('in_app','email','sms','push')),
  status          TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','sending','sent','failed','cancelled')),
  attempts        INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error      TEXT,
  payload         JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_outbox_due_idx
  ON public.notification_outbox (status, next_attempt_at)
  WHERE status IN ('pending','failed');

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

-- ─────────────────── 6. Journal des actions d'administration ────────────────
CREATE TABLE IF NOT EXISTS public.notification_admin_log (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_id   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  event_key  TEXT,
  action     TEXT        NOT NULL,
  before     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  after      JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notification_admin_log_idx
  ON public.notification_admin_log (created_at DESC);

ALTER TABLE public.notification_admin_log ENABLE ROW LEVEL SECURITY;

-- ─────────────── 7. Anti-doublon des digests (1 envoi / periode) ────────────
CREATE TABLE IF NOT EXISTS public.notification_digests (
  user_id    UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  digest_key TEXT        NOT NULL,
  sent_on    DATE        NOT NULL DEFAULT CURRENT_DATE,
  item_count INTEGER     NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, digest_key, sent_on)
);

ALTER TABLE public.notification_digests ENABLE ROW LEVEL SECURITY;


-- ───────────── 8. Purge PAR LOTS (jamais de DELETE massif bloquant) ─────────
CREATE OR REPLACE FUNCTION public.notifications_purge_expired(
  p_batch INTEGER DEFAULT 5000
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER := GREATEST(100, LEAST(COALESCE(p_batch, 5000), 20000));
  v_deleted INTEGER := 0;
BEGIN
  WITH cible AS (
    SELECT n.id
    FROM public.notifications n
    WHERE (
            n.deleted_at IS NOT NULL
            AND n.deleted_at < NOW() - INTERVAL '30 days'
          )
       OR (
            n.expire_at IS NOT NULL
            AND n.expire_at < NOW()
            -- Plancher protege : jamais de purge d'un critique de moins d'un an.
            AND (
              COALESCE(LOWER(n.priority), '') <> 'critical'
              OR n.created_at < NOW() - INTERVAL '365 days'
            )
          )
    ORDER BY n.expire_at NULLS LAST
    LIMIT v_limit
  )
  DELETE FROM public.notifications n
  USING cible c
  WHERE n.id = c.id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END $$;

COMMENT ON FUNCTION public.notifications_purge_expired(INTEGER) IS
  'Purge par lots des notifications supprimees (>30j) ou expirees. Plancher de 365 jours pour les critiques.';

-- ─────────────── 9. Regles par defaut (copie de reference) ──────────────────
-- Ces lignes sont FACULTATIVES : le code utilise le catalogue TypeScript par
-- defaut et n'ecrit ici que les surcharges. On les insere pour que
-- l'administration voie une base de depart. Aucun evenement critique n'est
-- insere : ils sont non modifiables.
INSERT INTO public.notification_rules (event_key, channels, retention_days, is_enabled)
VALUES
  ('order.shipped',        ARRAY['in_app','push']::TEXT[], 180, TRUE),
  ('order.delivered',      ARRAY['in_app','push']::TEXT[], 180, TRUE),
  ('chat.message_received',ARRAY['in_app','push']::TEXT[],  30, TRUE),
  ('product.new_from_followed_seller',
                           ARRAY['in_app','push']::TEXT[],   7, TRUE),
  ('product.price_dropped',ARRAY['in_app','push']::TEXT[],   7, TRUE),
  ('promo.started',        ARRAY['in_app','push']::TEXT[],   7, TRUE),
  ('recommendation.digest',ARRAY['in_app','push']::TEXT[],   7, TRUE),
  ('system.announcement',  ARRAY['in_app','push']::TEXT[],   7, TRUE)
ON CONFLICT (event_key) DO NOTHING;

-- ───────────────────────── 10. Verification rapide ─────────────────────────
-- Affiche un resume : colonnes ajoutees, tables creees, regles presentes.
DO $$
DECLARE
  v_cols INTEGER;
  v_tables INTEGER;
  v_rules INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'notifications'
    AND column_name IN ('category','priority','level','event_key','group_key',
                        'deep_link','image_url','expire_at','deleted_at','rule_locked');

  SELECT COUNT(*) INTO v_tables
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN ('notification_rules','notification_category_preferences',
                       'notification_outbox','notification_admin_log','notification_digests');

  SELECT COUNT(*) INTO v_rules FROM public.notification_rules;

  RAISE NOTICE '[99] notifications : % nouvelle(s) colonne(s), % table(s) moteur, % regle(s).',
    v_cols, v_tables, v_rules;
END $$;

