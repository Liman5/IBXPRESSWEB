-- =============================================================================
-- 29 – Candidatures vendeurs : autorité serveur (§33)
-- A executer apres 28_seller_shop.sql
--
-- CONSTAT (code web actuel) : `app/seller-space/page.jsx` écrit directement dans
-- `public.seller_profiles` depuis le navigateur, avec la politique RLS
-- `seller_profiles_owner_write` (ALL) et SANS clause de colonnes. Un utilisateur
-- pouvait donc écrire `application_status: 'approved'` ou `is_verified: true`
-- lui-même : c'est-à-dire s'auto-approuver comme vendeur vérifié.
--
-- CORRECTION : un trigger fige les colonnes sensibles pour les requêtes
-- authentifiées en tant qu'utilisateur final. Seul l'administrateur (ou le
-- serveur, qui agit sans `auth.uid()`) peut modifier ces valeurs. L'API
-- `/api/seller/apply` est la seule voie normale : elle force toujours
-- `pending` + `is_verified = false`.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.protect_seller_profile_flags()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Le serveur (service role) n'a pas d'utilisateur : il peut fixer les valeurs.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- L'administration dispose de la politique de revue.
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.application_status := 'pending';
    NEW.is_verified        := FALSE;
    NEW.is_banned          := FALSE;
  ELSE
    -- Un vendeur ne peut ni s'auto-approuver, ni se vérifier, ni se débannir.
    NEW.application_status := OLD.application_status;
    NEW.is_verified        := OLD.is_verified;
    NEW.is_banned          := OLD.is_banned;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_seller_profile_flags ON public.seller_profiles;
CREATE TRIGGER trg_protect_seller_profile_flags
  BEFORE INSERT OR UPDATE ON public.seller_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_seller_profile_flags();

-- ─── Vérification ────────────────────────────────────────────────────────────
-- 1) Créer/modifier une candidature depuis le site ou l'application : le statut
--    doit rester 'pending' et `is_verified` rester FALSE.
-- 2) En tant qu'administrateur, la valeur peut être changée.
--
--   select user_id, shop_name, application_status, is_verified, is_banned
--     from public.seller_profiles order by created_at desc limit 5;
