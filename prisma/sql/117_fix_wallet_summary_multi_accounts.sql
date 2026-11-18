-- =============================================================================
-- 117 – CORRECTIF : `wallet_summary` échouait dès qu'un portefeuille avait
--       PLUS D'UN type de solde (en attente + disponible)
-- A exécuter après 65 et 116.
--
-- LE BUG (constaté en production)
--   L'écran portefeuille du vendeur affichait :
--       « Erreur base de données (wallet_summary) »
--   parce que la fonction calculait le total ainsi :
--       COALESCE((SELECT amount FROM b WHERE kind IN ('available','pending',…)), 0)
--   `kind IN (…)` renvoie PLUSIEURS lignes (une par type de compte) :
--   PostgreSQL refuse avec
--       21000 : more than one row returned by a subquery used as an expression.
--   L'erreur n'apparaissait que lorsqu'un vendeur (ou un livreur) avait
--   réellement de l'argent en attente ET du disponible — donc juste après la
--   libération des fonds. Tant que le portefeuille était vide, tout semblait
--   normal.
--
-- CE QUE FAIT CE FICHIER
--   Recrée `wallet_summary` à l'identique, en remplaçant la somme par `SUM(…)`
--   (et en protégeant les cas sans ligne). Signature, colonnes et droits
--   inchangés : aucun écran n'a besoin d'être modifié.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.wallet_summary(p_wallet_id UUID)
RETURNS TABLE (
  currency TEXT,
  available NUMERIC,
  pending NUMERIC,
  on_hold NUMERIC,
  in_dispute NUMERIC,
  reserved NUMERIC,
  total NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH b AS (SELECT * FROM public.wallet_balances(p_wallet_id))
  SELECT COALESCE((SELECT currency FROM b ORDER BY currency LIMIT 1), 'XOF'),
         COALESCE((SELECT SUM(amount) FROM b WHERE kind = 'available'), 0),
         COALESCE((SELECT SUM(amount) FROM b WHERE kind = 'pending'), 0),
         COALESCE((SELECT SUM(amount) FROM b WHERE kind = 'hold'), 0),
         COALESCE((SELECT SUM(amount) FROM b WHERE kind = 'dispute'), 0),
         COALESCE((SELECT SUM(amount) FROM b WHERE kind = 'reserve'), 0),
         /* ⚠️ CORRECTIF 117 : SUM obligatoire — plusieurs comptes à la fois. */
         COALESCE((
           SELECT SUM(amount) FROM b
            WHERE kind IN ('available','pending','hold','dispute','reserve')
         ), 0);
$$;

GRANT EXECUTE ON FUNCTION public.wallet_summary(UUID) TO authenticated, service_role;

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture)
--   1. la fonction existe ;
--   2. elle répond sans erreur 21000 sur un portefeuille qui a DEUX soldes
--      (le cas qui cassait), s'il en existe un.
-- =============================================================================
DO $$
DECLARE
  v_wallet UUID;
  v_rec    RECORD;
  v_ok     BOOLEAN := FALSE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'wallet_summary'
  ) THEN
    RAISE EXCEPTION 'CONTROLE 117 ECHEC : wallet_summary est absente.';
  END IF;

  /* Un portefeuille ayant au moins 2 types de comptes mouvementés reproduit le bug. */
  SELECT a.wallet_id INTO v_wallet
    FROM public.wallet_accounts a
    JOIN public.ledger_entries e ON e.account_id = a.id
   GROUP BY a.wallet_id
  HAVING COUNT(DISTINCT a.kind) >= 2
   LIMIT 1;

  IF v_wallet IS NULL THEN
    RAISE NOTICE 'CONTROLE 117 OK : fonction corrigée (aucun portefeuille multi-soldes à tester).';
    RETURN;
  END IF;

  BEGIN
    SELECT * INTO v_rec FROM public.wallet_summary(v_wallet);
    v_ok := TRUE;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'CONTROLE 117 ECHEC : wallet_summary lève encore une erreur (%)', SQLERRM;
  END;

  IF v_ok THEN
    RAISE NOTICE 'CONTROLE 117 OK : wallet_summary répond (disponible %, en attente %, total %).',
      v_rec.available, v_rec.pending, v_rec.total;
  END IF;
END $$;
