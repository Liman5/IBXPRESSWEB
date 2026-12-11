-- ============================================================================
-- 141_live_presentation_stats.sql
--
-- COMPTEURS RÉELS des PRÉSENTATIONS PRODUIT : VUES et J'AIME.
--
-- POURQUOI : l'écran affichait « 0 vue » pour des produits réellement regardés.
-- Un nombre inventé est pire qu'aucun nombre. Ici, chaque vue et chaque j'aime
-- est enregistré une seule fois par visiteur (clé pseudonyme stockée sur
-- l'appareil), puis COMPTÉ en base.
--
-- Aucune donnée personnelle : `viewer_key` est un identifiant aléatoire local,
-- jamais un e-mail ni un identifiant de compte.
--
-- Idempotent.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.live_presentation_views (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT live_presentation_views_key_len CHECK (char_length(viewer_key) BETWEEN 6 AND 80),
  CONSTRAINT live_presentation_views_unique UNIQUE (product_id, viewer_key)
);

CREATE INDEX IF NOT EXISTS idx_lpv_product
  ON public.live_presentation_views (product_id);

CREATE TABLE IF NOT EXISTS public.live_presentation_likes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT live_presentation_likes_key_len CHECK (char_length(viewer_key) BETWEEN 6 AND 80),
  CONSTRAINT live_presentation_likes_unique UNIQUE (product_id, viewer_key)
);

CREATE INDEX IF NOT EXISTS idx_lpl_product
  ON public.live_presentation_likes (product_id);

ALTER TABLE public.live_presentation_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_presentation_likes ENABLE ROW LEVEL SECURITY;

/* Lecture publique des compteurs uniquement via l'API serveur : aucune policy
   d'écriture client. Une policy de lecture simple permet le comptage agrégé. */
DROP POLICY IF EXISTS lpv_public_read ON public.live_presentation_views;
CREATE POLICY lpv_public_read ON public.live_presentation_views FOR SELECT USING (true);

DROP POLICY IF EXISTS lpl_public_read ON public.live_presentation_likes;
CREATE POLICY lpl_public_read ON public.live_presentation_likes FOR SELECT USING (true);

COMMENT ON TABLE public.live_presentation_views IS
  'Vues uniques par présentation produit (clé locale pseudonyme par appareil).';
COMMENT ON TABLE public.live_presentation_likes IS
  'J''aime uniques par présentation produit (clé locale pseudonyme par appareil).';

DO $$
DECLARE
  v INTEGER;
  l INTEGER;
BEGIN
  SELECT count(*) INTO v FROM public.live_presentation_views;
  SELECT count(*) INTO l FROM public.live_presentation_likes;
  RAISE NOTICE 'vues=% j-aime=%', v, l;
END $$;

COMMIT;
