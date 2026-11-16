-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – CARTE : compteur de quota exact (migration 109)
--
-- POURQUOI
--   La version 108 incrémentait le compteur À CHAQUE TENTATIVE, y compris quand
--   la limite était déjà atteinte. Conséquence : `used` gonflait sans qu'aucune
--   requête ne parte, et l'affichage de consommation devenait faux (on pouvait
--   lire « 7/2000 » après des refus, ou « 2500/2000 »).
--
--   Le compteur ne compte désormais QUE les appels réellement autorisés.
--   Le comportement de refus est identique (aucune régression).
--
-- AUCUNE table modifiée. Idempotente (CREATE OR REPLACE).
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.map_usage_take(p_scope TEXT, p_limit INTEGER)
RETURNS TABLE (allowed BOOLEAN, used INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used INTEGER;
BEGIN
  -- 1. On tente d'incrémenter SEULEMENT sous la limite.
  INSERT INTO public.map_api_usage (scope, used, updated_at)
  VALUES (p_scope, 1, NOW())
  ON CONFLICT (scope) DO UPDATE
    SET used = public.map_api_usage.used + 1,
        updated_at = NOW()
    WHERE public.map_api_usage.used < p_limit
  RETURNING public.map_api_usage.used INTO v_used;

  -- 2. Aucune ligne touchée = limite atteinte : on relit la valeur, sans incrément.
  IF v_used IS NULL THEN
    SELECT u.used INTO v_used FROM public.map_api_usage u WHERE u.scope = p_scope;
    RETURN QUERY SELECT FALSE, COALESCE(v_used, p_limit);
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, v_used;
END;
$$;

REVOKE ALL ON FUNCTION public.map_usage_take(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.map_usage_take(TEXT, INTEGER) TO service_role;

-- ─── Vérification (lecture seule) ───────────────────────────────────────────
--   SELECT * FROM public.map_usage_take('verif:109', 2);  -- 1er : true/1
--   SELECT * FROM public.map_usage_take('verif:109', 2);  -- 2e  : true/2
--   SELECT * FROM public.map_usage_take('verif:109', 2);  -- 3e  : false/2 (inchangé)
--   DELETE FROM public.map_api_usage WHERE scope = 'verif:109';
