-- =============================================================================
-- 17 – Livraison : attribution & acceptation atomique d'une mission (§11, §12)
-- A executer apres 16_delivery_missions.sql
--
-- Modèle retenu : la mission est proposée à tous les livreurs ÉLIGIBLES
-- (« broadcast ») ; le premier qui accepte l'emporte. L'atomicité est garantie
-- par un verrou de ligne (SELECT ... FOR UPDATE) : deux livreurs ne peuvent
-- jamais obtenir la même mission (§33 : protection contre les doubles
-- acceptations).
--
-- Toutes les vérifications sont refaites EN BASE au moment de l'acceptation :
-- approbation du livreur, disponibilité, capacité (niveau + missions en cours),
-- valeur et poids du colis. Le serveur applicatif ne fait pas foi.
-- =============================================================================

-- ─── Historique des propositions faites aux livreurs (§10, §12) ──────────────
CREATE TABLE IF NOT EXISTS public.delivery_offers (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id    UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  driver_id      UUID          NOT NULL REFERENCES public.delivery_drivers (id) ON DELETE CASCADE,
  status         TEXT          NOT NULL DEFAULT 'offered'
                               CHECK (status IN ('offered','accepted','declined','expired','cancelled')),
  offered_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  responded_at   TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  distance_km    NUMERIC(10,2),
  payout_amount  NUMERIC(14,2),
  decline_reason TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (delivery_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_offers_delivery ON public.delivery_offers (delivery_id);
CREATE INDEX IF NOT EXISTS idx_delivery_offers_driver   ON public.delivery_offers (driver_id, status);
CREATE INDEX IF NOT EXISTS idx_delivery_offers_status   ON public.delivery_offers (status);

ALTER TABLE public.delivery_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_offers_read_own" ON public.delivery_offers;
CREATE POLICY "delivery_offers_read_own"
  ON public.delivery_offers FOR SELECT TO authenticated
  USING (
    driver_id IN (SELECT d.id FROM public.delivery_drivers d WHERE d.user_id = auth.uid())
    OR public.can_read_delivery(delivery_id)
  );

-- AUCUNE policy d'écriture : les propositions sont écrites par l'API serveur.

-- =============================================================================
-- 17b – Acceptation ATOMIQUE d'une mission (§11, §12, §33)
-- =============================================================================
-- Les échecs métier lèvent une exception préfixée par 'CONFLIT_LIVRAISON:',
-- que l'API traduit en réponse HTTP 409 avec un message lisible.
--
-- ⚠️ La version EN VIGUEUR de cette fonction est redéfinie par
-- `prisma/sql/49_driver_retake_cooldown.sql` (délai de reprise de 24 h après un
-- refus ou une libération, §6/§20.5). Ce fichier reste la base de référence :
-- une installation neuve exécute les fichiers dans l'ordre, 49 compris.

-- ⚠️ La version EN VIGUEUR de `delivery_accept_mission` est celle de la
-- migration 49 (`prisma/sql/49_driver_retake_cooldown.sql`) : elle ajoute le
-- délai de reprise de 24 h après un refus ou une libération (§6/§20.5).
-- Rejouer ce fichier 17 seul retirerait cette garde.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_accept_mission(
  p_delivery_id UUID,
  p_driver_id   UUID
)
RETURNS SETOF public.delivery_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.delivery_orders;
  v_driver   public.delivery_drivers;
  v_level    public.driver_levels;
  v_active   INTEGER;
BEGIN
  -- 1. Verrou de ligne : sérialise deux acceptations simultanées.
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Mission introuvable.';
  END IF;
  IF v_delivery.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Un livreur a deja ete attribue a cette mission.';
  END IF;
  IF v_delivery.status <> 'waiting_for_driver' THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Cette mission n''est plus disponible (statut : %).',
      v_delivery.status;
  END IF;

  -- 2. Le livreur doit exister, être approuvé et disponible (§8).
  SELECT * INTO v_driver
    FROM public.delivery_drivers
   WHERE id = p_driver_id
     FOR UPDATE;

  IF v_driver.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Livreur introuvable.';
  END IF;
  IF v_driver.status <> 'approved' THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Votre compte livreur n''est pas approuve.';
  END IF;
  IF NOT v_driver.is_available THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Vous etes marque indisponible.';
  END IF;

  -- 3. Capacité du niveau (§9), recalculée depuis la base (§33).
  SELECT * INTO v_level FROM public.driver_levels WHERE level = v_driver.level;
  IF v_level.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Niveau de livreur inconnu.';
  END IF;

  SELECT count(*) INTO v_active
    FROM public.delivery_orders
   WHERE driver_id = v_driver.id
     AND status IN ('driver_assigned','driver_accepted','driver_en_route_to_pickup',
                    'driver_arrived_pickup','pickup_verification','picked_up','in_transit',
                    'driver_arrived_delivery','delivery_verification');

  IF v_active >= v_level.max_active_deliveries THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Nombre maximum de missions simultanees atteint.';
  END IF;

  IF v_delivery.parcel_value > v_level.max_parcel_value THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: La valeur declaree du colis depasse votre niveau.';
  END IF;

  IF v_level.max_weight_kg IS NOT NULL
     AND v_delivery.parcel_weight_kg IS NOT NULL
     AND v_delivery.parcel_weight_kg > v_level.max_weight_kg THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Le poids du colis depasse votre niveau.';
  END IF;

  -- 4. Attribution puis acceptation, dans la MEME transaction (§17).
  UPDATE public.delivery_orders
     SET driver_id   = v_driver.id,
         status      = 'driver_assigned',
         assigned_at = NOW()
   WHERE id = v_delivery.id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, 'DRIVER_ASSIGNED', 'driver', v_driver.user_id,
    'waiting_for_driver', 'driver_assigned', 'api',
    jsonb_build_object('driverId', v_driver.id, 'assignMode', 'self', 'level', v_driver.level)
  );

  UPDATE public.delivery_orders
     SET status = 'driver_accepted'
   WHERE id = v_delivery.id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, 'DRIVER_ACCEPTED', 'driver', v_driver.user_id,
    'driver_assigned', 'driver_accepted', 'api',
    jsonb_build_object(
      'driverId', v_driver.id,
      'level', v_driver.level,
      'driverAmount', v_delivery.driver_amount
    )
  );

  -- 5. Trace de la proposition (§10 : taux d'acceptation).
  INSERT INTO public.delivery_offers (delivery_id, driver_id, status, offered_at, responded_at, payout_amount)
  VALUES (v_delivery.id, v_driver.id, 'accepted', NOW(), NOW(), v_delivery.driver_amount)
  ON CONFLICT (delivery_id, driver_id)
  DO UPDATE SET status = 'accepted', responded_at = NOW(), payout_amount = EXCLUDED.payout_amount;

  -- 6. Recalcul du compteur de charge du livreur (dénormalisation fiabilisée).
  PERFORM public.delivery_refresh_driver_load(v_driver.id);

  RETURN NEXT v_delivery;
END;
$$;

-- =============================================================================
-- 17c – Maintenance de la charge du livreur (§9)
-- =============================================================================
-- Recalcule `active_deliveries` à partir des missions réellement en cours :
-- la valeur est donc toujours exacte, même après une annulation ou un retour
-- (les phases suivantes appellent la même fonction).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_refresh_driver_load(p_driver_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.delivery_drivers d
     SET active_deliveries = (
       SELECT count(*)
         FROM public.delivery_orders o
        WHERE o.driver_id = p_driver_id
          AND o.status IN ('driver_assigned','driver_accepted','driver_en_route_to_pickup',
                           'driver_arrived_pickup','pickup_verification','picked_up',
                           'in_transit','driver_arrived_delivery','delivery_verification')
     )
   WHERE d.id = p_driver_id;
END;
$$;

-- =============================================================================
-- 17d – Refus d'une mission par un livreur (§12)
-- =============================================================================
-- Le refus est enregistré (taux d'acceptation, §10). Si la mission avait déjà
-- été attribuée à ce livreur, elle repart en recherche de livreur (§17).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_decline_mission(
  p_delivery_id UUID,
  p_driver_id   UUID,
  p_reason      TEXT DEFAULT NULL
)
RETURNS SETOF public.delivery_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.delivery_orders;
  v_user_id  UUID;
BEGIN
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Mission introuvable.';
  END IF;
  IF v_delivery.status NOT IN ('waiting_for_driver','driver_assigned') THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Cette mission ne peut plus etre refusee (statut : %).',
      v_delivery.status;
  END IF;
  IF v_delivery.driver_id IS NOT NULL AND v_delivery.driver_id <> p_driver_id THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: Cette mission est attribuee a un autre livreur.';
  END IF;

  SELECT user_id INTO v_user_id FROM public.delivery_drivers WHERE id = p_driver_id;

  INSERT INTO public.delivery_offers (delivery_id, driver_id, status, offered_at, responded_at, decline_reason)
  VALUES (v_delivery.id, p_driver_id, 'declined', NOW(), NOW(), p_reason)
  ON CONFLICT (delivery_id, driver_id)
  DO UPDATE SET status         = 'declined',
                responded_at   = NOW(),
                decline_reason = EXCLUDED.decline_reason;

  -- Mission déjà attribuée à ce livreur : retour en recherche (§17).
  IF v_delivery.driver_id = p_driver_id THEN
    UPDATE public.delivery_orders
       SET driver_id = NULL,
           status    = 'waiting_for_driver'
     WHERE id = v_delivery.id
    RETURNING * INTO v_delivery;

    INSERT INTO public.delivery_events (
      delivery_id, order_id, event_type, actor_type, actor_id,
      status_from, status_to, source, metadata
    ) VALUES (
      v_delivery.id, v_delivery.order_id, 'STATUS_CHANGED', 'driver', v_user_id,
      'driver_assigned', 'waiting_for_driver', 'api',
      jsonb_build_object('reason', COALESCE(p_reason, 'Mission refusee par le livreur'))
    );

    PERFORM public.delivery_refresh_driver_load(p_driver_id);
  END IF;

  RETURN NEXT v_delivery;
END;
$$;

