-- =============================================================================
-- 102 – Notifications : temps réel SANS Firebase (Supabase Realtime)
--
-- A executer APRES 99_notifications_engine.sql (et 101 pour « ne pas deranger »).
--
-- OBJECTIF : permettre a l'application mobile d'afficher une notification
-- LOCALE des qu'une ligne de `public.notifications` la concerne, sans aucun
-- fournisseur push externe (IBXpress n'utilise PAS Firebase / FCM).
--
--   serveur (notifyEvent) -> INSERT notifications -> Supabase Realtime (WebSocket)
--        -> telephone : notification locale + rafraichissement de la cloche
--
-- LIMITE ASSUMEE : une application FERMEE par Android ne peut pas etre reveillee
-- sans FCM. Tout ce qui a ete manque reste visible dans la cloche au lancement.
--
-- Idempotent : rejouable sans erreur.
-- =============================================================================

-- ─── 102a. Identite de replique (les lignes inserees sont transmises en entier)
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE public.notifications REPLICA IDENTITY FULL;
  END IF;
END $$;

-- ─── 102b. Appartenance a la publication (idempotent) ────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publication supabase_realtime absente : activez Realtime dans le tableau de bord Supabase.';
    RETURN;
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- ─── 102c. Verification rapide ───────────────────────────────────────────────
DO $$
DECLARE
  v_published INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_published
    FROM pg_publication_tables
   WHERE pubname = 'supabase_realtime'
     AND schemaname = 'public'
     AND tablename = 'notifications';

  RAISE NOTICE '[102] notifications publiee sur supabase_realtime : % (1 = actif).', v_published;
END $$;

-- Rappels utiles :
--   SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';
--   La RLS reste maitresse : chaque utilisateur ne recoit QUE ses lignes
--   (policy proprietaire de `public.notifications`).
-- =============================================================================
