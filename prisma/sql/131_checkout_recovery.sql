-- =============================================================================
-- 131 – CHECKOUT : RÉCUPÉRATION APRÈS INTERRUPTION
--
-- Problème réel (Mission 9) : si le serveur s'arrête entre la création de la
-- commande et `completeOperation`, l'opération reste `pending`. Un rejeu est
-- refusé (409) → AUCUNE duplication, mais le client ne peut pas récupérer sa
-- commande.
--
-- Correctif minimal : la clé d'idempotence est écrite SUR le groupe de paiement
-- créé (`checkout_groups.idempotency_key`). Le serveur peut alors retrouver la
-- commande existante à partir de (compte + clé) et renvoyer un résultat de
-- récupération, sans jamais réexécuter les écritures ni le décrément de stock.
--
-- Aucune donnée existante n'est modifiée : la colonne est NULLable et les
-- groupes historiques restent valides.
-- =============================================================================

BEGIN;

ALTER TABLE public.checkout_groups
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_checkout_groups_idempotency
  ON public.checkout_groups (buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DO $$
DECLARE
  v_column INTEGER;
  v_index  INTEGER;
BEGIN
  SELECT count(*) INTO v_column
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'checkout_groups'
     AND column_name = 'idempotency_key';

  IF v_column <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 131 ECHEC : colonne idempotency_key absente.';
  END IF;

  SELECT count(*) INTO v_index
    FROM pg_indexes
   WHERE schemaname = 'public'
     AND tablename = 'checkout_groups'
     AND indexname = 'idx_checkout_groups_idempotency';

  IF v_index <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 131 ECHEC : index d unicite (buyer_id, idempotency_key) absent.';
  END IF;

  RAISE NOTICE 'CONTROLE 131 OK : recuperation checkout (cle ecrite sur le groupe de paiement).';
END $$;

COMMIT;
