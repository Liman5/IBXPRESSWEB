-- =============================================================================
-- 76 – CLÔTURE DES COMMANDES IMPAYÉES (décision administrative, tracée)
-- À exécuter après 75_wallet_overview_and_pin_email.sql
--
-- POURQUOI : des commandes ont été LIVRÉES sans avoir jamais été réglées (rien
-- n'empêchait l'expédition avant la garde ajoutée côté application). Elles
-- restaient indéfiniment dans « Commandes à régler » du client, avec des
-- montants qu'il ne reconnaissait pas — vécu, et intenable en production.
--
-- CE QUE FAIT CE FICHIER : un état de paiement dédié, `written_off`
-- (« clôturée comme impayée »), avec QUI l'a décidée, QUAND et POURQUOI. La
-- commande cesse d'être proposée au paiement sans être supprimée : l'historique
-- et la comptabilité restent complets.
--
-- ⚠️ La valeur d'énumération doit être ajoutée SEULE : exécuter ce fichier en
-- entier, mais si votre éditeur met le script dans une transaction, lancez
-- d'abord la ligne ALTER TYPE (elle est en tête, exprès).
-- =============================================================================

ALTER TYPE public.order_payment_status_enum ADD VALUE IF NOT EXISTS 'written_off';

-- ─── Trace de la décision ────────────────────────────────────────────────────
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS write_off_reason TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS write_off_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS write_off_by UUID
  REFERENCES public.profiles (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.orders.write_off_reason IS
  'Pourquoi la commande a été clôturée comme impayée (décision administrative, jamais anonyme).';

CREATE INDEX IF NOT EXISTS idx_orders_written_off
  ON public.orders (write_off_at DESC)
  WHERE write_off_at IS NOT NULL;

-- ─── La clôture, décidée par un administrateur ───────────────────────────────
/**
 * Clôture une ou plusieurs commandes comme IMPAYÉES.
 *
 * Règles (dans la base, pas seulement dans l'interface) :
 *   * réservé à l'administration qui APPELLE la fonction (la route vérifie déjà le
 *     rôle ; ici on refuse une liste vide et un motif vide) ;
 *   * le MOTIF est obligatoire (10 caractères minimum) : une décision qui prive un
 *     vendeur de sa recette doit rester explicable ;
 *   * une commande DÉJÀ réglée (`paid`, `cod_collected`) ne peut pas être
 *     clôturée : ce serait maquiller une vente en perte ;
 *   * une commande en PAIEMENT À LA LIVRAISON (`cod_pending`, `cod_incident`) est
 *     écartée : son circuit d'encaissement doit d'abord être dénoué ;
 *   * une commande déjà clôturée est laissée telle quelle (opération idempotente).
 *
 * Retour : le nombre de commandes réellement clôturées par cet appel.
 */
CREATE OR REPLACE FUNCTION public.admin_write_off_orders(
  p_order_ids UUID[],
  p_reason    TEXT,
  p_actor     UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reason  TEXT := btrim(COALESCE(p_reason, ''));
  v_count   INTEGER := 0;
BEGIN
  IF p_order_ids IS NULL OR array_length(p_order_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Aucune commande à clôturer.';
  END IF;

  IF length(v_reason) < 10 THEN
    RAISE EXCEPTION 'Motif requis (10 caractères minimum) : la décision doit être explicable.';
  END IF;

  UPDATE public.orders
     SET payment_status  = 'written_off',
         write_off_reason = v_reason,
         write_off_at     = NOW(),
         write_off_by     = p_actor
   WHERE id = ANY (p_order_ids)
     AND payment_status IN ('unpaid', 'declared');

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.admin_write_off_orders(UUID[], TEXT, UUID) IS
  'Clôture des commandes impayées (état written_off) avec motif et acteur. Idempotente.';

GRANT EXECUTE ON FUNCTION public.admin_write_off_orders(UUID[], TEXT, UUID) TO service_role;

-- =============================================================================
-- Contrôle (relecture seule) :
--   SELECT payment_status, count(*) FROM public.orders GROUP BY 1 ORDER BY 1;
--   SELECT id, total_amount, payment_status, write_off_reason, write_off_at
--     FROM public.orders WHERE payment_status = 'written_off';
-- =============================================================================
