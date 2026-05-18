-- =============================================================================
-- 03 – Table : seller_profiles
-- Profil vendeur (shop) lié à un profil utilisateur
-- Dépend de : 01_profiles.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.seller_profiles (
  id            UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID         NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE CASCADE,
  shop_name     TEXT         NOT NULL,
  description   TEXT,
  logo_url      TEXT,
  banner_url    TEXT,
  is_verified   BOOLEAN      NOT NULL DEFAULT FALSE,
  is_live       BOOLEAN      NOT NULL DEFAULT FALSE,
  live_url      TEXT,
  rating        NUMERIC(3,2) NOT NULL DEFAULT 0,
  total_sales   INTEGER      NOT NULL DEFAULT 0,
  country       TEXT         NOT NULL DEFAULT 'TG',
  response_time TEXT,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ─── Trigger : updated_at automatique ────────────────────────────────────────
CREATE TRIGGER trg_seller_profiles_updated_at
  BEFORE UPDATE ON public.seller_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.seller_profiles ENABLE ROW LEVEL SECURITY;

-- Tout le monde peut lire les boutiques
CREATE POLICY "seller_profiles_public_read"
  ON public.seller_profiles FOR SELECT
  USING (TRUE);

-- Seul le propriétaire peut modifier sa boutique
CREATE POLICY "seller_profiles_owner_write"
  ON public.seller_profiles FOR ALL
  USING (auth.uid() = user_id);
