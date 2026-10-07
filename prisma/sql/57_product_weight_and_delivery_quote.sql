-- =============================================================================
-- 57 – Poids des produits + prix de livraison confirmé par le vendeur
-- A executer apres 56_order_deliveries.sql
--
-- DEUX AJOUTS, deux problèmes réels :
--
--  A. POIDS DES PRODUITS
--     Un tarif « base + prix/km + supplément au kilo » ne pouvait pas être
--     chiffré avant la pesée du colis par le vendeur : le client voyait un
--     montant incomplet, ou une mention « après pesée ». Le poids vit désormais
--     sur le produit, ce qui permet d'estimer la livraison dès le panier.
--
--  B. DEVIS DE LIVRAISON CONFIRMÉ
--     Quand un vendeur choisit « sur devis », le client ne doit PAS payer un
--     prix incertain. Le vendeur propose donc un montant, le client l'accepte,
--     et seulement alors ce montant entre dans le total (spec §7).
-- =============================================================================

-- ─── A. Poids du produit ─────────────────────────────────────────────────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(10,3);

DO $$ BEGIN
  ALTER TABLE public.products
    ADD CONSTRAINT products_weight_kg_check
    CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 1000));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN public.products.weight_kg IS
  'Poids unitaire en kg (facultatif) : sert a estimer les frais de livraison au kilo.';

CREATE INDEX IF NOT EXISTS idx_products_weight
  ON public.products (weight_kg) WHERE weight_kg IS NOT NULL;

-- ─── B. Devis de livraison : un état de plus ────────────────────────────────
-- Cycle : quote_requested (le client demande) → quote_proposed (le vendeur
-- propose un prix) → quote_confirmed (le client accepte : le montant entre dans
-- le total) — ou cancelled.
-- On retire TOUTE contrainte CHECK portant sur `status`, quel que soit le nom
-- que PostgreSQL lui a donné : viser un nom précis marcherait aujourd'hui et
-- casserait silencieusement si la table avait été créée autrement.
DO $$
DECLARE
  v_name TEXT;
BEGIN
  FOR v_name IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'public'
       AND rel.relname = 'order_deliveries'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.order_deliveries DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE public.order_deliveries
  ADD CONSTRAINT order_deliveries_status_check
  CHECK (status IN ('selected','quote_requested','quote_proposed','quote_confirmed','cancelled'));

-- Traçabilité de la proposition : qui a proposé, quand.
ALTER TABLE public.order_deliveries
  ADD COLUMN IF NOT EXISTS quote_proposed_at TIMESTAMPTZ;

ALTER TABLE public.order_deliveries
  ADD COLUMN IF NOT EXISTS quote_proposed_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_deliveries_quote_proposed
  ON public.order_deliveries (status) WHERE status = 'quote_proposed';

-- =============================================================================
-- 57c – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT od.order_id, od.status, od.quote_amount, od.amount
--     FROM public.order_deliveries od WHERE od.status <> 'selected'
--    ORDER BY od.created_at DESC LIMIT 20;
-- =============================================================================
