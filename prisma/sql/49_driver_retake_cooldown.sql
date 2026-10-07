-- =============================================================================
-- 49 – Reprise d'une mission : délai de 24 h après libération ou refus (§6, §12)
-- A executer apres 48_fix_requeue_status_enum.sql
--
-- REGLE APPLIQUEE
--   Une mission refusée (ou libérée avant la collecte) repart dans le pool : les
--   AUTRES livreurs la voient normalement. En revanche, le livreur qui l'a
--   refusée ou libérée ne peut PLUS la reprendre avant 24 h.
--   La mission reste VISIBLE dans son espace (il comprend ainsi qu'elle existe
--   toujours et qu'un autre livreur peut la prendre) ; c'est l'ACCEPTATION qui
--   est refusée, avec la date de reprise.
--
--   Une mission menée à son terme (livrée) n'est plus `waiting_for_driver` :
--   elle ne s'affiche donc plus pour personne. Ce comportement est inchangé.
--
--   Le délai ne concerne QUE le couple (mission, livreur) : il ne bloque jamais
--   une autre mission, ni un autre livreur sur la même mission.
--
-- SOURCE DE VÉRITÉ
--   La règle est appliquée EN BASE par `delivery_accept_mission` : un appel
--   direct à la RPC ne peut pas la contourner. L'interface ne fait qu'afficher
--   la date limite renvoyée par la base (aucune règle dupliquée en TypeScript).
--
-- HISTORIQUE UTILISÉ (jamais supprimé)
--   `delivery_offers`, ligne du couple (mission, livreur) :
--     * `declined`  → refus explicite du livreur (migration 17) ;
--     * `cancelled` → libération d'une affectation, datée par `released_at`
--                     (migration 36 : « je ne peux plus récupérer le colis »).
--   Aucune colonne nouvelle n'est nécessaire : `released_at` et `responded_at`
--   existent déjà.
--
-- FICHIER IDEMPOTENT : rejouable sans risque (CREATE OR REPLACE uniquement).
-- =============================================================================

-- ─── 49a – Date limite de reprise pour un couple (mission, livreur) ──────────
-- Renvoie l'instant à partir duquel le livreur peut reprendre CETTE mission,
-- ou NULL s'il n'est pas bloqué (jamais refusée/libérée, ou délai écoulé).
-- Le `HAVING` évite tout `CASE` : sans ligne correspondante, ou si la date
-- limite est dépassée, le groupe est filtré et la fonction renvoie NULL.
CREATE OR REPLACE FUNCTION public.delivery_driver_retake_blocked_until(
  p_delivery_id UUID,
  p_driver_id   UUID
)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT MAX(COALESCE(o.released_at, o.responded_at, o.offered_at))
         + INTERVAL '24 hours'
    FROM public.delivery_offers o
   WHERE o.delivery_id = p_delivery_id
     AND o.driver_id   = p_driver_id
     AND o.status IN ('declined', 'cancelled')
  HAVING MAX(COALESCE(o.released_at, o.responded_at, o.offered_at))
         + INTERVAL '24 hours' > NOW();
$$;

-- ─── 49b – Blocages en cours pour une liste de missions (une seule requête) ──
-- L'espace livreur affiche plusieurs missions à la fois : une seule requête
-- suffit, l'interface ne boucle jamais sur les missions.
-- Toutes les colonnes sont préfixées (`o.`) : c'est la protection contre
-- l'ambiguïté de nom entre une colonne de table et une colonne de sortie
-- (erreur 42702 rencontrée en migration 44).
CREATE OR REPLACE FUNCTION public.delivery_driver_retake_blocks(
  p_driver_id    UUID,
  p_delivery_ids UUID[]
)
RETURNS TABLE (delivery_id UUID, blocked_until TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.delivery_id,
         public.delivery_driver_retake_blocked_until(o.delivery_id, p_driver_id)
    FROM public.delivery_offers o
   WHERE o.driver_id   = p_driver_id
     AND o.delivery_id = ANY (COALESCE(p_delivery_ids, ARRAY[]::UUID[]))
     AND o.status IN ('declined', 'cancelled')
     AND public.delivery_driver_retake_blocked_until(o.delivery_id, p_driver_id) IS NOT NULL;
$$;

-- ─── 49c – Acceptation d'une mission AVEC contrôle du délai de reprise ───────
-- Version complète de `public.delivery_accept_mission` (identique à la migration
-- 17) augmentée du contrôle du délai : le refus est renvoyé comme un conflit
-- métier lisible par l'API (préfixe CONFLIT_LIVRAISON, HTTP 409).
--
-- Le code `RETAKE_TOO_SOON|<epoch>` est volontairement machine-lisible : la
-- couche API le reformule en français (« Reprise possible le 26/09/2026 à
-- 14:30 ») — voir app/lib/delivery/missionCooldown.ts. Aucune décision n'est
-- prise ailleurs qu'ici.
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
  v_delivery      public.delivery_orders;
  v_driver        public.delivery_drivers;
  v_level         public.driver_levels;
  v_active        INTEGER;
  v_blocked_until TIMESTAMPTZ;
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

  -- 1 bis. Délai de reprise (migration 49) : le livreur qui a refusé ou libéré
  -- cette mission ne peut pas la reprendre avant 24 h. La mission reste
  -- visible dans son espace : seul le clic « accepter » est refusé, avec la
  -- date à partir de laquelle il pourra réessayer.
  v_blocked_until := public.delivery_driver_retake_blocked_until(p_delivery_id, p_driver_id);
  IF v_blocked_until IS NOT NULL THEN
    RAISE EXCEPTION 'CONFLIT_LIVRAISON: RETAKE_TOO_SOON|%',
      ROUND(EXTRACT(EPOCH FROM v_blocked_until))::BIGINT;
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
-- VÉRIFICATIONS (SQL Editor Supabase)
--
-- 1. Les deux fonctions existent :
--   select proname from pg_proc
--    where proname in ('delivery_driver_retake_blocks','delivery_driver_retake_blocked_until');
--
-- 2. La garde est bien installée dans l'acceptation :
--   select prosrc like '%RETAKE_TOO_SOON%' as garde_installee
--     from pg_proc where proname = 'delivery_accept_mission';
--
-- 3. Blocages en cours d'un livreur sur les missions ouvertes :
--   select b.delivery_id, b.blocked_until
--     from public.delivery_driver_retake_blocks(
--            '<driver_id>'::uuid,
--            (select array_agg(id) from public.delivery_orders where status = 'waiting_for_driver')
--          ) b;
--
-- 4. Contrôle complet sans écriture : POST /api/delivery/driver/missions/<mission_id>/respond
--      { "action": "accept" }  →  HTTP 409 « Reprise possible le JJ/MM/AAAA à HH:MM ».
--    Le script `npx tsx scripts/_verify-retake-cooldown.mts` fait ce contrôle automatiquement.
-- =============================================================================
