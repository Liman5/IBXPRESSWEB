-- =============================================================================
-- 62 – Paiement à la livraison : les FRAIS DE LIVRAISON uniquement
-- A executer apres 61_delivery_cities_africa.sql
--
-- REGLE PRODUIT (precisee) :
--   « Payer a la livraison » ne veut PAS dire payer le total. Le client regle le
--   PRODUIT sur IBXpress (paiement en ligne, facture du chat), et seuls les
--   FRAIS DE LIVRAISON sont encaisses par le livreur a la remise.
--
--   Le montant a encaisser est donc celui de `order_deliveries.amount` (les frais
--   de livraison du vendeur) et non le total de la commande. On le fige ici sur
--   la commande : le livreur, le client et le vendeur lisent le MEME montant, et
--   un changement de tarif apres coup ne modifie pas ce qui a ete annonce.
--
--   `cod_amount` reste le montant REELLEMENT encaisse (ecrit par le livreur,
--   plafonne a `cod_expected_amount`).
-- =============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cod_expected_amount NUMERIC(14,2);

-- Contrainte posee separement : la colonne peut exister d'une installation
-- precedente sans la contrainte (rejeu sur une base deja migree).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_cod_expected_amount_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_cod_expected_amount_check
      CHECK (cod_expected_amount IS NULL OR cod_expected_amount >= 0);
  END IF;
END $$;

COMMENT ON COLUMN public.orders.cod_expected_amount IS
  'Montant a encaisser par le livreur a la remise : FRAIS DE LIVRAISON uniquement (le produit est regle sur IBXpress).';

-- =============================================================================
-- 62b – Verification manuelle (facultatif)
-- =============================================================================
--   SELECT id, payment_status, total_amount, cod_expected_amount, cod_amount
--     FROM public.orders
--    WHERE payment_status IN ('cod_pending','cod_collected')
--    ORDER BY created_at DESC LIMIT 10;
-- =============================================================================
