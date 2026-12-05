-- =============================================================================
-- 134 – IBX AI : OUTILS ACHETEUR (panier proposé, avis produit)
--
-- OBJECTIF MÉTIER
--   * le parcours d'achat s'appuie sur DEUX lectures facturées 1 crédit :
--       - cart.prepare    : proposition de panier (prix et stock RÉELS) ;
--       - reviews.product : note moyenne et derniers avis d'un produit.
--   * aucune de ces opérations ne paie ni ne commande : elles sont en LECTURE
--     SEULE (kind = 'read', requires_approval = false). Le paiement n'a lieu
--     que dans le tunnel existant (/api/checkout), sur un geste de la personne.
--
-- POURQUOI CETTE MIGRATION EST NÉCESSAIRE
--   public.ibx_ai_tool_catalog est la SOURCE DE VÉRITÉ des coûts en production
--   (app/lib/ibx-ai/tools/pricing.ts lit cette table ; le tableau FALLBACK du
--   code ne sert que si la table est absente). Sans ces deux lignes, les outils
--   existent côté code mais ne sont pas tarifés : le registre les écarte et le
--   modèle ne les voit pas.
--
-- Idempotent : ON CONFLICT (name) DO NOTHING — relançable sans effet de bord.
-- =============================================================================

BEGIN;

INSERT INTO public.ibx_ai_tool_catalog (
  name,
  label,
  kind,
  credits,
  is_enabled,
  requires_approval,
  min_plan_code,
  daily_limit
)
VALUES
  ('cart.prepare',    'Préparation d''un panier', 'read', 1, TRUE, FALSE, NULL, 0),
  ('reviews.product', 'Avis d''un produit',       'read', 1, TRUE, FALSE, NULL, 0)
ON CONFLICT (name) DO NOTHING;

-- Contrôle final : les deux outils sont présents, activés et en lecture seule.
DO $$
DECLARE
  v_cart_kind     TEXT;
  v_cart_credits  INTEGER;
  v_rev_kind      TEXT;
  v_rev_credits   INTEGER;
BEGIN
  SELECT kind, credits INTO v_cart_kind, v_cart_credits
    FROM public.ibx_ai_tool_catalog WHERE name = 'cart.prepare';
  SELECT kind, credits INTO v_rev_kind, v_rev_credits
    FROM public.ibx_ai_tool_catalog WHERE name = 'reviews.product';

  IF v_cart_kind IS NULL THEN
    RAISE EXCEPTION 'CONTROLE 134 ECHEC : cart.prepare absent du catalogue.';
  END IF;
  IF v_rev_kind IS NULL THEN
    RAISE EXCEPTION 'CONTROLE 134 ECHEC : reviews.product absent du catalogue.';
  END IF;
  IF v_cart_kind IS DISTINCT FROM 'read' OR v_rev_kind IS DISTINCT FROM 'read' THEN
    RAISE EXCEPTION 'CONTROLE 134 ECHEC : ces outils doivent rester en lecture seule (kind = read).';
  END IF;

  RAISE NOTICE 'CONTROLE 134 OK : cart.prepare (% credit, read) et reviews.product (% credit, read).',
    v_cart_credits, v_rev_credits;
END $$;

COMMIT;
