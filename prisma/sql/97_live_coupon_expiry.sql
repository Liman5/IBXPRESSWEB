-- =============================================================================
-- 97 – Coupons du live : validité à l'heure près (compte à rebours).
-- =============================================================================
-- Les coupons de live ont besoin d'une durée (ex. « -10 % pendant 10 minutes »).
-- `end_date` ne connaît que le JOUR : il ne peut pas alimenter un compte à rebours
-- ni expirer un code au milieu d'un direct.
--
-- Cette migration ajoute `expires_at` (TIMESTAMPTZ). Elle NE touche PAS à
-- `create_order` : la fonction continue de vérifier `end_date`, que le service
-- renseigne en même temps (date de l'expiration), donc un code expiré reste
-- refusé au paiement même si l'API n'est pas appelée.
--
-- ⚠️ Installation : exécuter ce fichier dans Supabase → SQL Editor.
-- =============================================================================

ALTER TABLE public.seller_promos
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

COMMENT ON COLUMN public.seller_promos.expires_at IS
  'Fin de validité à l''heure près (coupons du live). NULL = pas de compte à rebours.';

CREATE INDEX IF NOT EXISTS idx_seller_promos_expires
  ON public.seller_promos (expires_at)
  WHERE expires_at IS NOT NULL;
