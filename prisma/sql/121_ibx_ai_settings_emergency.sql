-- =============================================================================
-- 121 – IBX AI : RÉGLAGES SERVEUR ET COUPURE D'URGENCE (dynamique)
-- =============================================================================
-- OBJECTIF
--   Permettre à l'administration de COUPER IBX AI sans redéploiement :
--     * `is_enabled`      : coupe générale (nouvelles demandes refusées) ;
--     * `vision_enabled`  : analyse d'images ;
--     * `write_enabled`   : exécution des actions approuvées ;
--     * `image_enabled`   : atelier image (réservé à une phase ultérieure).
--
--   Ces réglages sont lus CÔTÉ SERVEUR à chaque requête (cache court) : la
--   décision ne dépend jamais d'un bouton masqué dans le navigateur.
--
-- SÉCURITÉ
--   * lecture autorisée aux comptes connectés (l'interface doit pouvoir dire
--     « IBX AI est momentanément indisponible ») ;
--   * AUCUNE écriture client : seul le service role écrit (après vérification de
--     la permission `ai.manage` / `ai.settings` dans la route).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ibx_ai_settings (
  -- Ligne unique (singleton) : id = 1.
  id              INTEGER       PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled      BOOLEAN       NOT NULL DEFAULT TRUE,
  vision_enabled  BOOLEAN       NOT NULL DEFAULT TRUE,
  write_enabled   BOOLEAN       NOT NULL DEFAULT TRUE,
  image_enabled   BOOLEAN       NOT NULL DEFAULT FALSE,
  -- Budget indicatif (information d'administration ; le budget réel reste dans ai_settings).
  daily_budget_usd NUMERIC(10, 2),
  note            TEXT,
  updated_by      UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ibx_ai_settings_updated_at ON public.ibx_ai_settings;
CREATE TRIGGER trg_ibx_ai_settings_updated_at
  BEFORE UPDATE ON public.ibx_ai_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.ibx_ai_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.ibx_ai_settings IS
  'Réglages serveur IBX AI : coupure générale, vision, écritures, image. Lues à chaque requête côté serveur (aucune confiance au navigateur).';

ALTER TABLE public.ibx_ai_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ibx_ai_settings_read" ON public.ibx_ai_settings;
CREATE POLICY "ibx_ai_settings_read"
  ON public.ibx_ai_settings FOR SELECT TO authenticated
  USING (TRUE);

-- Aucune policy d'écriture : seul le service role modifie ces réglages.

DO $$
DECLARE
  v_rows INTEGER;
  v_policies INTEGER;
BEGIN
  SELECT count(*) INTO v_rows FROM public.ibx_ai_settings;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 121 ECHEC : % ligne(s) de réglages au lieu de 1.', v_rows;
  END IF;

  SELECT count(*) INTO v_policies
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'ibx_ai_settings';
  IF v_policies <> 1 THEN
    RAISE EXCEPTION 'CONTROLE 121 ECHEC : % politique(s) au lieu de 1 (lecture seule).', v_policies;
  END IF;

  RAISE NOTICE 'CONTROLE 121 OK : réglages IBX AI en place (coupure d''urgence disponible).';
END;
$$;
