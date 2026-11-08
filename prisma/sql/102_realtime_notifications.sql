-- =============================================================================
-- 102 – Notifications : temps reel SANS Firebase (Supabase Realtime)
--
-- A executer apres 25_notifications.sql et 99_notifications_engine.sql.
--
-- CE QUE FAIT CETTE MIGRATION — et RIEN de plus :
--   1. ajoute UNIQUEMENT `public.notifications` a la publication
--      `supabase_realtime` (les trois autres tables Realtime existantes :
--      messages, conversations, chat_invoices, ne sont PAS touchees) ;
--   2. ne cree, ne modifie et ne supprime AUCUNE table ni colonne ;
--   3. ne cree, ne modifie et ne supprime AUCUNE policy ;
--   4. n'active PAS `REPLICA IDENTITY FULL` : l'application mobile ecoute
--      uniquement les INSERT. Le passer en FULL alourdirait le WAL a chaque
--      UPDATE (read_at, status, sent_at, ...) sans le moindre benefice.
--
-- SECURITE — pourquoi un utilisateur ne peut PAS recevoir les lignes d'un autre :
--   Supabase Realtime applique les policies RLS de l'abonne AVANT d'envoyer un
--   evenement. Les policies de `public.notifications` (25_notifications.sql) sont :
--     - notifications_own_read    : SELECT ou auth.uid() = user_id ;
--     - notifications_admin_read  : SELECT ou public.is_admin() ;
--     - notifications_own_mark_read : UPDATE limite au proprietaire.
--   Un jeton utilisateur ordinaire ne voit donc QUE ses lignes ; l'administrateur
--   voit tout, par conception. Le filtre `user_id=eq.<moi>` envoye par
--   l'application est une optimisation (moins d'evenements transmis), jamais
--   une garantie de securite : la garantie est la RLS, cote serveur.
--
-- Idempotent : rejouable sans erreur.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE '[102] Publication supabase_realtime absente : activez Realtime dans le tableau de bord Supabase.';
    RETURN;
  END IF;

  IF to_regclass('public.notifications') IS NULL THEN
    RAISE NOTICE '[102] Table public.notifications absente : executez 25_notifications.sql puis 99_notifications_engine.sql.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    RAISE NOTICE '[102] public.notifications ajoutee a supabase_realtime.';
  ELSE
    RAISE NOTICE '[102] public.notifications deja publiee : rien a faire.';
  END IF;
END $$;

-- ───────────────────────── Verification (lecture seule) ─────────────────────
DO $$
DECLARE
  v_published INTEGER;
  v_policies  INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_published
    FROM pg_publication_tables
   WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications';

  SELECT COUNT(*) INTO v_policies
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'notifications';

  RAISE NOTICE '[102] notifications publiee : % (1 = actif) | policies RLS presentes : %', v_published, v_policies;
END $$;

-- Controles manuels utiles (a executer a la main si besoin) :
--   -- 1) tables reellement publiees en temps reel :
--   SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';
--
--   -- 2) policies qui protegent les notifications :
--   SELECT policyname, cmd FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'notifications';
--
--   -- 3) identite de replique : 'd' (default) est attendu, PAS 'f' (full) :
--   SELECT relreplident FROM pg_class WHERE oid = 'public.notifications'::regclass;
-- =============================================================================
