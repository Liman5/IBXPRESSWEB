-- =============================================================================
-- 120 – IBX AI : FERMETURE DES FONCTIONS AUX RÔLES CLIENTS (CORRECTIF)
-- =============================================================================
-- POURQUOI CETTE MIGRATION
--   Un test réel exécuté avec un vrai JWT utilisateur a montré qu'un compte
--   connecté pouvait :
--     1. appeler `ibx_ai_credit_grant` et S'ATTRIBUER des crédits ;
--     2. appeler `ibx_ai_credit_balance` avec l'identifiant d'un AUTRE compte
--        et lire son solde.
--
--   Cause exacte : Supabase applique des privilèges par défaut qui accordent
--   `EXECUTE` sur les nouvelles fonctions du schéma `public` aux rôles `anon` et
--   `authenticated`. Un `REVOKE ... FROM PUBLIC` (fait en 119) ne retire PAS un
--   privilège accordé nommément à ces rôles. Il faut donc les révoquer
--   EXPLICITEMENT.
--
-- CE QUE FAIT CE FICHIER
--   * révoque `EXECUTE` sur les 7 fonctions de crédits/quotas pour
--     `PUBLIC`, `anon` et `authenticated` ;
--   * n'accorde `EXECUTE` qu'à `service_role` (le serveur, seul détenteur de la
--     session vérifiée) ;
--   * vérifie qu'AUCUNE table `ibx_ai_*` n'accepte d'écriture depuis un client ;
--   * CONTROLE final qui ÉCHOUE si un rôle client conserve un privilège.
--
-- Aucune donnée n'est modifiée. Ré-exécutable sans risque.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) RÉVOCATION SUR LES 7 FONCTIONS
-- ─────────────────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.ibx_ai_credit_balance(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_balance(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_balance(UUID) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_credit_expire(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_expire(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_expire(UUID) FROM authenticated;

REVOKE ALL ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) FROM authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) SEUL LE SERVEUR (service_role) PEUT LES EXÉCUTER
-- ─────────────────────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_balance(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_expire(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) AUCUNE ÉCRITURE CLIENT SUR LES TABLES IBX AI
-- ─────────────────────────────────────────────────────────────────────────────
-- Les politiques RLS de 118/119 sont déjà en lecture seule (SELECT uniquement).
-- Ce bloc le VÉRIFIE et supprime, s'il en existait, une politique d'écriture
-- destinée aux rôles clients. Les écritures passent par le service role.
DO $$
DECLARE
  v_policy RECORD;
  v_removed INTEGER := 0;
BEGIN
  FOR v_policy IN
    SELECT schemaname, tablename, policyname, cmd, roles
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename LIKE 'ibx_ai_%'
       AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
       AND (roles && ARRAY['anon', 'authenticated']::name[])
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I',
      v_policy.policyname, v_policy.schemaname, v_policy.tablename);
    v_removed := v_removed + 1;
    RAISE NOTICE 'Politique d''écriture retirée : %.% (%)', v_policy.tablename, v_policy.policyname, v_policy.cmd;
  END LOOP;

  IF v_removed = 0 THEN
    RAISE NOTICE 'Aucune politique d''écriture client à retirer (déjà conforme).';
  END IF;
END;
$$;

-- La vue de consommation reste réservée au serveur.
REVOKE ALL ON public.v_ibx_ai_credit_usage FROM anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) CONTRÔLE FINAL — ÉCHOUE SI UN RÔLE CLIENT GARDE UN PRIVILÈGE
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_leaks INTEGER := 0;
  v_policies INTEGER := 0;
  v_service INTEGER;
  v_fn RECORD;
BEGIN
  /* 4.a — Aucun rôle client ne doit pouvoir exécuter une fonction de crédits. */
  FOR v_fn IN
    SELECT p.oid, p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('ibx_ai_credit_balance', 'ibx_ai_credit_grant',
                         'ibx_ai_credit_reserve', 'ibx_ai_credit_commit',
                         'ibx_ai_credit_release', 'ibx_ai_credit_expire',
                         'ibx_ai_bump_daily')
  LOOP
    IF has_function_privilege('anon', v_fn.oid, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') THEN
      v_leaks := v_leaks + 1;
      RAISE WARNING 'FONCTION ENCORE OUVERTE AU CLIENT : %', v_fn.proname;
    END IF;
  END LOOP;

  IF v_leaks > 0 THEN
    RAISE EXCEPTION 'CONTROLE 120 ECHEC : % fonction(s) encore exécutable(s) par un rôle client.', v_leaks;
  END IF;

  /* 4.b — Le serveur, lui, doit pouvoir exécuter les fonctions. */
  SELECT count(*) INTO v_service
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'ibx_ai_credit_reserve'
     AND has_function_privilege('service_role', p.oid, 'EXECUTE');

  IF v_service = 0 THEN
    RAISE EXCEPTION 'CONTROLE 120 ECHEC : service_role ne peut plus exécuter les fonctions de crédits.';
  END IF;

  /* 4.c — Aucune politique d'écriture client ne doit subsister. */
  SELECT count(*) INTO v_policies
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename LIKE 'ibx_ai_%'
     AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     AND (roles && ARRAY['anon', 'authenticated']::name[]);

  IF v_policies > 0 THEN
    RAISE EXCEPTION 'CONTROLE 120 ECHEC : % politique(s) d''écriture client encore présente(s).', v_policies;
  END IF;

  /* 4.d — RLS toujours active sur les tables IBX AI. */
  IF EXISTS (
    SELECT 1 FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename LIKE 'ibx_ai_%'
       AND rowsecurity = FALSE
  ) THEN
    RAISE EXCEPTION 'CONTROLE 120 ECHEC : une table ibx_ai_* n''a plus la RLS active.';
  END IF;

  RAISE NOTICE 'CONTROLE 120 OK : fonctions de crédits fermées aux clients, service_role autorisé, RLS active, aucune écriture client.';
END;
$$;

