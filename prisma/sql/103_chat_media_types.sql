-- =============================================================================
-- 103 – Chat : messages VOCAUX et VIDÉO (types de message)
-- À exécuter dans Supabase (SQL Editor), après 52_chat_conversations_messages.sql
--
-- CONSTAT (mesuré) : l'envoi d'un vocal échouait avec
--   « new row for relation "messages" violates check constraint
--     "messages_type_check" »
-- Le fichier était pourtant bien téléversé dans R2 (PUT 200, type et taille
-- vérifiés) : c'est la CONTRAINTE de la table qui refusait `audio`/`video`.
--
-- CORRECTION : la contrainte accepte désormais les deux nouveaux types.
-- Aucun autre changement : ni colonne, ni policy, ni index.
-- =============================================================================

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_type_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_type_check
  CHECK (type IN ('text', 'image', 'audio', 'video', 'invoice', 'system', 'order_reference'));

-- ─── Vérification (lecture seule) ────────────────────────────────────────────
-- Doit renvoyer la contrainte avec 'audio' et 'video' :
--
--   SELECT conname, pg_get_constraintdef(oid)
--     FROM pg_constraint
--    WHERE conrelid = 'public.messages'::regclass
--      AND conname = 'messages_type_check';
