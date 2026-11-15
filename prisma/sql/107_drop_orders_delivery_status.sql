-- ═══════════════════════════════════════════════════════════════════════════════
-- IBXpress – NETTOYAGE : colonne morte `orders.delivery_status` (migration 107)
--
-- POURQUOI : la colonne a été ajoutée par la migration 58 en prévision d'un état
-- de livraison stocké sur la commande. Elle n'a JAMAIS été écrite (mesuré :
-- 0 / 17 commandes remplies) et JAMAIS lue par le code : l'état réel de la
-- livraison vit dans `delivery_orders.status`, et l'état de la commande est
-- recalculé par le trigger `refresh_order_status`.
--
-- Deux sources de vérité pour la même information = risque de divergence.
-- On supprime donc la colonne inutilisée, pas la vérité métier.
--
-- SÉCURITÉ : la suppression n'a lieu QUE si la colonne est vide. Si une valeur
-- non nulle existe (donnée créée par un ancien script), la migration NE FAIT RIEN
-- et affiche un avis : on ne détruit jamais une donnée qu'on n'a pas comprise.
--
-- Idempotente : réexécutable sans effet.
-- ═══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  v_exists   BOOLEAN;
  v_non_null BIGINT;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name   = 'orders'
       AND column_name  = 'delivery_status'
  ) INTO v_exists;

  IF NOT v_exists THEN
    RAISE NOTICE 'orders.delivery_status : déjà absente — rien à faire.';
    RETURN;
  END IF;

  EXECUTE 'SELECT COUNT(*) FROM public.orders WHERE delivery_status IS NOT NULL' INTO v_non_null;

  IF v_non_null > 0 THEN
    RAISE NOTICE
      'orders.delivery_status : % valeur(s) non nulle(s) — colonne CONSERVÉE. Vérifiez ces lignes avant toute suppression manuelle.',
      v_non_null;
    RETURN;
  END IF;

  ALTER TABLE public.orders DROP COLUMN delivery_status;
  RAISE NOTICE 'orders.delivery_status : colonne vide supprimée.';
END $$;

-- ─── Vérification (lecture seule) ────────────────────────────────────────────
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'orders'
--      AND column_name = 'delivery_status';
-- Attendu : 0 ligne.
--
-- NOTE sur `delivery_mode_enum.contact_seller` : cette valeur reste dans le TYPE
-- (PostgreSQL ne sait pas retirer une valeur d'enum sans recréer le type, ce qui
-- toucherait la contrainte de `order_deliveries`). Le code ne l'écrit plus
-- (E2 : un devis n'est pas un mode d'expédition) ; elle ne sert qu'à relire
-- d'anciennes lignes. Aucune action requise, aucun risque.
