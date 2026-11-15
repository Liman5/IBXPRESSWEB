-- =============================================================================
-- 104 – Livraison : « Je livre moi-même » (E5)
-- A executer APRES 21_seller_delivery_drivers.sql
--
-- POURQUOI
-- Le vendeur doit pouvoir assurer lui-même la livraison SANS créer un faux
-- membre dans son équipe. Jusqu'ici, une expédition `seller_driver` ne pouvait
-- être opérée que si un `seller_driver_id` existait : le vendeur était donc
-- contraint de créer un livreur fictif.
--
-- REPRÉSENTATION CHOISIE (la plus propre possible)
--   * `mode = 'seller_driver'`      → c'est bien le vendeur qui exécute ;
--   * `seller_driver_id IS NULL`    → aucun membre d'équipe (aucun faux livreur) ;
--   * `seller_self_delivery = true` → marqueur EXPLICITE, sans ambiguïté avec
--     une expédition d'équipe pas encore assignée.
-- Le trigger `trg_delivery_orders_seller_driver` accepte déjà NULL ; cette
-- migration ajoute seulement le marqueur et sa cohérence.
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS seller_self_delivery BOOLEAN NOT NULL DEFAULT false;

-- Cohérence garantie EN BASE : « moi-même » n'a de sens que pour une livraison
-- par le vendeur, et JAMAIS avec un membre d'équipe assigné.
ALTER TABLE public.delivery_orders
  DROP CONSTRAINT IF EXISTS delivery_orders_self_delivery_check;

ALTER TABLE public.delivery_orders
  ADD CONSTRAINT delivery_orders_self_delivery_check
  CHECK (
    NOT seller_self_delivery
    OR (mode = 'seller_driver' AND seller_driver_id IS NULL)
  );

CREATE INDEX IF NOT EXISTS idx_delivery_orders_self_delivery
  ON public.delivery_orders (seller_self_delivery)
  WHERE seller_self_delivery;

-- =============================================================================
-- Vérification manuelle (lecture seule)
-- =============================================================================
--   SELECT column_name, data_type, column_default
--     FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'delivery_orders'
--      AND column_name = 'seller_self_delivery';
--
--   SELECT conname, pg_get_constraintdef(oid)
--     FROM pg_constraint
--    WHERE conrelid = 'public.delivery_orders'::regclass
--      AND conname = 'delivery_orders_self_delivery_check';
--
--   -- Aucune incohérence possible :
--   SELECT COUNT(*) FROM public.delivery_orders
--    WHERE seller_self_delivery AND (mode <> 'seller_driver' OR seller_driver_id IS NOT NULL);
-- =============================================================================
