-- =============================================================================
-- 56 – Livraison choisie par le client, PAR VENDEUR (panier multi-vendeurs)
-- A executer apres 55_invoice_delivery_address.sql
--
-- POURQUOI
--   Jusqu'ici, la livraison n'existait qu'à partir de l'expédition : le client
--   ne voyait aucun prix avant de payer, et un panier à plusieurs vendeurs ne
--   pouvait pas exprimer « 1 000 FCFA pour A, 2 000 FCFA pour B, retrait pour C ».
--
--   Cette table conserve le CHOIX du client, vendeur par vendeur, avec le
--   montant recalculé par le serveur (jamais celui envoyé par le navigateur).
--
-- RÈGLES
--   * un enregistrement par (commande, vendeur) ;
--   * `amount` NULL = « sur devis » : le vendeur confirmera son prix (statut
--     `quote_requested`). Un prix incertain n'est JAMAIS facturé d'office ;
--   * `price_kind` dit comment le montant doit être présenté :
--       fixed     → « Prix fixe » (forfait, zone, partenaire)
--       estimated → « Livraison estimée » (calculée sur une distance)
--       quote     → « Sur devis »
--   * aucune écriture client : les routes serveur seules alimentent la table.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.order_deliveries (
  id           UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id     UUID          NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  seller_id    UUID          NOT NULL REFERENCES public.seller_profiles (id) ON DELETE RESTRICT,
  mode         TEXT          NOT NULL
                             CHECK (mode IN ('ibxpress_driver','seller_driver','external_carrier','pickup_point','seller_pickup')),
  rate_id      UUID          REFERENCES public.delivery_rates (id) ON DELETE SET NULL,
  rate_model   TEXT          NOT NULL
                             CHECK (rate_model IN ('provider','seller_flat','zone','distance','quote')),
  price_kind   TEXT          NOT NULL DEFAULT 'quote'
                             CHECK (price_kind IN ('fixed','estimated','quote')),
  -- Montant de livraison retenu. NULL = sur devis (aucun prix inventé).
  amount       NUMERIC(14,2) CHECK (amount IS NULL OR amount >= 0),
  currency     TEXT          NOT NULL DEFAULT 'XOF',
  distance_km  NUMERIC(10,2) CHECK (distance_km IS NULL OR distance_km >= 0),
  -- Détail du calcul (base, km, poids) : explicable au client comme au vendeur.
  breakdown    JSONB         NOT NULL DEFAULT '[]'::jsonb,
  status       TEXT          NOT NULL DEFAULT 'selected'
                             CHECK (status IN ('selected','quote_requested','quote_confirmed','cancelled')),
  -- Prix final donné par le vendeur, quand la livraison était sur devis.
  quote_amount NUMERIC(14,2) CHECK (quote_amount IS NULL OR quote_amount >= 0),
  quote_validated_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, seller_id)
);

CREATE INDEX IF NOT EXISTS idx_order_deliveries_order  ON public.order_deliveries (order_id);
CREATE INDEX IF NOT EXISTS idx_order_deliveries_seller ON public.order_deliveries (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_deliveries_quote
  ON public.order_deliveries (status) WHERE status = 'quote_requested';

DROP TRIGGER IF EXISTS trg_order_deliveries_updated_at ON public.order_deliveries;
CREATE TRIGGER trg_order_deliveries_updated_at
  BEFORE UPDATE ON public.order_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.order_deliveries ENABLE ROW LEVEL SECURITY;

-- L'acheteur voit la livraison de SES commandes.
DROP POLICY IF EXISTS "order_deliveries_buyer_read" ON public.order_deliveries;
CREATE POLICY "order_deliveries_buyer_read"
  ON public.order_deliveries FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
       WHERE o.id = order_id AND o.user_id = auth.uid()
    )
  );

-- Le vendeur voit la livraison de SES lignes ; l'administration voit tout.
DROP POLICY IF EXISTS "order_deliveries_seller_read" ON public.order_deliveries;
CREATE POLICY "order_deliveries_seller_read"
  ON public.order_deliveries FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- AUCUNE politique d'écriture : les montants sont calculés et écrits par le
-- serveur (routes `/api/orders`), jamais depuis un navigateur ou un téléphone.

-- =============================================================================
-- 56b – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT od.order_id, od.mode, od.price_kind, od.amount, od.currency, od.status
--     FROM public.order_deliveries od
--    ORDER BY od.created_at DESC LIMIT 20;
-- =============================================================================
