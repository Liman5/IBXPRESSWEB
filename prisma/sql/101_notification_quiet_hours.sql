-- =============================================================================
-- 101 – Notifications : « Ne pas déranger » (plage horaire silencieuse, P8)
-- A executer apres 99_notifications_engine.sql
--
-- OBJECTIF : permettre a chaque utilisateur de definir une plage de silence
-- (par defaut 21 h -> 8 h, decision §16-7 du cahier des charges).
--
-- REGLES APPLIQUEES PAR LE CODE (jamais par la base) :
--   - le CRITIQUE (paiement, securite) n'est JAMAIS mis en silence ;
--   - seule la PUSH est reportee : la CLOCHE conserve tout ;
--   - la plage est calculee en heure LOCALE (offset_minutes) et peut traverser
--     minuit (start_hour > end_hour).
--
-- Idempotent : rejouable sans erreur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.notification_quiet_hours (
  user_id        UUID        PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  enabled        BOOLEAN     NOT NULL DEFAULT TRUE,
  start_hour     SMALLINT    NOT NULL DEFAULT 21 CHECK (start_hour BETWEEN 0 AND 23),
  end_hour       SMALLINT    NOT NULL DEFAULT 8  CHECK (end_hour   BETWEEN 0 AND 23),
  offset_minutes INTEGER     NOT NULL DEFAULT 0  CHECK (offset_minutes BETWEEN -720 AND 840),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_quiet_hours_span CHECK (start_hour <> end_hour)
);

COMMENT ON TABLE public.notification_quiet_hours IS
  'Plage de silence par utilisateur. Le critique ne respecte jamais cette plage ; la cloche reste active.';

COMMENT ON COLUMN public.notification_quiet_hours.offset_minutes IS
  'Decalage horaire local en minutes (UTC+1 = 60). Sert a calculer l heure locale de l utilisateur.';

-- Proprietaire uniquement : chacun lit et ecrit SA ligne (le serveur passe en service role).
ALTER TABLE public.notification_quiet_hours ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'notification_quiet_hours'
      AND policyname = 'ntf_quiet_hours_owner'
  ) THEN
    CREATE POLICY ntf_quiet_hours_owner ON public.notification_quiet_hours
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- ───────────────────────────── Verification rapide ───────────────────────────
DO $$
DECLARE
  v_cols INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'notification_quiet_hours'
    AND column_name IN ('enabled', 'start_hour', 'end_hour', 'offset_minutes');

  RAISE NOTICE '[101] notification_quiet_hours : % colonnes (4 = present).', v_cols;
END $$;
