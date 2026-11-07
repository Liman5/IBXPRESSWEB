-- =============================================================================
-- 100 – Chat : archivage des conversations (P4)
-- A executer apres 99_notifications_engine.sql
--
-- OBJECTIF : permettre d'ARCHIVER un fil plutot que de le supprimer, et
-- archiver automatiquement les fils ordinaires inactifs (jamais ceux lies a une
-- commande : ils restent consultables en cas de litige).
--
-- Idempotent : rejouable sans erreur.
-- =============================================================================

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

COMMENT ON COLUMN public.conversations.archived_at IS
  'Archivage (remplace la suppression). NULL = fil actif.';

CREATE INDEX IF NOT EXISTS conversations_archived_idx
  ON public.conversations (archived_at)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS conversations_last_message_idx
  ON public.conversations (last_message_at DESC);

-- ─────────── Archivage automatique des fils ordinaires inactifs ─────────────
-- Ne touche JAMAIS un fil lie a une commande (`order_id` non nul).
CREATE OR REPLACE FUNCTION public.chat_archive_inactive(
  p_days INTEGER DEFAULT 180,
  p_batch INTEGER DEFAULT 1000
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days  INTEGER := GREATEST(30, LEAST(COALESCE(p_days, 180), 1095));
  v_batch INTEGER := GREATEST(50, LEAST(COALESCE(p_batch, 1000), 5000));
  v_count INTEGER := 0;
BEGIN
  WITH cible AS (
    SELECT c.id
    FROM public.conversations c
    WHERE c.archived_at IS NULL
      AND c.order_id IS NULL
      AND c.last_message_at IS NOT NULL
      AND c.last_message_at < NOW() - (v_days || ' days')::INTERVAL
    ORDER BY c.last_message_at ASC
    LIMIT v_batch
  )
  UPDATE public.conversations c
  SET archived_at = NOW()
  FROM cible
  WHERE c.id = cible.id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

COMMENT ON FUNCTION public.chat_archive_inactive(INTEGER, INTEGER) IS
  'Archive par lots les conversations sans commande inactives depuis N jours. Aucune suppression.';

-- ─────────────────────────── Verification rapide ────────────────────────────
DO $$
DECLARE
  v_col INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'conversations'
    AND column_name = 'archived_at';

  RAISE NOTICE '[100] conversations.archived_at : % (1 = present).', v_col;
END $$;
