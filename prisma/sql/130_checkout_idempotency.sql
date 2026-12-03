-- =============================================================================
-- 130 – CHECKOUT : IDEMPOTENCE (une même opération = une seule commande)
--
-- Problème réel : deux envois du même checkout (double clic, reprise réseau,
-- plusieurs instances serveur) créaient DEUX commandes, deux décréments de
-- stock et potentiellement deux paiements.
--
-- Solution : une table de RÉSERVATION d'opération, avec contrainte d'unicité
-- (compte + clé). La base garantit l'atomicité ; aucune variable mémoire n'est
-- utilisée (fonctionne donc avec plusieurs instances et après redémarrage).
--
--   * `payload_hash` : empreinte du contenu → une même clé avec un contenu
--     différent est REFUSÉE (jamais de rejeu incohérent) ;
--   * `status` : pending → completed (résultat mémorisé) ou failed (reprise
--     autorisée) ;
--   * `result` : réponse exacte renvoyée lors d'un rejeu.
--
-- Aucune écriture client : seul le serveur (service role) écrit.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.checkout_operations (
  id               UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id          UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  idempotency_key  TEXT        NOT NULL,
  payload_hash     TEXT        NOT NULL,
  status           TEXT        NOT NULL DEFAULT 'pending'
                               CHECK (status IN ('pending', 'completed', 'failed')),
  result           JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_checkout_operations_user
  ON public.checkout_operations (user_id, created_at DESC);

ALTER TABLE public.checkout_operations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checkout_operations_own_read ON public.checkout_operations;
CREATE POLICY checkout_operations_own_read
  ON public.checkout_operations FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

-- Aucune politique d'écriture : le navigateur ne peut ni créer ni modifier
-- une réservation d'opération.

DO $$
DECLARE
  v_table INTEGER;
  v_policy INTEGER;
  v_unique INTEGER;
BEGIN
  SELECT count(*) INTO v_table
    FROM pg_tables
   WHERE schemaname = 'public' AND tablename = 'checkout_operations';

  IF v_table <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 130 ECHEC : table checkout_operations absente.';
  END IF;

  SELECT count(*) INTO v_policy
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename = 'checkout_operations'
     AND policyname = 'checkout_operations_own_read';

  IF v_policy <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 130 ECHEC : politique de lecture absente.';
  END IF;

  SELECT count(*) INTO v_unique
    FROM pg_indexes
   WHERE schemaname = 'public'
     AND tablename = 'checkout_operations'
     AND indexdef ILIKE '%UNIQUE%'
     AND indexdef ILIKE '%user_id%'
     AND indexdef ILIKE '%idempotency_key%';

  IF v_unique < 1 THEN
    RAISE EXCEPTION 'CONTROLE 130 ECHEC : contrainte unique (user_id, idempotency_key) absente.';
  END IF;

  RAISE NOTICE 'CONTROLE 130 OK : idempotence checkout (unicité compte + cle, lecture seule cote client).';
END $$;

COMMIT;
