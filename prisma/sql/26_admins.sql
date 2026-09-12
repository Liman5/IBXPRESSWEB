-- =============================================================================
-- 26 – Plateforme : administrateurs IBXpress (§30, §33)
-- A executer apres 25_notifications.sql
--
-- Jusqu'ici, « administrateur » se déduisait de `profiles.role = 'admin'` (et
-- d'un e-mail de référence). On dispose désormais d'une TABLE DÉDIÉE, source de
-- vérité, qui permet de NOMMER et de RÉVOQUER des administrateurs, avec un
-- niveau de responsabilité et un journal d'audit.
--
-- Aucun administrateur n'est inventé : les comptes déjà administrateurs sont
-- repris tels quels (migration de données, pas de création arbitraire).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.admins (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id      UUID        NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE CASCADE,
  email        TEXT        NOT NULL,
  full_name    TEXT,
  -- Niveau de responsabilité. 'owner' = accès total, y compris la nomination.
  level        TEXT        NOT NULL DEFAULT 'admin'
                           CHECK (level IN ('owner','admin','operations','support','finance')),
  -- Permissions supplémentaires explicites (vide = permissions du niveau).
  permissions  TEXT[]      NOT NULL DEFAULT '{}',
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  granted_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  granted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  revoked_at   TIMESTAMPTZ,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admins_active ON public.admins (is_active, level);

DROP TRIGGER IF EXISTS trg_admins_updated_at ON public.admins;
CREATE TRIGGER trg_admins_updated_at
  BEFORE UPDATE ON public.admins
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- L'administration peut lire la liste ; aucune écriture client (API serveur).
DROP POLICY IF EXISTS "admins_admin_read" ON public.admins;
CREATE POLICY "admins_admin_read"
  ON public.admins FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 26b – Cohérence avec profiles.role (§30)
-- =============================================================================
-- `admins` est la source de vérité : un administrateur actif porte le rôle
-- 'admin', et la sortie de la table ramène le rôle à 'buyer' (un compte ne
-- peut pas conserver un rôle admin sans ligne active).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admins_sync_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.is_active = FALSE THEN
    UPDATE public.profiles
       SET role = 'buyer'
     WHERE id = COALESCE(OLD.user_id, NEW.user_id)
       AND role = 'admin';
  ELSE
    UPDATE public.profiles
       SET role = 'admin'
     WHERE id = NEW.user_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_admins_sync_role ON public.admins;
CREATE TRIGGER trg_admins_sync_role
  AFTER INSERT OR UPDATE OR DELETE ON public.admins
  FOR EACH ROW EXECUTE FUNCTION public.admins_sync_profile_role();

-- =============================================================================
-- 26c – Journal d'audit des décisions d'administration (§27, §33)
-- =============================================================================
-- Append-only : nommer, modifier ou révoquer un administrateur est tracé.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id             UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_id       UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  actor_email    TEXT,
  action         TEXT        NOT NULL CHECK (action IN (
                               'admin_granted','admin_updated','admin_revoked',
                               'provider_updated','pickup_point_updated','other')),
  target_user_id UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  target_email   TEXT,
  metadata       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON public.admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor   ON public.admin_audit_log (actor_id);

CREATE OR REPLACE FUNCTION public.admin_audit_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Le journal d''audit est immuable : ajoutez une nouvelle entree.';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_immutable ON public.admin_audit_log;
CREATE TRIGGER trg_admin_audit_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.admin_audit_immutable();

ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_read" ON public.admin_audit_log;
CREATE POLICY "admin_audit_read"
  ON public.admin_audit_log FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 26d – Helpers RLS mis à jour (§33)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    -- 1. Source de vérité : la table des administrateurs.
    EXISTS (
      SELECT 1 FROM public.admins a
      WHERE a.user_id = auth.uid() AND a.is_active = TRUE
    )
    -- 2. Rétrocompatibilité : rôle admin déjà en place.
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
    -- 3. Rétrocompatibilité : e-mail de référence historique.
    OR COALESCE(auth.jwt() ->> 'email', '') = 'admin@ibxpress.com';
$$;

-- ─── L'appelant peut-il nommer / révoquer des administrateurs ? ─────────────
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admins a
    WHERE a.user_id = auth.uid()
      AND a.is_active = TRUE
      AND a.level IN ('owner','admin')
  );
$$;

-- =============================================================================
-- 26e – Reprise des comptes déjà administrateurs (aucune invention)
-- =============================================================================
-- Les comptes portant déjà le rôle 'admin' (ou l'e-mail de référence s'il
-- existe réellement dans profiles) sont enregistrés comme administrateurs
-- « owner », afin que personne ne perde l'accès lors de la bascule.
-- =============================================================================

INSERT INTO public.admins (user_id, email, full_name, level, is_active, notes)
SELECT p.id,
       p.email,
       p.full_name,
       'owner',
       TRUE,
       'Reprise automatique du rôle admin existant (migration 26).'
  FROM public.profiles p
 WHERE p.role = 'admin'
    OR p.email = 'admin@ibxpress.com'
ON CONFLICT (user_id) DO NOTHING;

-- =============================================================================
-- 26f – Conservation du journal d'audit (à planifier)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_purge_audit(p_days INTEGER DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days    INTEGER;
  v_deleted INTEGER;
BEGIN
  v_days := COALESCE(p_days, 730);

  IF v_days < 30 THEN
    RAISE EXCEPTION 'La conservation du journal d''audit ne peut pas etre inferieure a 30 jours.';
  END IF;

  DELETE FROM public.admin_audit_log
   WHERE created_at < NOW() - (v_days || ' days')::interval;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
