-- =============================================================================
-- 48 – CORRECTIF BLOQUANT : remise à disposition d'une mission (42804)
-- A executer apres 47_promo_code_checkout.sql
--
-- SYMPTÔME OBSERVÉ (production) :
--   Le livreur libère une mission déjà acceptée (« Je ne peux plus assurer la
--   collecte »). L'interface répond correctement, mais la mission disparaît de
--   la liste de TOUS les livreurs : elle reste bloquée en `reassignment_required`
--   et plus personne ne peut la reprendre, alors qu'une commande est en cours.
--
-- CAUSE EXACTE (reproduite en base) :
--   `delivery_release_assignment` réussit (REASSIGNMENT_REQUIRED écrit, livreur
--   détaché), puis le service enchaîne `delivery_requeue_mission`. Celle-ci
--   déclarait :
--       v_from TEXT;
--   et insérait cette variable dans `delivery_events.status_from`, colonne de
--   type `delivery_status_enum` :
--       INSERT INTO public.delivery_events (… status_from, status_to …)
--       VALUES (…, v_from, 'waiting_for_driver', …);
--   PostgreSQL refuse la conversion implicite text → enum :
--       ERROR 42804 : column "status_from" is of type delivery_status_enum
--                     but expression is of type text
--   La transaction de requeue est annulée :
--     * aucun événement `MISSION_REQUEUED` n'est écrit (trou visible dans le
--       journal des missions, cf. `delivery_events`) ;
--     * le statut n'est jamais remis à `waiting_for_driver` ;
--     * plus aucun livreur ne voit la mission (l'espace livreur ne liste que
--       `waiting_for_driver` et ses propres missions actives).
--   Le service appelant ne journalisait qu'un `console.error` : la panne était
--   donc totalement silencieuse pour l'utilisateur.
--
-- CORRECTIF :
--   1. la variable est déclarée avec le type exact de la colonne
--      (`public.delivery_status_enum`) — aucune conversion nécessaire ;
--   2. `app/lib/delivery/driverMissionService.ts` remonte désormais l'échec
--      (champ `requeueWarning`) et l'interface livreur l'affiche : un échec de
--      re-diffusion ne peut plus passer inaperçu.
--
-- `prisma/sql/36_delivery_reassignment_rpc.sql` est corrigé à la source pour les
-- nouvelles installations ; ce fichier 48 met à jour les bases existantes.
--
-- La migration est IDEMPOTENTE (CREATE OR REPLACE FUNCTION).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_requeue_mission(
  p_delivery_id UUID,
  p_actor_id    UUID DEFAULT NULL,
  p_actor_type  TEXT DEFAULT 'system'
)
RETURNS public.delivery_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.delivery_orders;
  -- ⚠️ Type EXACT de `delivery_events.status_from`. Ne JAMAIS déclarer TEXT ici :
  -- l'INSERT échoue alors en 42804 et la mission reste bloquée sans livreur.
  v_from     public.delivery_status_enum;
BEGIN
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: mission introuvable.';
  END IF;

  IF v_delivery.status <> 'reassignment_required' THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: seule une mission en réattribution peut être remise à disposition.';
  END IF;

  v_from := v_delivery.status;

  UPDATE public.delivery_orders
     SET status = 'waiting_for_driver'
   WHERE id = p_delivery_id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, 'MISSION_REQUEUED',
    CASE WHEN p_actor_type IN ('buyer','seller','driver','admin','system') THEN p_actor_type ELSE 'system' END,
    p_actor_id, v_from, 'waiting_for_driver', 'api', '{}'::jsonb
  );

  RETURN v_delivery;
END;
$$;

-- ─── Réparation : missions bloquées par l'ancien bug ─────────────────────────
-- Les missions déjà coincées en `reassignment_required` par l'ANCIENNE fonction
-- restent invisibles des livreurs. Après avoir exécuté ce fichier, lancez :
--   npx tsx scripts/_requeue-stuck-missions.mts
-- (ou exécutez la requête ci-dessous, une seule fois, si vous préférez le SQL.)
--
--   SELECT public.delivery_requeue_mission(id, NULL, 'system')
--     FROM public.delivery_orders
--    WHERE status = 'reassignment_required';
