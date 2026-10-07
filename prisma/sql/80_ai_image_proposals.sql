-- =============================================================================
-- 80 – IBX AI CORE : VISUELS IA EN PROPOSITION (jamais publies sans accord)
-- A executer apres 79_ai_media_label.sql
--
-- POURQUOI
--   Un vendeur qui ameliore la photo de son produit doit pouvoir COMPARER avant
--   de choisir. Le visuel genere est donc stocke, mais il reste une PROPOSITION :
--     * il n'entre PAS dans la galerie publique du produit ;
--     * il ne remplace JAMAIS la photo d'origine, qui reste intacte ;
--     * il ne rejoint `products.image_url` / `products.images` QUE lorsque le
--       vendeur a explicitement choisi de le garder.
--
--   C'est la traduction technique de la limite demandee : l'IA propose, la
--   personne decide. Aucune image d'origine n'est ecrasee.
--
-- Re-executable sans risque.
-- =============================================================================

ALTER TABLE public.product_media
  ADD COLUMN IF NOT EXISTS is_ai_proposal BOOLEAN NOT NULL DEFAULT FALSE;

-- Une proposition DOIT etre etiquetee comme generee par IA : la regle de la
-- migration 79 (mention obligatoire) s'applique aussi aux propositions.
ALTER TABLE public.product_media
  DROP CONSTRAINT IF EXISTS product_media_ai_proposal_check;

ALTER TABLE public.product_media
  ADD CONSTRAINT product_media_ai_proposal_check
  CHECK (is_ai_proposal = FALSE OR ai_generated = TRUE);

-- Index partiel : la galerie publique ne lit que les medias PUBLIES
-- (is_ai_proposal = FALSE), c'est le cas de tres loin le plus frequent.
CREATE INDEX IF NOT EXISTS idx_product_media_published
  ON public.product_media (product_id, media_type, position)
  WHERE is_ai_proposal = FALSE;

COMMENT ON COLUMN public.product_media.is_ai_proposal IS
  'TRUE = visuel genere propose au vendeur, PAS encore publie. Il n''apparait pas dans la galerie publique et ne remplace jamais la photo d''origine tant que le vendeur ne l''a pas choisi.';

-- Controle (lecture seule) :
--   SELECT ai_generated, is_ai_proposal, count(*)
--     FROM public.product_media
--    GROUP BY 1, 2 ORDER BY 1, 2;
--   -- Toute ligne ci-dessous serait une ANOMALIE (impossible normalement) :
--   SELECT id FROM public.product_media WHERE is_ai_proposal = TRUE AND ai_generated = FALSE;
