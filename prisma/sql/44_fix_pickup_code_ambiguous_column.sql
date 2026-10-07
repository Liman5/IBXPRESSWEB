-- =============================================================================
-- 44 – CORRECTIF BLOQUANT : validation du code de collecte/livraison (42702)
-- A executer apres 43_fix_orders_rls_recursion.sql
--
-- SYMPTÔME OBSERVÉ (production) :
--   Le livreur saisit le code dicté par le vendeur (« Valider la collecte ») et
--   l'application répond 500 :
--     POST /api/delivery/driver/missions/{id}/pickup-code → 500 Internal Server Error
--   La mission reste bloquée en `driver_arrived_pickup`, la colonne `attempts`
--   du code n'est pas incrémentée (aucune trace d'échec), et le code n'est
--   JAMAIS consommé.
--
-- CAUSE EXACTE (reproduite en base) :
--   La fonction `delivery_verify_code` déclare
--       RETURNS TABLE (ok BOOLEAN, reason TEXT, attempts INTEGER, mission …)
--   Or, dans la branche « code CORRECT », elle écrivait :
--       UPDATE public.delivery_codes SET … attempts = attempts + 1 …
--   `attempts` désigne alors à la fois la COLONNE et le PARAMÈTRE DE SORTIE :
--   PostgreSQL refuse → code 42702 « column reference "attempts" is ambiguous ».
--   La transaction est annulée : l'API traduit l'erreur en HTTP 500.
--   Le chemin « code erroné » fonctionnait (il utilise la variable `v_attempts`),
--   ce qui explique que l'anomalie n'apparaissait qu'avec le BON code — et
--   touchait aussi la confirmation de livraison au client (même fonction).
--
-- CORRECTIF : la table est aliasée (`dc`) et la colonne est qualifiée
-- (`dc.attempts`). Aucun changement de comportement métier.
-- `prisma/sql/18_delivery_codes_proofs.sql` est corrigé à la source pour les
-- nouvelles installations ; ce fichier 44 met à jour les bases existantes.
--
-- La migration est IDEMPOTENTE (CREATE OR REPLACE FUNCTION).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_verify_code(
  p_delivery_id         UUID,
  p_purpose             TEXT,
  p_submitted_hash      TEXT,
  p_expected_status     public.delivery_status_enum,
  p_new_status          public.delivery_status_enum,
  p_event_type          TEXT,
  p_intermediate_status public.delivery_status_enum DEFAULT NULL,
  p_intermediate_event  TEXT DEFAULT NULL,
  p_actor_type          TEXT DEFAULT 'driver',
  p_actor_id            UUID DEFAULT NULL,
  p_metadata            JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (ok BOOLEAN, reason TEXT, attempts INTEGER, mission public.delivery_orders)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery  public.delivery_orders;
  v_code      public.delivery_codes;
  v_attempts  INTEGER;
  v_failed_ev TEXT;
BEGIN
  -- 1. Verrou sur la mission : sérialise les tentatives concurrentes.
  SELECT * INTO v_delivery
    FROM public.delivery_orders
   WHERE id = p_delivery_id
     FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RETURN QUERY SELECT FALSE, 'mission_not_found'::TEXT, 0, NULL::public.delivery_orders;
    RETURN;
  END IF;

  IF v_delivery.status <> p_expected_status THEN
    RETURN QUERY SELECT FALSE, 'status_mismatch'::TEXT, 0, v_delivery;
    RETURN;
  END IF;

  -- 2. Verrou sur le code.
  SELECT * INTO v_code
    FROM public.delivery_codes
   WHERE delivery_id = p_delivery_id
     AND purpose = p_purpose
     FOR UPDATE;

  IF v_code.id IS NULL THEN
    RETURN QUERY SELECT FALSE, 'code_not_issued'::TEXT, 0, v_delivery;
    RETURN;
  END IF;

  IF v_code.consumed_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, 'code_already_used'::TEXT, v_code.attempts, v_delivery;
    RETURN;
  END IF;

  IF v_code.expires_at < NOW() THEN
    RETURN QUERY SELECT FALSE, 'code_expired'::TEXT, v_code.attempts, v_delivery;
    RETURN;
  END IF;

  IF v_code.attempts >= v_code.max_attempts THEN
    RETURN QUERY SELECT FALSE, 'too_many_attempts'::TEXT, v_code.attempts, v_delivery;
    RETURN;
  END IF;

  -- 3. Code erroné : la tentative est enregistrée et journalisée.
  IF v_code.code_hash <> p_submitted_hash THEN
    v_attempts := v_code.attempts + 1;
    UPDATE public.delivery_codes AS dc SET attempts = v_attempts WHERE dc.id = v_code.id;

    v_failed_ev := CASE p_purpose
                     WHEN 'pickup' THEN 'PICKUP_CODE_FAILED'
                     ELSE 'DELIVERY_CODE_FAILED'
                   END;

    INSERT INTO public.delivery_events (
      delivery_id, order_id, event_type, actor_type, actor_id,
      status_from, status_to, source, metadata
    ) VALUES (
      v_delivery.id, v_delivery.order_id, v_failed_ev, p_actor_type, p_actor_id,
      v_delivery.status, v_delivery.status, 'api',
      jsonb_build_object('purpose', p_purpose, 'attempts', v_attempts, 'maxAttempts', v_code.max_attempts)
    );

    RETURN QUERY SELECT FALSE, 'invalid_code'::TEXT, v_attempts, v_delivery;
    RETURN;
  END IF;

  -- 4. Code valide : état intermédiaire éventuel, puis état final.
  IF p_intermediate_status IS NOT NULL THEN
    UPDATE public.delivery_orders
       SET status = p_intermediate_status
     WHERE id = v_delivery.id
    RETURNING * INTO v_delivery;

    INSERT INTO public.delivery_events (
      delivery_id, order_id, event_type, actor_type, actor_id,
      status_from, status_to, source, metadata
    ) VALUES (
      v_delivery.id, v_delivery.order_id, COALESCE(p_intermediate_event, 'STATUS_CHANGED'),
      p_actor_type, p_actor_id, p_expected_status, p_intermediate_status, 'api',
      jsonb_build_object('purpose', p_purpose)
    );
  END IF;

  UPDATE public.delivery_orders
     SET status        = p_new_status,
         picked_up_at  = CASE WHEN p_new_status = 'picked_up' THEN NOW() ELSE picked_up_at END,
         delivered_at  = CASE WHEN p_new_status = 'delivered' THEN NOW() ELSE delivered_at END
   WHERE id = v_delivery.id
  RETURNING * INTO v_delivery;

  INSERT INTO public.delivery_events (
    delivery_id, order_id, event_type, actor_type, actor_id,
    status_from, status_to, source, metadata
  ) VALUES (
    v_delivery.id, v_delivery.order_id, p_event_type, p_actor_type, p_actor_id,
    COALESCE(p_intermediate_status, p_expected_status), p_new_status, 'api',
    COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object('purpose', p_purpose)
  );

  -- 5. Consommation du code (usage unique).
  -- ⚠️ `dc.attempts` est OBLIGATOIRE : `attempts` est aussi une colonne OUT de
  -- cette fonction (RETURNS TABLE), l'écriture non qualifiée est ambiguë (42702).
  UPDATE public.delivery_codes AS dc
     SET consumed_at = NOW(),
         consumed_by = p_actor_id,
         attempts    = dc.attempts + 1
   WHERE dc.id = v_code.id;

  IF v_delivery.driver_id IS NOT NULL THEN
    PERFORM public.delivery_refresh_driver_load(v_delivery.driver_id);
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT, v_code.attempts + 1, v_delivery;
END;
$$;

-- Vérification manuelle après application :
--   npx tsx scripts/_verify-pickup-fix.mts <missionId>
--   (rejoue la validation d'un code valide sur une mission `driver_arrived_pickup`)
-- =============================================================================
