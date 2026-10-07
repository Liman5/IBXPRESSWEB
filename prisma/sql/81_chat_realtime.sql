-- =============================================================================
-- 81 – Chat : TEMPS RÉEL réellement fonctionnel
-- A exécuter après 53_chat_invoices_passive_payment.sql
--
-- POURQUOI CETTE MIGRATION
--   La publication `supabase_realtime` (migration 53) fait déjà parvenir les
--   INSERT. Mais avec l'identité de réplique PAR DÉFAUT, les événements UPDATE et
--   DELETE ne transportent que la clé primaire : le filtre
--   `conversation_id=eq.<fil>` ne peut alors PAS être évalué, et ces événements
--   sont perdus (message modifié/supprimé, facture payée, fil archivé…).
--
--   `REPLICA IDENTITY FULL` corrige exactement cela : la ligne complète voyage
--   avec l'événement, donc les filtres fonctionnent pour tous les types.
--
--   Aucune donnée nouvelle n'est créée ; la sécurité reste celle des politiques
--   RLS existantes (migration 52 / 53) : le canal ne livre que les fils de la
--   personne connectée.
-- =============================================================================

-- ─── 81a. Identité de réplique complète ──────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.messages') IS NOT NULL THEN
    ALTER TABLE public.messages REPLICA IDENTITY FULL;
  END IF;

  IF to_regclass('public.conversations') IS NOT NULL THEN
    ALTER TABLE public.conversations REPLICA IDENTITY FULL;
  END IF;

  IF to_regclass('public.chat_invoices') IS NOT NULL THEN
    ALTER TABLE public.chat_invoices REPLICA IDENTITY FULL;
  END IF;
END $$;

-- ─── 81b. Appartenance à la publication (idempotent) ─────────────────────────
-- On vérifie la table dans `pg_publication_tables` plutôt que de compter sur une
-- exception : la migration peut être rejouée sans erreur.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : activez Realtime dans le tableau de bord Supabase.';
    RETURN;
  END IF;

  IF to_regclass('public.messages') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;

  IF to_regclass('public.conversations') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversations'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
  END IF;

  IF to_regclass('public.chat_invoices') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_invoices'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_invoices;
  END IF;
END $$;

-- ─── 81c. Vérification manuelle (facultatif) ─────────────────────────────────
-- Identité de réplique attendue : « f » = FULL pour les trois tables.
--   SELECT c.relname, c.relreplident
--     FROM pg_class c
--     JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public'
--      AND c.relname IN ('messages', 'conversations', 'chat_invoices');
--
-- Tables réellement publiées pour le temps réel :
--   SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';
-- =============================================================================