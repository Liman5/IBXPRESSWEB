BEGIN;
-- Retours réseau pris en charge après collecte. Les retours historiques et de médiation ne sont pas modifiés.
ALTER TABLE public.delivery_returns ADD COLUMN IF NOT EXISTS managed_return boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.delivery_managed_return(
  p_mission uuid, p_return uuid, p_actor uuid, p_action text, p_reason text, p_notes text
) RETURNS public.delivery_returns
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE
  m public.delivery_orders;
  r public.delivery_returns;
  shop_user uuid;
  courier_user uuid;
  next_status public.delivery_status_enum;
  actor_kind text;
BEGIN
  SELECT * INTO m FROM public.delivery_orders WHERE id=p_mission FOR UPDATE;
  IF NOT FOUND OR p_actor IS NULL THEN RAISE EXCEPTION 'RETURN_FORBIDDEN'; END IF;
  SELECT user_id INTO shop_user FROM public.seller_profiles WHERE id=m.seller_id;
  SELECT user_id INTO courier_user FROM public.delivery_drivers WHERE id=m.driver_id;

  IF p_action IN ('create','adopt') THEN
    -- La route serveur applique cases.manage ; la base exige aussi un administrateur actif.
    IF NOT EXISTS(SELECT FROM public.admins WHERE user_id=p_actor AND is_active) THEN
      RAISE EXCEPTION 'RETURN_FORBIDDEN';
    END IF;
    IF EXISTS(SELECT FROM public.delivery_returns WHERE delivery_id=m.id AND status <> 'cancelled'
                 AND (p_return IS NULL OR id<>p_return)) THEN
      RAISE EXCEPTION 'RETURN_ALREADY_EXISTS';
    END IF;
    IF m.mode::text <> 'ibxpress_driver' OR m.picked_up_at IS NULL OR courier_user IS NULL
       OR shop_user IS NULL OR shop_user=courier_user
       OR m.status::text NOT IN ('picked_up','in_transit','driver_arrived_delivery','delivery_verification','incident','failed') THEN
      RAISE EXCEPTION 'RETURN_NOT_ELIGIBLE';
    END IF;
    actor_kind := 'admin';
    next_status := 'return_assigned';
    IF p_action='create' THEN
      INSERT INTO public.delivery_returns(delivery_id, status, reason, notes, currency, driver_id, created_by, managed_return)
      VALUES(m.id,next_status::text,p_reason,p_notes,m.currency,m.driver_id,p_actor,true) RETURNING * INTO r;
    ELSE
      UPDATE public.delivery_returns SET managed_return=true, driver_id=m.driver_id, status=next_status::text
      WHERE id=p_return AND delivery_id=m.id AND NOT managed_return AND seller_driver_id IS NULL
        AND status IN ('return_required','return_assigned') AND (driver_id IS NULL OR driver_id=m.driver_id)
        AND NOT EXISTS(SELECT FROM public.trust_transit WHERE return_id=p_return)
      RETURNING * INTO r;
      IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_ELIGIBLE'; END IF;
    END IF;
  ELSE
    SELECT * INTO r FROM public.delivery_returns WHERE id=p_return AND delivery_id=m.id AND managed_return FOR UPDATE;
    IF NOT FOUND OR r.driver_id IS NULL OR r.driver_id IS DISTINCT FROM m.driver_id
       OR courier_user IS NULL OR shop_user IS NULL OR shop_user=courier_user THEN
      RAISE EXCEPTION 'RETURN_FORBIDDEN';
    END IF;
    IF p_action IN ('confirm_custody','start_return') THEN
      IF p_actor IS DISTINCT FROM courier_user THEN RAISE EXCEPTION 'RETURN_FORBIDDEN'; END IF;
      actor_kind := 'driver';
      IF p_action='confirm_custody' AND r.status='return_assigned' THEN next_status:='return_pickup';
      ELSIF p_action='start_return' AND r.status='return_pickup' THEN next_status:='return_in_transit';
      ELSE RAISE EXCEPTION 'RETURN_STATE_CHANGED'; END IF;
    ELSIF p_action='confirm_received' THEN
      IF p_actor IS DISTINCT FROM shop_user THEN RAISE EXCEPTION 'RETURN_FORBIDDEN'; END IF;
      actor_kind := 'seller';
      IF r.status<>'return_in_transit' THEN RAISE EXCEPTION 'RETURN_STATE_CHANGED'; END IF;
      next_status:='returned_to_seller';
    ELSE
      RAISE EXCEPTION 'RETURN_STATE_CHANGED';
    END IF;
    IF m.status::text<>r.status THEN RAISE EXCEPTION 'RETURN_STATE_CHANGED'; END IF;
    UPDATE public.delivery_returns SET status=next_status::text,
      closed_at=CASE WHEN next_status='returned_to_seller' THEN clock_timestamp() ELSE NULL END
    WHERE id=r.id RETURNING * INTO r;
  END IF;

  UPDATE public.delivery_orders SET status=next_status WHERE id=m.id;
  INSERT INTO public.delivery_events(delivery_id,order_id,event_type,actor_type,actor_id,status_from,status_to,source,metadata)
  VALUES(m.id,m.order_id,upper(next_status::text),actor_kind,p_actor,m.status,next_status,'api',jsonb_build_object('returnId',r.id,'action',p_action));
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.delivery_managed_return(uuid,uuid,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_managed_return(uuid,uuid,uuid,text,text,text) TO service_role;
COMMIT;
