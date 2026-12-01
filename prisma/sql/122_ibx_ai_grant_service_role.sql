-- =============================================================================
-- 122 – IBX AI : RÉTABLISSEMENT DES DROITS DU SERVEUR (CORRECTIF DE LA 120)
-- =============================================================================
-- PROBLÈME CONSTATÉ EN PRODUCTION (mesuré, pas supposé)
--   `RPC ibx_ai_credit_grant` avec la clé SERVICE ROLE renvoie :
--       42501 : permission denied for function ibx_ai_credit_grant
--
--   Conséquence visible : un nouveau compte obtient bien son plan Découverte
--   (30 crédits/mois) mais AUCUN crédit n'est versé — la dotation échoue en
--   silence côté serveur. L'application affiche alors, à juste titre,
--   « Crédits IBX AI insuffisants pour cette opération. »
--
--   La migration 120 avait révoqué l'accès aux rôles clients (anon /
--   authenticated) — ce qui est CORRECT et CONSERVÉ ici — mais le `GRANT` vers
--   `service_role` n'a pas été appliqué. Sans lui, le serveur pouvait encore
--   LIRE un solde, mais plus l'alimenter.
--
-- CE FICHIER
--   * conserve la fermeture aux clients (`REVOKE` explicite) ;
--   * rétablit `EXECUTE` UNIQUEMENT pour `service_role` ;
--   * contrôle final : ÉCHOUE si un rôle client peut exécuter, OU si
--     `service_role` ne peut pas ;
--   * verse la dotation du mois aux comptes qui n'ont encore AUCUN lot
--     (rattrapage idempotent : la clé `plan:<code>:<AAAA-MM>` empêche tout doublon).
--
-- Aucune donnée n'est supprimée. Ré-exécutable sans risque.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) LES CLIENTS RESTENT FERMÉS
-- ─────────────────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.ibx_ai_credit_balance(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_credit_expire(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) LE SERVEUR EST AUTORISÉ (c'est ce qui manquait)
-- ─────────────────────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_balance(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_grant(UUID, INTEGER, TEXT, TIMESTAMPTZ, TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_reserve(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_commit(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_release(UUID, INTEGER, TEXT, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_credit_expire(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ibx_ai_bump_daily(UUID, INTEGER, INTEGER) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) CONTRÔLE FINAL
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_fn RECORD;
  v_client_leaks INTEGER := 0;
  v_service_ok INTEGER := 0;
  v_expected INTEGER := 0;
BEGIN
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
    v_expected := v_expected + 1;

    IF has_function_privilege('anon', v_fn.oid, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') THEN
      v_client_leaks := v_client_leaks + 1;
      RAISE WARNING 'FONCTION ENCORE OUVERTE AU CLIENT : %', v_fn.proname;
    END IF;

    IF has_function_privilege('service_role', v_fn.oid, 'EXECUTE') THEN
      v_service_ok := v_service_ok + 1;
    ELSE
      RAISE WARNING 'SERVEUR TOUJOURS BLOQUÉ : %', v_fn.proname;
    END IF;
  END LOOP;

  IF v_client_leaks > 0 THEN
    RAISE EXCEPTION 'CONTROLE 122 ECHEC : % fonction(s) encore exécutable(s) par un rôle client.', v_client_leaks;
  END IF;

  IF v_expected = 0 OR v_service_ok < v_expected THEN
    RAISE EXCEPTION 'CONTROLE 122 ECHEC : service_role autorisé sur % fonction(s) sur %.', v_service_ok, v_expected;
  END IF;

  RAISE NOTICE 'CONTROLE 122 OK : % fonctions de crédits accessibles au SERVEUR uniquement (clients fermés).', v_service_ok;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) RATTRAPAGE : dotation du mois pour les comptes sans AUCUN lot
--    (jusqu'ici la dotation échouait en 42501). Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_sub RECORD;
  v_period TEXT := to_char((now() AT TIME ZONE 'utc'), 'YYYY-MM');
  v_granted INTEGER := 0;
BEGIN
  FOR v_sub IN
    SELECT s.user_id, p.code AS plan_code, p.monthly_credits
      FROM public.ibx_ai_subscriptions s
      JOIN public.ibx_ai_plans p ON p.id = s.plan_id
     WHERE s.status IN ('active', 'past_due')
       AND p.monthly_credits > 0
       AND NOT EXISTS (
         SELECT 1 FROM public.ibx_ai_credit_grants g
          WHERE g.user_id = s.user_id
            AND g.idempotency_key = 'plan:' || p.code || ':' || v_period
       )
  LOOP
    PERFORM public.ibx_ai_credit_grant(
      v_sub.user_id,
      v_sub.monthly_credits,
      'plan',
      (date_trunc('month', (now() AT TIME ZONE 'utc')) + interval '2 month')::timestamptz,
      'plan:' || v_sub.plan_code || ':' || v_period,
      NULL,
      'Dotation ' || v_period || ' (' || v_sub.plan_code || ')',
      v_sub.plan_code,
      v_period
    );
    v_granted := v_granted + 1;
  END LOOP;

  RAISE NOTICE 'RATTRAPAGE 122 : % dotation(s) versée(s) pour %.', v_granted, v_period;
END;
$$;

