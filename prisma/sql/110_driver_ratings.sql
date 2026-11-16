-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – NOTATION DU LIVREUR après livraison (migration 110)
--
-- POURQUOI
--   Aucun mécanisme ne permettait à l'acheteur de noter le livreur : la
--   confiance ne pouvait donc pas se construire, ni être visible sur le profil,
--   ni servir de signal pour la progression.
--
-- RÈGLES
--   * une seule note par MISSION (contrainte UNIQUE) : pas de gonflement ;
--   * note entière de 1 à 5, commentaire facultatif (500 caractères) ;
--   * l'acheteur ne peut noter QUE sa mission, et seulement une fois LIVRÉE
--     (contrôle fait côté serveur, la RLS ne fait que filtrer la lecture) ;
--   * `delivery_drivers.rating_avg` / `rating_count` sont recalculés par le
--     serveur à chaque note : la moyenne reste exacte même si une note est
--     retirée.
--
-- Idempotente. Aucune colonne existante modifiée.
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.delivery_ratings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id  UUID NOT NULL UNIQUE REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  driver_id   UUID NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  buyer_id    UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT CHECK (comment IS NULL OR char_length(comment) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_ratings_driver ON public.delivery_ratings (driver_id);
CREATE INDEX IF NOT EXISTS idx_delivery_ratings_buyer ON public.delivery_ratings (buyer_id);

-- Moyenne et volume affichés sur le profil du livreur (recalculés côté serveur).
ALTER TABLE public.delivery_drivers
  ADD COLUMN IF NOT EXISTS rating_avg   NUMERIC(3,2),
  ADD COLUMN IF NOT EXISTS rating_count INTEGER NOT NULL DEFAULT 0;

-- RLS : lecture seule, et seulement pour les personnes concernées.
ALTER TABLE public.delivery_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS delivery_ratings_buyer_read ON public.delivery_ratings;
CREATE POLICY delivery_ratings_buyer_read ON public.delivery_ratings
  FOR SELECT USING (auth.uid() = buyer_id);

DROP POLICY IF EXISTS delivery_ratings_driver_read ON public.delivery_ratings;
CREATE POLICY delivery_ratings_driver_read ON public.delivery_ratings
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.delivery_drivers d
      WHERE d.id = delivery_ratings.driver_id
        AND d.user_id = auth.uid()
    )
  );

-- Aucune policy d'INSERT/UPDATE/DELETE : l'écriture passe par le service role.

-- ─── Vérification (lecture seule) ───────────────────────────────────────────
--   SELECT relrowsecurity FROM pg_class WHERE relname = 'delivery_ratings';  -- true
--   SELECT polname FROM pg_policy
--    WHERE polrelid = 'public.delivery_ratings'::regclass;                  -- 2 lignes
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'delivery_drivers'
--      AND column_name IN ('rating_avg','rating_count');                    -- 2 lignes
