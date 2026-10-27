-- =============================================================================
-- 90 – Limitation de debit PARTAGEE (compatible Vercel / multi-instances)
-- A executer apres 89_live_shopping.sql
--
-- POURQUOI CETTE TABLE
--   Un compteur en memoire vit dans UN processus. Sur Vercel (ou plusieurs
--   conteneurs), chaque instance a le sien : 10 instances = 10 fois la limite.
--   Ce compteur est donc stocke en base et incremente de facon ATOMIQUE.
--
-- QUI PEUT L'UTILISER
--   Uniquement le serveur (cle service role), via la fonction
--   `consume_rate_limit`. Les roles anon/authenticated n'ont AUCUN droit sur la
--   table ni sur la fonction : un navigateur ne peut pas reinitialiser son
--   compteur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
  bucket_key        TEXT        PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hits              INTEGER     NOT NULL DEFAULT 0 CHECK (hits >= 0)
);

CREATE INDEX IF NOT EXISTS rate_limit_counters_window_idx
  ON public.rate_limit_counters (window_started_at);

ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;
-- Aucune politique : la table est invisible depuis un navigateur, meme connecte.
REVOKE ALL ON public.rate_limit_counters FROM anon, authenticated;

/**
 * Consomme UN jeton dans une fenetre glissante fixe.
 *
 * Retourne TRUE si l'action est autorisee, FALSE si la limite est atteinte.
 * L'`INSERT ... ON CONFLICT DO UPDATE` verrouille la ligne : deux requetes
 * simultanees ne peuvent pas lire le meme compteur et le depasser ensemble.
 */
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_key            TEXT,
  p_limit          INTEGER,
  p_window_seconds INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now    TIMESTAMPTZ := clock_timestamp();
  v_window INTERVAL;
  v_hits   INTEGER;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR length(p_key) > 200 THEN
    RETURN FALSE;
  END IF;
  IF p_limit IS NULL OR p_limit <= 0 OR p_window_seconds IS NULL OR p_window_seconds <= 0 THEN
    RETURN FALSE;
  END IF;

  v_window := make_interval(secs => p_window_seconds);

  INSERT INTO public.rate_limit_counters (bucket_key, window_started_at, hits)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
    SET hits = CASE
                 WHEN public.rate_limit_counters.window_started_at <= v_now - v_window THEN 1
                 ELSE public.rate_limit_counters.hits + 1
               END,
        window_started_at = CASE
                 WHEN public.rate_limit_counters.window_started_at <= v_now - v_window THEN v_now
                 ELSE public.rate_limit_counters.window_started_at
               END
  RETURNING hits INTO v_hits;

  -- Nettoyage opportuniste (environ 1 appel sur 100) : les compteurs anciens
  -- ne s'accumulent pas indefiniment.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_counters
     WHERE window_started_at < v_now - INTERVAL '1 day';
  END IF;

  RETURN v_hits <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

-- ─── Verification ────────────────────────────────────────────────────────────
-- 1) Le serveur peut consommer :
--    select public.consume_rate_limit('test:1', 2, 60);  -- true
--    select public.consume_rate_limit('test:1', 2, 60);  -- true
--    select public.consume_rate_limit('test:1', 2, 60);  -- false
--    delete from public.rate_limit_counters where bucket_key = 'test:1';
-- 2) Un client ne peut PAS lire la table (28P01 / permission denied attendu).
--    set role anon; select * from public.rate_limit_counters;
--
-- APPLICATION EXISTANTE : les routes /api/live utilisent cette fonction pour
-- les jetons, les signalements et les autorisations d'envoi d'images produits.
