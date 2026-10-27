-- =============================================================================
-- 85 – Visuels des catégories (maquette puis DÉFINITIF)
-- A executer apres 84_page_sections.sql
--
-- POURQUOI CE FICHIER
--   Les catégories n'affichaient qu'une icône. Pour juger l'interface, des images
--   de DÉMONSTRATION ont d'abord été utilisées (voir
--   `app/lib/marketplace/categoryImages.js`). Ce fichier permet de les
--   REMPLACER, catégorie par catégorie, par la VRAIE image — sans toucher au
--   code : dès qu'une ligne existe ici, elle a la priorité sur la maquette.
--
-- REGLE
--   Une catégorie sans image enregistrée garde son visuel de démonstration (puis
--   son icône si même la maquette manque) : aucune vignette cassée.
--
-- Re-executable sans risque.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.category_media (
  -- Identifiant d'URL de la catégorie (`/category/<slug>`), ex. « electronics ».
  slug       TEXT        PRIMARY KEY,
  -- Libellé affiché dans l'administration (confort d'édition, non utilisé en vitrine).
  label      TEXT,
  -- Visuel définitif (URL publique). NULL = la maquette de test reste affichée.
  image_url  TEXT,
  updated_by UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_category_media_updated_at ON public.category_media;
CREATE TRIGGER trg_category_media_updated_at
  BEFORE UPDATE ON public.category_media
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.category_media IS
  'Visuel définitif d''une catégorie (prioritaire sur les images de démonstration).';

-- SECURITE : lecture publique (la vitrine en a besoin), écriture par l'administration.
ALTER TABLE public.category_media ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "category_media_public_read" ON public.category_media;
CREATE POLICY "category_media_public_read"
  ON public.category_media FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "category_media_admin_write" ON public.category_media;
CREATE POLICY "category_media_admin_write"
  ON public.category_media FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CONTROLES (lecture seule) :
--   SELECT slug, label, image_url FROM public.category_media ORDER BY slug;
