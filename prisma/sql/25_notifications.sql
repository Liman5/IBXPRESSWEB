-- =============================================================================
-- 25 – Livraison : notifications (§35, §34)
-- A executer apres 24_pickup_points.sql
--
-- PRINCIPES :
--  - les notifications sont DERIVEES du journal immuable `delivery_events` :
--    aucune logique métier n'est dupliquée, et la matérialisation est idempotente
--    (un même événement ne crée jamais deux fois la même notification) ;
--  - un canal sans clé serveur reste `skipped` : jamais de faux « envoyé » ;
--  - consentement par canal (§34) : une préférence désactivée → `skipped` ;
--  - conservation limitée : fonction de purge fournie.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id                 UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id            UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  delivery_id        UUID        REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  order_id           UUID        REFERENCES public.orders (id) ON DELETE SET NULL,
  -- Événement du journal à l'origine de la notification (traçabilité §27).
  event_id           UUID        REFERENCES public.delivery_events (id) ON DELETE CASCADE,
  audience           TEXT        NOT NULL CHECK (audience IN ('buyer','seller','driver','admin')),
  notification_type  TEXT        NOT NULL,
  channel            TEXT        NOT NULL CHECK (channel IN ('in_app','email','sms','push')),
  status             TEXT        NOT NULL DEFAULT 'pending'
                                 CHECK (status IN ('pending','sent','failed','skipped')),
  title              TEXT        NOT NULL,
  body               TEXT        NOT NULL,
  payload            JSONB       NOT NULL DEFAULT '{}'::jsonb,
  attempts           INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  failure_reason     TEXT,
  -- Renseigné uniquement lorsqu'un prestataire a RÉELLEMENT accepté l'envoi.
  provider_reference TEXT,
  sent_at            TIMESTAMPTZ,
  read_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotence stricte : un événement ne génère qu'une notification par
-- destinataire, par type et par canal. (Les lignes sans `event_id` restent
-- libres : PostgreSQL considère chaque NULL comme distinct.)
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS uq_notifications_event;
ALTER TABLE public.notifications
  ADD CONSTRAINT uq_notifications_event
  UNIQUE (user_id, channel, notification_type, event_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user
  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON public.notifications (user_id, read_at) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_status
  ON public.notifications (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_notifications_updated_at ON public.notifications;
CREATE TRIGGER trg_notifications_updated_at
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Chacun ne lit QUE ses notifications ; l'administration voit tout (§33, §34).
DROP POLICY IF EXISTS "notifications_own_read" ON public.notifications;
CREATE POLICY "notifications_own_read"
  ON public.notifications FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_admin_read" ON public.notifications;
CREATE POLICY "notifications_admin_read"
  ON public.notifications FOR SELECT TO authenticated
  USING (public.is_admin());

-- Marquage « lu » autorisé au propriétaire (aucune autre écriture client).
DROP POLICY IF EXISTS "notifications_own_mark_read" ON public.notifications;
CREATE POLICY "notifications_own_mark_read"
  ON public.notifications FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ─── Consentement par canal (§34) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id    UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  channel    TEXT        NOT NULL CHECK (channel IN ('in_app','email','sms','push')),
  enabled    BOOLEAN     NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, channel)
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_preferences_own" ON public.notification_preferences;
CREATE POLICY "notification_preferences_own"
  ON public.notification_preferences FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- =============================================================================
-- 25b – Conservation limitée (§34)
-- =============================================================================
-- A planifier : SELECT public.delivery_purge_notifications();
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_purge_notifications(p_days INTEGER DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days    INTEGER;
  v_deleted INTEGER;
BEGIN
  v_days := COALESCE(p_days, 180);

  IF v_days < 1 THEN
    RAISE EXCEPTION 'La duree de conservation doit etre au moins de 1 jour.';
  END IF;

  DELETE FROM public.notifications
   WHERE created_at < NOW() - (v_days || ' days')::interval;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
