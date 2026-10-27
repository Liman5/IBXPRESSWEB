-- =============================================================================
-- 91 – Confidentialite du chat live (aucune donnee personnelle exposee)
-- A executer apres 90_rate_limit_counters.sql
--
-- AUDIT DE LA MIGRATION 89
--   La politique `live_messages_public_read` autorisait la lecture de la LIGNE
--   ENTIERE (`USING (is_deleted = FALSE)`). Une politique RLS ne sait PAS
--   masquer des colonnes : un client connecte pouvait donc lire `author_id`
--   (identifiant du compte) et `deleted_by` (identifiant du moderateur), et la
--   politique `live_messages_seller_read_all` donnait en plus les messages
--   supprimes a tout vendeur authentifie.
--
-- CORRECTION
--   1. `author_name` ne peut plus contenir d'arobase : une adresse e-mail ne
--      peut pas etre stockee par erreur dans le nom affiche.
--   2. Les droits de lecture des clients sont ramenes aux SEULES colonnes
--      publiques : id, live_id, author_name, is_seller, body, created_at.
--      `author_id`, `deleted_by`, `deleted_at` et `is_deleted` restent
--      accessibles au serveur (cle service role) pour la moderation.
--   3. Les signalements et blocages ne sont plus lisibles depuis un navigateur.
--
-- Aucune donnee personnelle (e-mail, telephone) n'existe dans cette table ; le
-- nom affiche est le nom public du profil, ou « Spectateur ».
-- =============================================================================

-- 1) Le nom affiche ne peut pas etre une adresse e-mail.
--    Les anciennes valeurs sont nettoyees AVANT la contrainte (sinon l'ajout
--    echouerait sur une base contenant deja une adresse).
UPDATE public.live_messages
   SET author_name = COALESCE(NULLIF(trim(split_part(author_name, '@', 1)), ''), 'Spectateur')
 WHERE author_name LIKE '%@%';

ALTER TABLE public.live_messages
  DROP CONSTRAINT IF EXISTS live_messages_author_name_no_email;
ALTER TABLE public.live_messages
  ADD CONSTRAINT live_messages_author_name_no_email
  CHECK (author_name NOT LIKE '%@%');

-- 2) Retrait de la politique qui exposait les messages supprimes aux vendeurs.
DROP POLICY IF EXISTS "live_messages_seller_read_all" ON public.live_messages;

-- 3) Colonnes publiques uniquement (RLS continue de filtrer is_deleted=false).
REVOKE ALL ON public.live_messages FROM anon, authenticated;
GRANT SELECT (id, live_id, author_name, is_seller, body, created_at)
  ON public.live_messages TO anon, authenticated;

-- 4) Blocages et signalements : plus aucun acces client (l'API admin utilise le
--    service role et ne renvoie que des indicateurs agreges).
DROP POLICY IF EXISTS "live_bans_admin_read" ON public.live_bans;
DROP POLICY IF EXISTS "live_reports_admin_read" ON public.live_reports;
REVOKE ALL ON public.live_bans FROM anon, authenticated;
REVOKE ALL ON public.live_reports FROM anon, authenticated;

-- ─── Verification ────────────────────────────────────────────────────────────
-- 1) Colonnes lisibles par un client (6 attendues) :
--    select grantee, column_name
--      from information_schema.column_privileges
--     where table_name = 'live_messages' and privilege_type = 'SELECT'
--       and grantee in ('anon','authenticated')
--     order by grantee, column_name;
--
-- 2) Aucune colonne author_id / deleted_by :
--    select count(*) from information_schema.column_privileges
--     where table_name = 'live_messages' and privilege_type = 'SELECT'
--       and column_name in ('author_id','deleted_by','deleted_at','is_deleted')
--       and grantee in ('anon','authenticated');   -- doit valoir 0
--
-- 3) Une adresse e-mail dans le nom est refusee :
--    update public.live_messages set author_name = 'test@example.com' where false;
--    insert into public.live_messages (live_id, author_id, author_name, body)
--    values ('...', '...', 'test@example.com', 'x');  -- doit echouer
