-- =============================================================================
-- 07 – Table : carts
-- Panier persistant (1 panier actif par utilisateur)
-- Dépend de : 01_profiles.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.carts (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID        NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Trigger : updated_at automatique ────────────────────────────────────────
CREATE TRIGGER trg_carts_updated_at
  BEFORE UPDATE ON public.carts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "carts_own"
  ON public.carts
  USING (auth.uid() = user_id);
