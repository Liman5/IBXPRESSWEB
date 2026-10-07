-- =============================================================================
-- 51 – Rôle choisi à l'inscription + verrou administrateur
-- A executer apres 50_dropoff_delivery_details.sql
--
-- PROBLÈMES RÉSOLUS
--  1. RÔLE JAMAIS ÉCRIT À L'INSCRIPTION
--     `handle_new_user()` créait le profil SANS le rôle : la colonne prenait sa
--     valeur par défaut `buyer`. Une personne qui s'inscrivait comme livreur
--     restait donc « Acheteur » tant que son client n'avait pas réussi à écrire
--     le rôle — ce qui échoue systématiquement lorsque la confirmation de
--     l'e-mail est exigée (aucune session à cet instant).
--     → le rôle choisi (métadonnée `role`) est désormais écrit À LA CRÉATION.
--
--  2. AUTO-PROMOTION ADMINISTRATEUR (faille)
--     Les métadonnées d'inscription sont écrites par le CLIENT et les clients
--     reportaient `metadata.role` dans `profiles.role` sans contrôle. Or
--     `public.is_admin()` se base sur `profiles.role = 'admin'` (migration 12) :
--     s'inscrire avec `role: "admin"` suffisait donc à obtenir les droits
--     d'administration.
--     → `role = 'admin'` n'est accepté que si une ligne ACTIVE existe dans
--       `public.admins` (source de vérité, migration 26). Toute autre tentative
--       retombe sur `buyer`.
--
-- ORDRE D'EXÉCUTION
--   Peut être exécuté à tout moment : les clients savent déjà ne jamais écrire
--   `admin` depuis les métadonnées (garde-fou applicatif), ce fichier ferme la
--   porte côté base.
-- =============================================================================

-- ─── 51a. Le profil naît avec le rôle choisi à l'inscription ─────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.role_enum;
BEGIN
  -- Seuls les rôles NON administrateurs sont acceptés depuis une métadonnée
  -- écrite par le client : jamais d'auto-promotion.
  v_role := CASE NEW.raw_user_meta_data->>'role'
    WHEN 'seller'          THEN 'seller'::public.role_enum
    WHEN 'delivery_driver' THEN 'delivery_driver'::public.role_enum
    ELSE 'buyer'::public.role_enum
  END;

  INSERT INTO public.profiles (id, email, full_name, avatar_url, role)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url',
    v_role
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ─── 51b. Verrou : administrateur = ligne active dans `admins` ───────────────
CREATE OR REPLACE FUNCTION public.profiles_guard_admin_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'admin'
     AND NOT EXISTS (
       SELECT 1 FROM public.admins a
        WHERE a.user_id = NEW.id AND a.is_active
     ) THEN
    -- Tentative d'auto-promotion (ou rôle admin orphelin) : on retombe sur le
    -- rôle par défaut plutôt que de refuser l'écriture — l'inscription reste
    -- possible, seuls les droits sont neutralisés.
    NEW.role := 'buyer';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_admin_role ON public.profiles;
CREATE TRIGGER trg_profiles_guard_admin_role
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_guard_admin_role();

-- ─── 51c. Rattrapage des comptes déjà créés ─────────────────────────────────
-- Uniquement les comptes RESTÉS « acheteur » dont l'inscription demandait
-- vendeur ou livreur : aucun rôle délibéré n'est écrasé, jamais d'admin.
UPDATE public.profiles p
   SET role = CASE u.raw_user_meta_data->>'role'
                WHEN 'seller'          THEN 'seller'::public.role_enum
                WHEN 'delivery_driver' THEN 'delivery_driver'::public.role_enum
                ELSE p.role
              END
  FROM auth.users u
 WHERE u.id = p.id
   AND p.role = 'buyer'
   AND u.raw_user_meta_data->>'role' IN ('seller', 'delivery_driver');

-- Vérification :
--   select p.email, p.role, u.raw_user_meta_data->>'role' as demandé
--     from public.profiles p join auth.users u on u.id = p.id
--    order by p.created_at desc;
--
--   -- doit renvoyer 0 : aucun rôle admin sans ligne active dans `admins`
--   select count(*) from public.profiles p
--    where p.role = 'admin'
--      and not exists (select 1 from public.admins a where a.user_id = p.id and a.is_active);
