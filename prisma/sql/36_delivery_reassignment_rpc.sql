-- =============================================================================
-- 36 – Réattribution d'une mission (§6, §20.5)
-- A executer apres 35_delivery_reassignment.sql
--
-- SCÉNARIO COUVERT
--   PICKUP_PENDING → REASSIGNMENT_REQUIRED → AVAILABLE (waiting_for_driver)
--
-- Le livreur affecté ne peut plus assurer la collecte (indisponible, empêchement,
-- abandon). La mission DOIT repartir dans le pool SANS perdre l'historique :
--   * `delivery_offers` conserve la ligne acceptée, enrichie de la date et du
--     motif de libération (l'ancien livreur reste donc identifiable) ;
--   * `delivery_orders.driver_id` est remis à NULL pour libérer la capacité du
--     livreur (la charge est recalculée par `delivery_refresh_driver_load`) ;
--   * deux événements append-only sont écrits : REASSIGNMENT_REQUIRED puis
--     MISSION_REQUEUED (le journal ne perd jamais la trace de l'échec).
--
-- GARDE-FOUS (revérifiés en base, pas seulement dans l'interface) :
--   * impossible de libérer une mission sans livreur affecté ;
--   * impossible après la collecte (`picked_up`, `in_transit`, … : c'est un
--     RETOUR, pas une réattribution) ;
--   * impossible de libérer une mission qui appartient à un autre livreur ;
--   * la remise à disposition n'est possible que depuis `reassignment_required`.
-- =============================================================================

ALTER TABLE public.delivery_offers
  ADD COLUMN IF NOT EXISTS released_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS release_reason TEXT;

-- ─── Libération d'une affectation par le livreur ─────────────────────────────
CREATE OR REPLACE FUNCTION public.delivery_release_assignment(
  p_delivery_id UUID,
  p_driver_id   UUID,
  p_actor_id    UUID DEFAULT NULL,
  p_reason      TEXT DEFAULT NULL
)
RETURNS public.delivery_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.delivery_orders;
  v_reason   TEXT;
BEGIN
  v_reason := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
  IF v_reason IS NOT NULL THEN
    v_reason := LEFT(v_reason, 500);
  END IF;

  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: mission introuvable.';
  END IF;

  IF v_delivery.driver_id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: aucune affectation à libérer.';
  END IF;

  IF v_delivery.driver_id <> p_driver_id THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: cette mission est affectée à un autre livreur.';
  END IF;

  -- Après la collecte, le colis est entre les mains du livreur : la suite
  -- relève du circuit de RETOUR (§16), jamais d'une réattribution.
  IF v_delivery.status NOT IN (
       'driver_assigned','driver_accepted','driver_en_route_to_pickup',
       'driver_arrived_pickup','pickup_verification'
     ) THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: le colis a déjà été collecté : déclarez un retour ou un incident.';
  END IF;

  -- Historique de l'affectation : la ligne acceptée est conservée et enrichie.
  UPDATE public.delivery_offers
     SET status         = 'cancelled',
         responded_at   = COALESCE(responded_at, NOW()),
         released_at    = NOW(),
         release_reason = v_reason
   WHERE delivery_id = p_delivery_id
     AND driver_id   = p_driver_id
     AND status      = 'accepted';

  -- Le livreur est détaché : sa capacité est immédiatement libérée.
  UPDATE public.delivery_orders
     SET status         = 'reassignment_required',
         driver_id      = NULL,
         seller_driver_id = NULL
   WHERE id = p_delivery_id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, 'REASSIGNMENT_REQUIRED', 'driver', p_actor_id,
    'driver_assigned', 'reassignment_required', 'api',
    jsonb_build_object('reason', v_reason, 'released_driver_id', p_driver_id)
  );

  PERFORM public.delivery_refresh_driver_load(p_driver_id);

  RETURN v_delivery;
END;
$$;

-- ─── Remise à disposition (re-diffusion) ─────────────────────────────────────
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
  -- Type EXACT de `delivery_events.status_from` : déclarer TEXT provoquait
  -- l'erreur 42804 (text → delivery_status_enum) à l'INSERT (cf. migration 48).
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

-- Vérification :
--   select so.id, so.status, so.driver_id, e.event_type, e.created_at
--     from public.delivery_orders so
--     left join public.delivery_events e on e.delivery_id = so.id
--    order by e.created_at desc limit 20;
