-- ============================================================================
-- 140_live_presentation_comments.sql
--
-- COMMENTAIRES DES PRÉSENTATIONS PRODUIT (vidéos enregistrées du vendeur).
--
-- Les vidéos ne sont PAS dupliquées : on référence le produit, dont la vidéo
-- est déjà stockée (products.video_url / product_media) sur le stockage public.
-- Aucun fichier n'est copié ici.
--
-- RÈGLES
--   * un commentaire appartient à UN produit (donc à UN vendeur) ;
--   * `parent_id` permet la réponse du vendeur dans le même fil ;
--   * `status` : visible | hidden | removed (modération) ;
--   * auteur bloqué : la lecture publique ne montre que `status = 'visible'`
--     ET un auteur non bloqué (le filtre bloqué est appliqué côté serveur).
--
-- Idempotent : peut être relancé sans dégât.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.live_presentation_comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  seller_id   UUID NOT NULL,
  author_id   UUID NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'buyer',
  parent_id   UUID NULL REFERENCES public.live_presentation_comments(id) ON DELETE CASCADE,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'visible',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT live_presentation_comments_body_len
    CHECK (char_length(body) BETWEEN 1 AND 600),
  CONSTRAINT live_presentation_comments_role
    CHECK (author_role IN ('buyer', 'seller', 'admin')),
  CONSTRAINT live_presentation_comments_status
    CHECK (status IN ('visible', 'hidden', 'removed'))
);

-- Lecture d'un fil : les plus récents d'abord, par produit.
CREATE INDEX IF NOT EXISTS idx_lpc_product_created
  ON public.live_presentation_comments (product_id, created_at DESC);

-- Réponses d'un commentaire.
CREATE INDEX IF NOT EXISTS idx_lpc_parent
  ON public.live_presentation_comments (parent_id, created_at ASC);

-- Comptage par vendeur (badge « commentaires non lus » côté vendeur).
CREATE INDEX IF NOT EXISTS idx_lpc_seller_created
  ON public.live_presentation_comments (seller_id, created_at DESC);

ALTER TABLE public.live_presentation_comments ENABLE ROW LEVEL SECURITY;

-- Lecture publique : uniquement les commentaires visibles.
DROP POLICY IF EXISTS lpc_public_read ON public.live_presentation_comments;
CREATE POLICY lpc_public_read ON public.live_presentation_comments
  FOR SELECT USING (status = 'visible');

-- Aucune écriture client directe : tout passe par l'API serveur (service role).
DROP POLICY IF EXISTS lpc_no_client_write ON public.live_presentation_comments;

COMMENT ON TABLE public.live_presentation_comments IS
  'Commentaires et réponses des présentations produit (vidéos enregistrées). Aucune copie de vidéo.';

-- Contrôle
DO $$
DECLARE
  total INTEGER;
BEGIN
  SELECT count(*) INTO total FROM public.live_presentation_comments;
  RAISE NOTICE 'live_presentation_comments : % ligne(s) — table prête.', total;
END $$;

COMMIT;
