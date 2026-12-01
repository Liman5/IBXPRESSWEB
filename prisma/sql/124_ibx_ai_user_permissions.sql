-- =============================================================================
-- 124 – IBX AI : AUTORISATIONS ACCORDÉES PAR L'UTILISATEUR
-- =============================================================================
-- L'utilisateur décide ce qu'IBX AI peut faire sur SON compte. Ces autorisations
-- sont vérifiées CÔTÉ SERVEUR à chaque exécution d'outil (jamais dans l'UI).
--
-- DÉFAUTS SÉCURISÉS
--   * l'assistant peut LIRE ce que l'utilisateur voit déjà sur son compte ;
--   * aucune ÉCRITURE n'est autorisée par défaut (publication, envoi, facture).
--
-- SÉCURITÉ
--   lecture : son propre réglage uniquement (`user_id = auth.uid()`) ;
--   écriture : AUCUNE policy → seul le serveur (service role) écrit, après
--   vérification de la session.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ibx_ai_permissions (
  user_id           UUID        PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  assistant_enabled BOOLEAN     NOT NULL DEFAULT TRUE,
  grants            JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.ibx_ai_permissions IS
  'Autorisations accordées à IBX AI par l''utilisateur (vérifiées côté serveur avant chaque outil).';

ALTER TABLE public.ibx_ai_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ibx_ai_permissions_own_read" ON public.ibx_ai_permissions;
CREATE POLICY "ibx_ai_permissions_own_read" ON public.ibx_ai_permissions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- LECTURE avec valeurs par défaut (aucune ligne = défauts du produit)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ibx_ai_permissions_get(p_user UUID)
RETURNS TABLE (assistant_enabled BOOLEAN, grants JSONB, updated_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(p.assistant_enabled, TRUE),
    COALESCE(p.grants, '{}'::jsonb),
    p.updated_at
  FROM (SELECT p_user AS uid) base
  LEFT JOIN public.ibx_ai_permissions p ON p.user_id = base.uid;
$$;

REVOKE ALL ON FUNCTION public.ibx_ai_permissions_get(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ibx_ai_permissions_get(UUID) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- ÉCRITURE (serveur uniquement)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ibx_ai_permissions_set(
  p_user      UUID,
  p_enabled   BOOLEAN,
  p_grants    JSONB
)
RETURNS TABLE (assistant_enabled BOOLEAN, grants JSONB, updated_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.ibx_ai_permissions (user_id, assistant_enabled, grants, updated_at)
  VALUES (p_user, COALESCE(p_enabled, TRUE), COALESCE(p_grants, '{}'::jsonb), NOW())
  ON CONFLICT (user_id) DO UPDATE
    SET assistant_enabled = COALESCE(p_enabled, public.ibx_ai_permissions.assistant_enabled),
        grants            = COALESCE(p_grants, public.ibx_ai_permissions.grants),
        updated_at        = NOW();

  RETURN QUERY
    SELECT r.assistant_enabled, r.grants, r.updated_at
      FROM public.ibx_ai_permissions r WHERE r.user_id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.ibx_ai_permissions_set(UUID, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ibx_ai_permissions_set(UUID, BOOLEAN, JSONB) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- CONTRÔLE AUTOMATIQUE
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_rls      BOOLEAN;
  v_client_g BOOLEAN;
  v_client_s BOOLEAN;
  v_service  BOOLEAN;
BEGIN
  SELECT rowsecurity INTO v_rls FROM pg_tables
   WHERE schemaname = 'public' AND tablename = 'ibx_ai_permissions';

  v_client_g := has_function_privilege('authenticated', 'public.ibx_ai_permissions_get(uuid)', 'EXECUTE');
  v_client_s := has_function_privilege('authenticated', 'public.ibx_ai_permissions_set(uuid,boolean,jsonb)', 'EXECUTE');
  v_service  := has_function_privilege('service_role', 'public.ibx_ai_permissions_set(uuid,boolean,jsonb)', 'EXECUTE');

  IF v_rls IS NOT TRUE THEN
    RAISE EXCEPTION 'CONTROLE 124 ECHEC : RLS absente sur ibx_ai_permissions.';
  END IF;
  IF v_client_g OR v_client_s THEN
    RAISE EXCEPTION 'CONTROLE 124 ECHEC : un client peut lire/écrire les autorisations par appel direct.';
  END IF;
  IF NOT v_service THEN
    RAISE EXCEPTION 'CONTROLE 124 ECHEC : le serveur ne peut pas enregistrer les autorisations.';
  END IF;

  RAISE NOTICE 'CONTROLE 124 OK : autorisations IBX AI protégées, serveur seul autorisé.';
END;
$$;
