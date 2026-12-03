-- =============================================================================
-- 127 – IBX AI : NOUVEL OUTIL « actions.recent » (historique des actions)
--
-- Permet à l'assistant de répondre à « qu'est-ce que tu viens de modifier ? »
-- à partir de la table `ibx_ai_actions` (actions préparées / exécutées /
-- refusées), et non d'une supposition.
--
-- Outil de LECTURE, gratuit : il ne doit jamais consommer de crédits.
-- Idempotent : relancer ce fichier ne crée aucun doublon.
-- =============================================================================

BEGIN;

INSERT INTO public.ibx_ai_tool_catalog
  (name, label, kind, credits, is_enabled, requires_approval, min_plan_code, daily_limit)
VALUES
  ('actions.recent', 'Historique de mes actions', 'read', 0, TRUE, FALSE, NULL, 0)
ON CONFLICT (name) DO UPDATE
  SET label = EXCLUDED.label,
      kind = EXCLUDED.kind,
      credits = 0,
      is_enabled = TRUE,
      updated_at = NOW();

DO $$
DECLARE
  v_credits INTEGER;
  v_enabled BOOLEAN;
BEGIN
  SELECT credits, is_enabled INTO v_credits, v_enabled
    FROM public.ibx_ai_tool_catalog WHERE name = 'actions.recent';

  IF v_credits IS NULL THEN
    RAISE EXCEPTION 'CONTROLE 127 ECHEC : actions.recent absent du catalogue.';
  END IF;
  IF v_credits <> 0 OR v_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'CONTROLE 127 ECHEC : action.recent doit etre actif et gratuit (credits=%, actif=%).',
      v_credits, v_enabled;
  END IF;

  RAISE NOTICE 'CONTROLE 127 OK : actions.recent disponible (historique reel des actions, 0 credit).';
END $$;

COMMIT;
