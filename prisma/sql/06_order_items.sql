-- =============================================================================
-- 06 – Table : order_items
-- Lignes de produits appartenant à une commande
-- Dépend de : 05_orders.sql, 04_products.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.order_items (
  id          UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id    UUID          NOT NULL REFERENCES public.orders   (id) ON DELETE CASCADE,
  product_id  UUID          NOT NULL REFERENCES public.products (id) ON DELETE RESTRICT,
  quantity    INTEGER       NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(12,2) NOT NULL,
  total_price NUMERIC(12,2) NOT NULL
);

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- Accessible uniquement si la commande parente appartient à l'utilisateur
CREATE POLICY "order_items_own"
  ON public.order_items
  USING (
    auth.uid() = (
      SELECT user_id FROM public.orders WHERE id = order_id
    )
  );
