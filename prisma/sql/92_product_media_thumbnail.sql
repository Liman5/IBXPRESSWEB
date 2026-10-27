-- =============================================================================
-- 92 – Miniature des images produits (Cloudflare R2)
-- A executer apres 91_live_privacy.sql
--
-- Le navigateur envoie désormais DEUX fichiers pour chaque photo produit :
--   * l'image principale, 1600 px maximum, WebP, ~300 Ko ;
--   * une miniature 400 px maximum (grilles, listes, connexions lentes).
-- Les deux sont stockées dans le bucket PUBLIC R2 ; seule l'URL est en base.
-- =============================================================================

ALTER TABLE public.product_media
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_object_key TEXT;

COMMENT ON COLUMN public.product_media.thumbnail_url IS
  'URL publique de la miniature 400 px (WebP). NULL pour les anciens médias.';
COMMENT ON COLUMN public.product_media.thumbnail_object_key IS
  'Clé R2 de la miniature (permet de la supprimer avec le média principal).';

-- Vérification :
--   select id, public_url, thumbnail_url from public.product_media
--    where media_type = 'image' order by created_at desc limit 5;
