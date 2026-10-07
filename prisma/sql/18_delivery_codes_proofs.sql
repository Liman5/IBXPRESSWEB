-- =============================================================================
-- 18 – Livraison : codes à usage unique & preuves (§13, §14, §19)
-- A executer apres 17_delivery_assignment.sql
--
-- Codes : le code en clair n'est JAMAIS stocké. On conserve :
--   - code_hash    : HMAC-SHA256 (vérification, comparaison constante) ;
--   - code_cipher  : AES-256-GCM (affichage au vendeur, qui doit dicter le code)
-- La clé provient de la variable d'environnement serveur DELIVERY_CODE_SECRET.
--
-- Preuves : bucket PRIVÉ, dossier append-only (§19).
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS picked_up_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at  TIMESTAMPTZ;

-- ─── Codes à usage unique (collecte §13, livraison §18) ──────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_codes (
  id           UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id  UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  purpose      TEXT          NOT NULL CHECK (purpose IN ('pickup','delivery')),
  code_hash    TEXT          NOT NULL,
  code_cipher  TEXT          NOT NULL,
  attempts     INTEGER       NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER       NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  issue_count  INTEGER       NOT NULL DEFAULT 1,
  expires_at   TIMESTAMPTZ   NOT NULL,
  consumed_at  TIMESTAMPTZ,
  consumed_by  UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  issued_by    UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  issued_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (delivery_id, purpose)
);

CREATE INDEX IF NOT EXISTS idx_delivery_codes_delivery ON public.delivery_codes (delivery_id, purpose);

DROP TRIGGER IF EXISTS trg_delivery_codes_updated_at ON public.delivery_codes;
CREATE TRIGGER trg_delivery_codes_updated_at
  BEFORE UPDATE ON public.delivery_codes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_codes ENABLE ROW LEVEL SECURITY;

-- Aucun accès direct : ni le livreur, ni l'acheteur, ni le vendeur ne lisent
-- cette table depuis un client. L'administration peut consulter les
-- métadonnées (tentatives) pour le support.
DROP POLICY IF EXISTS "delivery_codes_admin_read" ON public.delivery_codes;
CREATE POLICY "delivery_codes_admin_read"
  ON public.delivery_codes FOR SELECT TO authenticated
  USING (public.is_admin());

-- ─── Preuves de collecte / livraison (§14, §19) ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.delivery_proofs (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  delivery_id    UUID          NOT NULL REFERENCES public.delivery_orders (id) ON DELETE CASCADE,
  kind           TEXT          NOT NULL CHECK (kind IN (
                                 'pickup_photo','packaging_photo','delivery_photo',
                                 'signature','weight','package_number','other')),
  storage_bucket TEXT,
  storage_path   TEXT,
  mime_type      TEXT,
  size_bytes     INTEGER,
  value_text     TEXT,
  captured_by    UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  captured_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  lat            NUMERIC(10,7),
  lng            NUMERIC(10,7),
  accuracy_m     NUMERIC(10,2),
  device_info    TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_proofs_delivery ON public.delivery_proofs (delivery_id, kind);

-- Dossier de preuve immuable (§19) : on n'efface pas une preuve, on en ajoute.
CREATE OR REPLACE FUNCTION public.delivery_proofs_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Dossier de preuve immuable : les preuves ne peuvent pas etre modifiees ni supprimees.';
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_proofs_immutable ON public.delivery_proofs;
CREATE TRIGGER trg_delivery_proofs_immutable
  BEFORE UPDATE OR DELETE ON public.delivery_proofs
  FOR EACH ROW EXECUTE FUNCTION public.delivery_proofs_immutable();

ALTER TABLE public.delivery_proofs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_proofs_read" ON public.delivery_proofs;
CREATE POLICY "delivery_proofs_read"
  ON public.delivery_proofs FOR SELECT TO authenticated
  USING (public.can_read_delivery(delivery_id));

-- AUCUNE policy d'écriture : les preuves sont ajoutées par l'API serveur.

-- =============================================================================
-- 18b – Vérification ATOMIQUE d'un code (§13, §18, §33)
-- =============================================================================
-- Une seule transaction, deux verrous de ligne (mission puis code) :
--  - l'expiration, la consommation et le nombre de tentatives sont vérifiés ;
--  - une tentative erronée est PERSISTÉE (protection contre la force brute) ;
--  - en cas de succès, le code est consommé et la transition est appliquée
--    (avec un éventuel état intermédiaire) puis journalisée.
--
-- Motifs renvoyés : mission_not_found, status_mismatch, code_not_issued,
-- code_already_used, code_expired, too_many_attempts, invalid_code.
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
    UPDATE public.delivery_codes SET attempts = v_attempts WHERE id = v_code.id;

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
  -- ⚠️ `dc.attempts` est OBLIGATOIRE : la fonction déclare une colonne OUT
  -- nommée `attempts` (RETURNS TABLE), donc écrire `attempts = attempts + 1`
  -- fait échouer PostgreSQL avec « column reference "attempts" is ambiguous »
  -- (code 42702) — l'erreur n'apparaît QUE lorsque le code est correct.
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

