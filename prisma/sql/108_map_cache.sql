-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – CARTE & ITINÉRAIRES : caches et quotas partagés (migration 108)
--
-- POURQUOI
--   * l'API d'itinéraires/géocodage a un quota (Directions 40/min · 2000/jour,
--     Géocodage 100/min · 3000/jour) : un cache et un compteur sont obligatoires ;
--   * Vercel est serverless : plusieurs instances tournent en parallèle. Un
--     compteur EN MÉMOIRE ne verrait qu'une partie des appels → dépassement de
--     quota. Le compteur vit donc en base, incrémenté de façon ATOMIQUE (RPC) ;
--   * les caches contiennent des ADRESSES DE CLIENTS : RLS activée, AUCUNE
--     policy → seul le service role (serveur) lit et écrit. Aucune lecture
--     publique, aucun accès anonyme.
--
-- AUCUNE table existante n'est modifiée. Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─── 1. Cache d'itinéraires (clé = coordonnées ARRONDIES + profil) ───────────
CREATE TABLE IF NOT EXISTS public.map_route_cache (
  cache_key    TEXT        PRIMARY KEY,
  provider     TEXT        NOT NULL,
  profile      TEXT        NOT NULL DEFAULT 'driving-car',
  origin_lat   NUMERIC(9,5) NOT NULL,
  origin_lng   NUMERIC(9,5) NOT NULL,
  dest_lat     NUMERIC(9,5) NOT NULL,
  dest_lng     NUMERIC(9,5) NOT NULL,
  distance_km  NUMERIC(10,3) NOT NULL,
  duration_min NUMERIC(10,2) NOT NULL,
  -- Tracé déjà décodé : [[lat,lng], …] (aucune librairie côté client).
  points       JSONB       NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_map_route_cache_expires ON public.map_route_cache (expires_at);

-- ─── 2. Cache de géocodage (clé = adresse NORMALISÉE) ───────────────────────
CREATE TABLE IF NOT EXISTS public.map_geocode_cache (
  cache_key    TEXT        PRIMARY KEY,
  provider     TEXT        NOT NULL,
  label        TEXT        NOT NULL,
  lat          NUMERIC(9,5),
  lng          NUMERIC(9,5),
  confidence   NUMERIC(5,4),
  kind         TEXT        NOT NULL DEFAULT 'search',   -- search | autocomplete
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_map_geocode_cache_expires ON public.map_geocode_cache (expires_at);

-- ─── 3. Compteur d'usage des APIs (partagé entre toutes les instances) ──────
CREATE TABLE IF NOT EXISTS public.map_api_usage (
  scope       TEXT        PRIMARY KEY,   -- ex. directions:minute:2026-11-12T10:33
  used        INTEGER     NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_map_api_usage_updated ON public.map_api_usage (updated_at);

-- ─── 4. Incrément ATOMIQUE : une seule requête, aucun dépassement possible ──
CREATE OR REPLACE FUNCTION public.map_usage_take(p_scope TEXT, p_limit INTEGER)
RETURNS TABLE (allowed BOOLEAN, used INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used INTEGER;
BEGIN
  INSERT INTO public.map_api_usage (scope, used, updated_at)
  VALUES (p_scope, 1, NOW())
  ON CONFLICT (scope) DO UPDATE
    SET used = public.map_api_usage.used + 1,
        updated_at = NOW()
  RETURNING public.map_api_usage.used INTO v_used;

  RETURN QUERY SELECT (v_used <= p_limit), v_used;
END;
$$;

-- ─── 5. RLS : service role uniquement (aucune policy = aucun accès client) ──
ALTER TABLE public.map_route_cache   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_geocode_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_api_usage     ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON FUNCTION public.map_usage_take(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.map_usage_take(TEXT, INTEGER) TO service_role;

-- ─── Vérification (lecture seule) ───────────────────────────────────────────
--   SELECT relname, relrowsecurity FROM pg_class
--    WHERE relname IN ('map_route_cache','map_geocode_cache','map_api_usage');
--   -- Attendu : relrowsecurity = true pour les 3 tables.
--   SELECT polname FROM pg_policy
--    WHERE polrelid IN ('public.map_route_cache'::regclass,
--                       'public.map_geocode_cache'::regclass,
--                       'public.map_api_usage'::regclass);
--   -- Attendu : 0 ligne (aucune policy → aucun accès hors service role).
