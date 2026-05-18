-- =============================================================================
-- 05 – Table : orders
-- En-têtes de commandes passées par les acheteurs
-- Dépend de : 01_profiles.sql, 02_addresses.sql, 00_extensions_enums.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.orders (
  id             UUID                      PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id        UUID                      NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  address_id     UUID                      REFERENCES public.addresses (id) ON DELETE SET NULL,
  status         public.order_status_enum  NOT NULL DEFAULT 'pending',
  total_amount   NUMERIC(12,2)             NOT NULL,
  currency       TEXT                      NOT NULL DEFAULT 'XOF',
  payment_method public.payment_method_enum,
  payment_ref    TEXT,
  note           TEXT,
  created_at     TIMESTAMPTZ               NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ               NOT NULL DEFAULT NOW()
);

-- ─── Index ────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status  ON public.orders (status);

-- ─── Trigger : updated_at automatique ────────────────────────────────────────
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Chaque utilisateur accède uniquement à ses propres commandes
CREATE POLICY "orders_own"
  ON public.orders
  USING (auth.uid() = user_id);
