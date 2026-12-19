-- =============================================================================
-- 10 - Candidatures vendeurs
-- A executer apres 03_seller_profiles.sql
-- =============================================================================

ALTER TABLE public.seller_profiles
  ADD COLUMN IF NOT EXISTS application_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (application_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS application_country TEXT,
  ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE;

-- Les anciennes boutiques etaient deja actives avant le workflow de candidature.
UPDATE public.seller_profiles
SET application_status = 'approved'
WHERE application_status IS NULL;

CREATE INDEX IF NOT EXISTS idx_seller_profiles_application_status
  ON public.seller_profiles (application_status);

-- L'administrateur peut consulter et traiter les candidatures.
-- Remplacez l'adresse ci-dessous par celle de votre compte administrateur.
DROP POLICY IF EXISTS "seller_profiles_admin_review" ON public.seller_profiles;
CREATE POLICY "seller_profiles_admin_review"
  ON public.seller_profiles FOR ALL
  USING (auth.jwt() ->> 'email' = 'admin@ibxpress.com')
  WITH CHECK (auth.jwt() ->> 'email' = 'admin@ibxpress.com');

DROP POLICY IF EXISTS "profiles_admin_role_review" ON public.profiles;
CREATE POLICY "profiles_admin_role_review"
  ON public.profiles FOR UPDATE
  USING (auth.jwt() ->> 'email' = 'admin@ibxpress.com')
  WITH CHECK (auth.jwt() ->> 'email' = 'admin@ibxpress.com');
-- Les droits transitoires de candidature sont remplacés dans 185.
