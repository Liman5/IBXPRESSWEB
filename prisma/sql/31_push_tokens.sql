-- =============================================================================
-- 31 – Jetons de notification push (application mobile)
-- A executer apres 30_contact_messages.sql
--
-- Un appareil mobile enregistre ici son jeton Expo (`ExponentPushToken[…]`).
-- Le canal `push` (voir app/lib/delivery/channels) envoie alors les
-- notifications via l'API publique Expo Push — aucune clé secrète n'est requise.
--
-- ⚠️ PRÉREQUIS : les notifications push distantes ne fonctionnent PAS dans Expo
-- Go. Il faut un « development build » (`eas build --profile development`) et un
-- `projectId` (`eas init`). Sans cela, l'application affichera un message clair
-- et le canal restera `skipped` : rien n'est simulé.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.push_tokens (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id      UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  token        TEXT        NOT NULL,
  platform     TEXT        NOT NULL DEFAULT 'android' CHECK (platform IN ('android','ios','web')),
  device_name  TEXT,
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user
  ON public.push_tokens (user_id) WHERE is_active;

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

-- Lecture et écriture réservées au propriétaire du jeton. L'API serveur utilise
-- la clé de service pour l'envoi.
DROP POLICY IF EXISTS "push_tokens_own" ON public.push_tokens;
CREATE POLICY "push_tokens_own"
  ON public.push_tokens FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Vérification :
--   select platform, is_active, count(*) from public.push_tokens group by 1,2;
