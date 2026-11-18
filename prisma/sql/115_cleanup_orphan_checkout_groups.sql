-- =============================================================================
-- 115 – NETTOYAGE : groupes de paiement VIDES (résidus du checkout en échec)
--
-- D'OÙ VIENNENT-ILS
--   L'ancien bug de `create_order` (corrigé par la migration 112) laissait,
--   pour chaque tentative de paiement : un groupe de paiement à 0 FCFA, SANS
--   aucune commande. Ces lignes n'ont ni articles, ni stock, ni mouvement de
--   portefeuille : ce sont des coquilles vides.
--
-- CE QUE CE FICHIER SUPPRIME — ET RIEN D'AUTRE
--   Uniquement les lignes de `checkout_groups` qui remplissent LES TROIS
--   conditions :
--     * aucune commande ne la référence ;
--     * total_amount = 0 ;
--     * status = 'open'.
--
--   ⚠️ AUCUNE COMMANDE N'EST SUPPRIMÉE par ce fichier. Une commande (payée ou
--   non) doit s'ANNULER par le flux normal — statut « Annulée », stock rendu,
--   remboursement si elle était payée — jamais disparaître.
--
--   Le script est IDEMPOTENT : relancé, il ne supprime plus rien.
-- =============================================================================

DO $$
DECLARE
  v_before  INTEGER;
  v_deleted INTEGER;
  v_after   INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_before
    FROM public.checkout_groups g
   WHERE g.total_amount = 0
     AND g.status = 'open'
     AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.checkout_group_id = g.id);

  DELETE FROM public.checkout_groups g
   WHERE g.total_amount = 0
     AND g.status = 'open'
     AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.checkout_group_id = g.id);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  SELECT COUNT(*) INTO v_after
    FROM public.checkout_groups g
   WHERE g.total_amount = 0
     AND g.status = 'open'
     AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.checkout_group_id = g.id);

  RAISE NOTICE 'CONTROLE 115 OK : % groupe(s) vide(s) supprimé(s) — restants : % (avant : %)',
    v_deleted, v_after, v_before;
END $$;

-- Contrôle de lecture : combien de commandes restent attachées à un groupe ?
DO $$
DECLARE
  v_orders INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_orders FROM public.orders;
  RAISE NOTICE 'CONTROLE 115 : % commande(s) en base — aucune n''a été supprimée.', v_orders;
END $$;
