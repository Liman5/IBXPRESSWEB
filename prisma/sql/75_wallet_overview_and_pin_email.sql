-- =============================================================================
-- 75 – PORTEFEUILLE : lecture en UN SEUL appel + code e-mail pour le PIN
-- A executer apres 74_wallet_pin.sql
--
-- 1. `wallet_overview()` : le portefeuille ET ses soldes en UNE requete. Avant,
--    l'application faisait deux allers-retours reseau successifs
--    (`wallet_for_user` puis `wallet_summary`) pour chaque portefeuille affiche :
--    c'est ce qui rendait l'ecran lent. Aucun solde n'est stocke : les montants
--    restent CALCULES depuis le registre, exactement comme avant.
--
-- 2. CHANGEMENT DE CODE PIN PAR E-MAIL : un code a 6 chiffres est envoye a
--    l'adresse du compte, hache en base (scrypt, cote serveur), valable 10
--    minutes et limite a 5 essais. Il est exige pour CHANGER ou DESACTIVER le
--    code PIN : un simple code actuel ne suffit plus.
-- =============================================================================

-- ─── 1. Portefeuille + soldes, en une seule requete ──────────────────────────
CREATE OR REPLACE FUNCTION public.wallet_overview(
  p_owner_id UUID,
  p_wallet_type TEXT,
  p_currency TEXT DEFAULT 'XOF'
)
RETURNS TABLE (
  wallet_id  UUID,
  kind       TEXT,
  owner      UUID,
  owner_role TEXT,
  label      TEXT,
  curr       TEXT,
  status     TEXT,
  created_at TIMESTAMPTZ,
  available  NUMERIC,
  pending    NUMERIC,
  on_hold    NUMERIC,
  in_dispute NUMERIC,
  reserved   NUMERIC,
  total      NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.wallets;
BEGIN
  -- Ouvre le portefeuille s'il n'existe pas encore (idempotent).
  v_wallet := public.wallet_for_user(p_owner_id, p_wallet_type, p_currency);

  RETURN QUERY
  SELECT v_wallet.id,
         v_wallet.wallet_type,
         v_wallet.owner_id,
         v_wallet.owner_role,
         v_wallet.label,
         v_wallet.currency,
         v_wallet.status,
         v_wallet.created_at,
         s.available,
         s.pending,
         s.on_hold,
         s.in_dispute,
         s.reserved,
         s.total
    FROM public.wallet_summary(v_wallet.id) s;
END;
$$;

COMMENT ON FUNCTION public.wallet_overview(UUID, TEXT, TEXT) IS
  'Portefeuille + soldes calcules en un seul appel (perf) : remplace wallet_for_user + wallet_summary.';

GRANT EXECUTE ON FUNCTION public.wallet_overview(UUID, TEXT, TEXT) TO service_role;

-- ─── 2. Code e-mail pour changer ou désactiver le PIN ────────────────────────
ALTER TABLE public.wallet_pin_credentials
  ADD COLUMN IF NOT EXISTS email_code_hash       TEXT,
  ADD COLUMN IF NOT EXISTS email_code_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS email_code_attempts   INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_changed_at        TIMESTAMPTZ;

COMMENT ON COLUMN public.wallet_pin_credentials.email_code_hash IS
  'Hachage scrypt du code a 6 chiffres envoye par e-mail (changement/desactivation du PIN). Jamais le code en clair.';

/** Enregistre un nouveau code e-mail (l'ancien est remplacé). */
CREATE OR REPLACE FUNCTION public.wallet_pin_set_email_code(
  p_user_id UUID,
  p_code_hash TEXT,
  p_valid_minutes INTEGER DEFAULT 10
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expires TIMESTAMPTZ;
BEGIN
  IF p_code_hash IS NULL OR btrim(p_code_hash) = '' THEN
    RAISE EXCEPTION 'Hachage de code e-mail invalide.';
  END IF;

  v_expires := NOW() + (GREATEST(COALESCE(p_valid_minutes, 10), 1) || ' minutes')::INTERVAL;

  UPDATE public.wallet_pin_credentials
     SET email_code_hash       = p_code_hash,
         email_code_expires_at = v_expires,
         email_code_attempts   = 0
   WHERE user_id = p_user_id;

  RETURN v_expires;
END;
$$;

/** Efface le code e-mail après usage (un code ne sert qu'une fois). */
CREATE OR REPLACE FUNCTION public.wallet_pin_clear_email_code(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.wallet_pin_credentials
     SET email_code_hash       = NULL,
         email_code_expires_at = NULL,
         email_code_attempts   = 0
   WHERE user_id = p_user_id;
$$;

/**
 * Un essai de code e-mail raté. Renvoie le nombre d'essais restants (0 = plus
 * aucun) : au-delà de 5, le code est invalidé et il faut en demander un autre.
 */
CREATE OR REPLACE FUNCTION public.wallet_pin_email_failed(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max       CONSTANT INTEGER := 5;
  v_attempts  INTEGER;
BEGIN
  SELECT email_code_attempts + 1 INTO v_attempts
    FROM public.wallet_pin_credentials
   WHERE user_id = p_user_id
     FOR UPDATE;

  IF v_attempts IS NULL THEN
    RETURN 0;
  END IF;

  IF v_attempts >= v_max THEN
    UPDATE public.wallet_pin_credentials
       SET email_code_attempts   = 0,
           email_code_hash       = NULL,
           email_code_expires_at = NULL
     WHERE user_id = p_user_id;
    RETURN 0;
  END IF;

  UPDATE public.wallet_pin_credentials
     SET email_code_attempts = v_attempts
   WHERE user_id = p_user_id;

  RETURN v_max - v_attempts;
END;
$$;

/** Marque la date du dernier changement de PIN (journal lisible). */
CREATE OR REPLACE FUNCTION public.wallet_pin_mark_changed(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.wallet_pin_credentials SET pin_changed_at = NOW() WHERE user_id = p_user_id;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_pin_set_email_code(UUID, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_clear_email_code(UUID)            TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_email_failed(UUID)                TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_mark_changed(UUID)                TO service_role;

-- ─── 3. Autoriser le motif « désactivation administrative du PIN » ───────────
-- `risk_events` est le journal des opérations sensibles du portefeuille : la
-- levée d'un code PIN par l'administration doit y figurer, avec son motif. La
-- contrainte est retrouvée puis remplacée (aucun nom supposé).
DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.risk_events'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.risk_events DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.risk_events
  ADD CONSTRAINT risk_events_kind_check
  CHECK (kind IN (
    'withdrawal_new_destination',
    'withdrawal_large',
    'withdrawal_velocity',
    'login_new_device',
    'payout_detail_change',
    'manual_review',
    -- Levée d'un code PIN par un administrateur (sortie de secours, motif obligatoire).
    'pin_disabled_by_admin'
  ));

-- =============================================================================
-- Controle (relecture seule) :
--   SELECT proname FROM pg_proc WHERE proname LIKE 'wallet_pin%' OR proname = 'wallet_overview';
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'wallet_pin_credentials' AND column_name LIKE 'email_code%';
-- =============================================================================
