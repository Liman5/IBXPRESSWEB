-- =============================================================================
-- 30 – Messages de contact
-- A executer apres 29_seller_application_guard.sql
--
-- CONSTAT : `app/contact/page.jsx` affiche « Message envoyé ! » après un simple
-- `setSent(true)` : AUCUN message n'était enregistré ni envoyé. Cette migration
-- crée de quoi recevoir réellement les messages, avec un statut de traitement
-- pour l'administration.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  full_name   TEXT        NOT NULL,
  email       TEXT        NOT NULL,
  subject     TEXT        NOT NULL,
  message     TEXT        NOT NULL,
  source      TEXT        NOT NULL DEFAULT 'web' CHECK (source IN ('web','mobile')),
  status      TEXT        NOT NULL DEFAULT 'new'
                          CHECK (status IN ('new','in_progress','answered','closed','spam')),
  admin_reply TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_messages_status
  ON public.contact_messages (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_contact_messages_updated_at ON public.contact_messages;
CREATE TRIGGER trg_contact_messages_updated_at
  BEFORE UPDATE ON public.contact_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Aucune lecture ni écriture directe depuis un client : les messages contiennent
-- des données personnelles. Ils passent par `/api/contact` (validation serveur)
-- et ne sont visibles que de l'administration.
DROP POLICY IF EXISTS "contact_messages_admin_read" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_read"
  ON public.contact_messages FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "contact_messages_admin_update" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_update"
  ON public.contact_messages FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Vérification :
--   select status, count(*) from public.contact_messages group by status;
