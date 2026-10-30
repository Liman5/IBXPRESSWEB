-- =============================================================================
-- IBXpress – Migration 93 : annonce mobile du vendeur (texte déplaçable)
--
-- Le vendeur écrit une annonce courte et la place OÙ IL VEUT sur la vidéo.
-- La position est RELATIVE (0..1) : elle reste juste sur tous les écrans et
-- toutes les tailles de téléphone.
--
-- À exécuter dans Supabase > SQL Editor (une seule fois).
-- =============================================================================

ALTER TABLE public.live_sessions
  ADD COLUMN IF NOT EXISTS overlay JSONB;

COMMENT ON COLUMN public.live_sessions.overlay IS
  'Annonce mobile du vendeur : { text, x, y, visible } — x,y relatifs 0..1.';

-- Aucune policy supplémentaire : la lecture publique de `live_sessions` couvre
-- la colonne, et l'écriture reste réservée au serveur (service role).
