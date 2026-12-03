-- =============================================================================
-- 129 – IBX AI / MARKETPLACE : VARIANTES DANS LES LIGNES DE COMMANDE
--
-- Audit préalable : la table `public.product_variants` EXISTE DÉJÀ (migration 38,
-- avec RLS lecture publique + écriture vendeur propriétaire). Aucune table n'est
-- recréée ici.
--
-- Il manquait UNIQUEMENT la trace de la variante choisie par l'acheteur dans la
-- ligne de commande. Cette migration l'ajoute et fournit la décrémentation
-- atomique du stock de la variante.
--
--   * `variant_id`   : référence la combinaison exacte (NULL = produit simple) ;
--   * `variant_label`: libellé figé au moment de l'achat ("Taille M / Noir") ;
--   * `variant_sku`  : référence vendeur figée, si elle existe.
--
-- Aucune donnée existante n'est modifiée : les anciennes lignes gardent NULL et
-- continuent de fonctionner exactement comme avant.
-- =============================================================================

BEGIN;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_label TEXT,
  ADD COLUMN IF NOT EXISTS variant_sku TEXT;

CREATE INDEX IF NOT EXISTS idx_order_items_variant
  ON public.order_items (variant_id)
  WHERE variant_id IS NOT NULL;

-- ─── Décrémentation du stock d'une variante (atomique, jamais négatif) ──────
-- SECURITY DEFINER : appelée par le serveur (service role) au moment de la
-- commande. Refuse si le stock est insuffisant : la commande reste alors
-- cohérente avec le catalogue.
CREATE OR REPLACE FUNCTION public.ibx_take_variant_stock(
  p_variant_id UUID,
  p_quantity INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'VARIANTE_QUANTITE_INVALIDE: la quantité doit être positive.';
  END IF;

  UPDATE public.product_variants
     SET stock = stock - p_quantity
   WHERE id = p_variant_id
     AND is_active = TRUE
     AND stock >= p_quantity
  RETURNING stock INTO v_remaining;

  IF v_remaining IS NULL THEN
    RAISE EXCEPTION 'VARIANTE_INDISPONIBLE: stock insuffisant pour la variante choisie.';
  END IF;

  RETURN v_remaining;
END;
$$;

REVOKE ALL ON FUNCTION public.ibx_take_variant_stock(UUID, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ibx_take_variant_stock(UUID, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.ibx_take_variant_stock(UUID, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.ibx_take_variant_stock(UUID, INTEGER) TO service_role;

-- ─── Contrôle automatique ───────────────────────────────────────────────────
DO $$
DECLARE
  v_cols INTEGER;
BEGIN
  SELECT count(*) INTO v_cols
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'order_items'
     AND column_name IN ('variant_id', 'variant_label', 'variant_sku');

  IF v_cols <> 3 THEN
    RAISE EXCEPTION 'CONTROLE 129 ECHEC : colonnes de variante absentes de order_items (%).', v_cols;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'ibx_take_variant_stock'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 129 ECHEC : fonction ibx_take_variant_stock absente.';
  END IF;

  IF has_function_privilege('anon', 'public.ibx_take_variant_stock(uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONTROLE 129 ECHEC : la décrémentation de stock est ouverte aux clients.';
  END IF;

  RAISE NOTICE 'CONTROLE 129 OK : variantes tracées dans les commandes, décrémentation réservée au serveur.';
END $$;

COMMIT;
