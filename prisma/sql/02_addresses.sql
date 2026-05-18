-- =============================================================================
-- 02 – Table : addresses
-- Adresses de livraison liées à un profil utilisateur
-- Dépend de : 01_profiles.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.addresses (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  label       TEXT        NOT NULL,          -- ex : "Maison", "Bureau"
  street      TEXT        NOT NULL,
  city        TEXT        NOT NULL,
  state       TEXT,
  country     TEXT        NOT NULL DEFAULT 'TG',
  postal_code TEXT,
  is_default  BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "addresses_own"
  ON public.addresses
  USING (auth.uid() = user_id);
