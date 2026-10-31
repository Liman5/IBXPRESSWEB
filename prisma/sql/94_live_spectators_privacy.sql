-- =============================================================================
-- IBXpress – Migration 94 : spectateurs du live (confidentialité)
--
-- Chaque personne peut choisir de NE PAS apparaître dans les avatars récents et
-- les messages « X a rejoint le live ». Le nom et la photo ne sont alors jamais
-- envoyés aux autres participants (le compteur, lui, reste exact).
--
-- À exécuter dans Supabase > SQL Editor (une seule fois), après sauvegarde.
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS show_in_live BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.profiles.show_in_live IS
  'TRUE = nom et photo visibles dans le live (avatars récents, arrivées). FALSE = invisible.';

-- Aucune donnée personnelle supplémentaire : aucun e-mail n'est exposé.
