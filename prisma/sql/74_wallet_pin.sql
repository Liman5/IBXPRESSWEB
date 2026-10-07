-- =============================================================================
-- 74 – CODE PIN DU PORTEFEUILLE (securite volontaire de l'utilisateur)
-- A executer apres 73 (ou apres 72 si vous n'utilisez pas la 73)
--
-- PRINCIPE
--   * le PIN est OPTIONNEL : chacun l'active pour SA securite, quand il le veut ;
--   * une fois active, il est demande a CHAQUE operation qui fait bouger l'argent
--     (retrait, transfert) — pas seulement au-dela d'un montant ;
--   * le PIN n'est JAMAIS stocke en clair : on garde un hachage lent (scrypt) avec
--     un sel unique par utilisateur. Le hachage ne sort jamais de la base.
--
-- ANTI-BRUTE-FORCE (indispensable : un PIN de 4 chiffres, c'est 10 000 essais)
--   5 echecs => verrouillage 15 minutes. Le compteur est incremente EN BASE, dans
--   une fonction atomique : deux tentatives simultanees ne peuvent pas se glisser.
--
-- RLS : AUCUNE policy. Ni lecture ni ecriture depuis un navigateur ou un
--   telephone — meme pas son propre hachage. Tout passe par l'API serveur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.wallet_pin_credentials (
  user_id         UUID        PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  /** Hachage scrypt : `scrypt$<sel base64url>$<hash base64url>`. Jamais le PIN. */
  pin_hash        TEXT        NOT NULL,
  failed_attempts INTEGER     NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  /** Tant que NOW() < locked_until, toute verification est refusee. */
  locked_until    TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_wallet_pin_updated_at ON public.wallet_pin_credentials;
CREATE TRIGGER trg_wallet_pin_updated_at
  BEFORE UPDATE ON public.wallet_pin_credentials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.wallet_pin_credentials ENABLE ROW LEVEL SECURITY;

-- Aucune policy : la table reste invisible pour `authenticated`.
-- (Le service_role, utilise par l'API serveur, n'est pas soumis a la RLS.)

-- ─── Etat du PIN, sans jamais exposer le hachage ─────────────────────────────
CREATE OR REPLACE FUNCTION public.wallet_pin_state(p_user_id UUID)
RETURNS TABLE (
  enabled        BOOLEAN,
  failed_attempts INTEGER,
  locked_until   TIMESTAMPTZ,
  locked         BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT TRUE,
         p.failed_attempts,
         p.locked_until,
         (p.locked_until IS NOT NULL AND p.locked_until > NOW())
    FROM public.wallet_pin_credentials p
   WHERE p.user_id = p_user_id
  UNION ALL
  -- Aucun PIN defini : etat « desactive », jamais une erreur.
  SELECT FALSE, 0, NULL, FALSE
   WHERE NOT EXISTS (SELECT 1 FROM public.wallet_pin_credentials WHERE user_id = p_user_id)
  LIMIT 1;
$$;

-- ─── Definition / changement du PIN (le hachage est calcule par l'API) ───────
CREATE OR REPLACE FUNCTION public.wallet_pin_set(p_user_id UUID, p_pin_hash TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_pin_hash IS NULL OR btrim(p_pin_hash) = '' THEN
    RAISE EXCEPTION 'Hachage de PIN invalide.';
  END IF;

  INSERT INTO public.wallet_pin_credentials (user_id, pin_hash, failed_attempts, locked_until)
  VALUES (p_user_id, p_pin_hash, 0, NULL)
  ON CONFLICT (user_id) DO UPDATE
    SET pin_hash        = EXCLUDED.pin_hash,
        failed_attempts = 0,
        locked_until    = NULL;
END;
$$;

-- ─── Desactivation : on SUPPRIME le hachage ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.wallet_pin_disable(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.wallet_pin_credentials WHERE user_id = p_user_id;
$$;

-- ─── Compteur d'echecs ATOMIQUE (anti-brute-force) ───────────────────────────
/**
 * Renvoie l'etat APRES enregistrement. Verrouille a partir de `p_max_attempts`
 * echecs pour `p_lock_minutes` minutes : un PIN court ne doit pas pouvoir etre
 * devine par une suite d'essais.
 */
CREATE OR REPLACE FUNCTION public.wallet_pin_failed(p_user_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max   CONSTANT INTEGER := 5;
  v_min   CONSTANT INTEGER := 15;
  v_row   public.wallet_pin_credentials;
BEGIN
  SELECT * INTO v_row FROM public.wallet_pin_credentials
   WHERE user_id = p_user_id FOR UPDATE;

  IF v_row.user_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_row.failed_attempts := v_row.failed_attempts + 1;

  IF v_row.failed_attempts >= v_max THEN
    v_row.locked_until := NOW() + (v_min || ' minutes')::INTERVAL;
    v_row.failed_attempts := 0;
  END IF;

  UPDATE public.wallet_pin_credentials
     SET failed_attempts = v_row.failed_attempts,
         locked_until    = v_row.locked_until
   WHERE user_id = p_user_id;

  RETURN v_row.locked_until;
END;
$$;

/** Verification reussie : le compteur repart a zero. */
CREATE OR REPLACE FUNCTION public.wallet_pin_succeeded(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.wallet_pin_credentials
     SET failed_attempts  = 0,
         locked_until     = NULL,
         last_verified_at = NOW()
   WHERE user_id = p_user_id;
$$;

GRANT EXECUTE ON FUNCTION public.wallet_pin_state(UUID)          TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_set(UUID, TEXT)      TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_disable(UUID)        TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_failed(UUID)         TO service_role;
GRANT EXECUTE ON FUNCTION public.wallet_pin_succeeded(UUID)      TO service_role;

-- =============================================================================
-- Controle (relecture seule) :
--   SELECT proname FROM pg_proc WHERE proname LIKE 'wallet_pin%';
--   SELECT relrowsecurity FROM pg_class WHERE relname = 'wallet_pin_credentials'; -- doit etre true
--   SELECT COUNT(*) FROM pg_policies
--    WHERE tablename = 'wallet_pin_credentials';  -- doit valoir 0 (aucun acces client)
-- =============================================================================
