-- =============================================================================
-- IBXpress – Migration 95 : fiche produit enrichie pendant le live
--
--   size_guide        : tableau de tailles saisi par le vendeur (texte, 1 ligne
--                       par taille : « M | 160-165 cm »), 400 caractères max.
--   labels            : étiquettes fixes choisies par le vendeur (liste fermée).
--   product_image_url : photo du produit choisie pour le direct (galerie).
--   clip_url          : court clip (vidéo produit existante) affiché sur le live.
--
-- À exécuter dans Supabase > SQL Editor (une seule fois), après sauvegarde.
-- =============================================================================

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS size_guide TEXT,
  ADD COLUMN IF NOT EXISTS labels TEXT[],
  ADD COLUMN IF NOT EXISTS product_image_url TEXT,
  ADD COLUMN IF NOT EXISTS clip_url TEXT;

COMMENT ON COLUMN public.live_sessions.size_guide IS
  'Tableau de tailles du live, texte libre borné (1 ligne par taille).';
COMMENT ON COLUMN public.live_sessions.labels IS
  'Étiquettes fixes : Livraison offerte, Stock limité, Nouveau, Prix du live.';
COMMENT ON COLUMN public.live_sessions.product_image_url IS
  'Photo du produit choisie parmi les médias du produit présenté.';
COMMENT ON COLUMN public.live_sessions.clip_url IS
  'Clip court (vidéo produit), affiché en superposition, arrêtable par le vendeur.';
