-- =============================================================================
-- 08 – Table : cart_items
-- Articles dans le panier d'un utilisateur
-- Dépend de : 07_carts.sql, 04_products.sql
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.cart_items (
  id         UUID    PRIMARY KEY DEFAULT uuid_generate_v4(),
  cart_id    UUID    NOT NULL REFERENCES public.carts    (id) ON DELETE CASCADE,
  product_id UUID    NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),

  UNIQUE (cart_id, product_id)
);

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;

-- Accessible uniquement si le panier parent appartient à l'utilisateur
CREATE POLICY "cart_items_own"
  ON public.cart_items
  USING (
    auth.uid() = (
      SELECT user_id FROM public.carts WHERE id = cart_id
    )
  );
