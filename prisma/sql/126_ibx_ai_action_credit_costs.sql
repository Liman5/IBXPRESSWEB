-- =============================================================================
-- 126 – IBX AI : TARIFICATION DES ACTIONS (crédits)
--
-- OBJECTIF MÉTIER
--   * une RÉPONSE simple reste à 1 crédit ;
--   * une ACTION qui modifie réellement la boutique coûte plus cher :
--       - préparer/publier/modifier un produit : 2 crédits PAR PRODUIT
--         (5 produits = 10 crédits, un débit par fiche confirmée) ;
--       - facture : 2 crédits ; réponse client : 1 crédit.
--
-- Les coûts vivent en base (source de vérité, modifiables en administration).
-- Aucun prix n'est codé dans l'interface.
-- =============================================================================

BEGIN;

UPDATE public.ibx_ai_tool_catalog SET credits = 1, updated_at = NOW() WHERE name = 'answer';
UPDATE public.ibx_ai_tool_catalog SET credits = 1, updated_at = NOW() WHERE name = 'search.products';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'products.compare';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'orders.analyze';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'sales.stats';
UPDATE public.ibx_ai_tool_catalog SET credits = 1, updated_at = NOW() WHERE name = 'chat.draftReply';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'invoices.draft';

-- Publication / modification d'une fiche : 2 crédits par produit.
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'products.draft';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'products.publish';

-- Envoi d'un message client et création d'une facture : actions réelles.
UPDATE public.ibx_ai_tool_catalog SET credits = 1, updated_at = NOW() WHERE name = 'chat.send';
UPDATE public.ibx_ai_tool_catalog SET credits = 2, updated_at = NOW() WHERE name = 'invoices.create';

-- Contrôle final : les coûts attendus sont bien en place.
DO $$
DECLARE
  v_publish INTEGER;
  v_answer INTEGER;
BEGIN
  SELECT credits INTO v_publish FROM public.ibx_ai_tool_catalog WHERE name = 'products.publish';
  SELECT credits INTO v_answer  FROM public.ibx_ai_tool_catalog WHERE name = 'answer';

  IF v_publish IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'CONTROLE 126 ECHEC : products.publish devrait couter 2 credits (actuel : %).', v_publish;
  END IF;
  IF v_answer IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'CONTROLE 126 ECHEC : answer devrait couter 1 credit (actuel : %).', v_answer;
  END IF;

  RAISE NOTICE 'CONTROLE 126 OK : question simple = 1 credit, publication = 2 credits par produit (5 produits = 10).';
END $$;

COMMIT;
