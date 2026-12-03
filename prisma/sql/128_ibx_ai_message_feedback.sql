-- =============================================================================
-- 128 – IBX AI : RETOUR SUR UNE RÉPONSE (aimer / ne pas aimer)
--
-- Permet au vendeur de noter une réponse de l'assistant. Sert à repérer les
-- mauvaises réponses (qualité), sans exposer le contenu des conversations.
--
--   * un seul vote par (message, utilisateur) → rejouer met à jour le vote ;
--   * lecture réservée au propriétaire et aux administrateurs ;
--   * AUCUNE écriture directe par le client : seul le serveur écrit ;
--   * suppression en cascade avec le message.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.ibx_ai_message_feedback (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  message_id  UUID        NOT NULL REFERENCES public.ibx_ai_messages (id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  conversation_id UUID    REFERENCES public.ibx_ai_conversations (id) ON DELETE CASCADE,
  rating      TEXT        NOT NULL CHECK (rating IN ('up', 'down')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ibx_ai_feedback_user
  ON public.ibx_ai_message_feedback (user_id, created_at DESC);

ALTER TABLE public.ibx_ai_message_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ibx_ai_feedback_own_read ON public.ibx_ai_message_feedback;
CREATE POLICY ibx_ai_feedback_own_read
  ON public.ibx_ai_message_feedback FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

-- Aucune politique d'écriture : le client ne peut pas voter directement en base.

DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT count(*) INTO v_count
    FROM pg_tables
   WHERE schemaname = 'public' AND tablename = 'ibx_ai_message_feedback';

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 128 ECHEC : table ibx_ai_message_feedback absente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'ibx_ai_message_feedback'
       AND policyname = 'ibx_ai_feedback_own_read'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 128 ECHEC : politique RLS de lecture absente.';
  END IF;

  RAISE NOTICE 'CONTROLE 128 OK : retours de messages (1 vote par personne et par message, ecriture serveur uniquement).';
END $$;

COMMIT;
