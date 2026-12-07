-- =============================================================================
-- 137 – PAGE INTERNATIONALE : apparence et bannières administrables
--
-- OBJECTIF : le dégradé (couleurs) et les bannières de l'onglet INTERNATIONAL
-- doivent se régler depuis l'administration, sans redéploiement.
--
--   · une seule ligne (« id = 'international' ») porte le thème ;
--   · `hero` : la GRANDE bannière (image + textes). Son bord se fond dans le
--     dégradé côté application (aucun cadre visible) ;
--   · `strips` : les petites bannières défilantes, dans l'ordre du tableau JSON.
--
-- POURQUOI DU JSONB ICI : la structure d'une bannière d'accueil est propre à cet
-- écran (dégradé de fond, 2 lignes de texte, lien). La stocker telle quelle évite
-- de détourner le système de bannières général et permet d'ajouter/supprimer une
-- vignette sans migration.
--
-- IDEMPOTENTE : peut être relancée sans dégât.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.international_settings (
  id              TEXT        PRIMARY KEY DEFAULT 'international',
  -- Dégradé du haut d'écran (3 teintes, du plus haut au plus bas).
  gradient_start  TEXT        NOT NULL DEFAULT '#F7C7C7',
  gradient_middle TEXT        NOT NULL DEFAULT '#FBDDDD',
  gradient_end    TEXT        NOT NULL DEFAULT '#FFFFFF',
  -- Grande bannière (bords fondus dans le dégradé). `null` = masquée.
  hero            JSONB,
  -- Petites bannières défilantes : [{ id, title, subtitle, image, tone, link }]
  strips          JSONB       NOT NULL DEFAULT '[]'::jsonb,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_international_settings_updated_at ON public.international_settings;
CREATE TRIGGER trg_international_settings_updated_at
  BEFORE UPDATE ON public.international_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Lecture publique (l'application lit ce thème sans être authentifiée).
ALTER TABLE public.international_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS international_settings_public_read ON public.international_settings;
CREATE POLICY international_settings_public_read ON public.international_settings
  FOR SELECT USING (TRUE);

-- Ligne unique : les couleurs actuelles de l'application servent de départ.
INSERT INTO public.international_settings (id)
VALUES ('international')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  v_colors TEXT;
BEGIN
  SELECT concat_ws(' → ', gradient_start, gradient_middle, gradient_end)
    INTO v_colors
    FROM public.international_settings WHERE id = 'international';
  RAISE NOTICE 'themes internationaux = % | degrade = %', 
    (SELECT count(*) FROM public.international_settings), v_colors;
END $$;

COMMIT;
