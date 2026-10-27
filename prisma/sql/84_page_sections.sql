-- =============================================================================
-- 84 – Organisation des pages : des SECTIONS ordonnees, pilotees par l'admin
-- A executer apres 83_banner_wallet_choice.sql
--
-- POURQUOI CE FICHIER
--   Jusqu'ici, l'ordre des sections de l'accueil (banniere principale, produits
--   recommandes, tendances, top categories, banniere intermediaire, ...) etait
--   ECRIT DANS LE CODE : l'administration ne pouvait ni le changer, ni desactiver
--   une section, ni decider quel emplacement publicitaire s'affiche ou.
--
--   Pire : le moteur publicitaire publiait des bannieres dans les emplacements
--   `mid`, `top_categories` et `bottom` que la page NE LISAIT PAS — une campagne
--   payee dans HOME_SECONDARY etait donc diffusee... et invisible.
--
-- CE QUE CE FICHIER MET EN PLACE (et rien d'autre)
--   * la table `page_sections` : une ligne = une section d'une page, avec son
--     ORDRE (`position`), son NOM (`label`, modifiable), son TYPE (`kind`), son
--     etat (`is_enabled`) et sa configuration (`settings`, JSONB) ;
--   * l'ordre recommande de l'accueil, insere UNE SEULE FOIS : les reglages de
--     l'admin ne sont jamais ecrases si le script est rejoue ;
--   * `page_sections_reorder` : l'enregistrement atomique d'un nouvel ordre.
--
-- REGLE DE CONCEPTION (on NE reconstruit PAS la regie)
--   `settings.placement` reference un emplacement EXISTANT du marketplace
--   (`top`, `mid`, `sponsored`, `bottom`, ...), c'est-a-dire exactement les
--   valeurs deja ecrites par `banner_campaigns_tick`. Aucun changement du moteur
--   publicitaire n'est donc necessaire : on decide simplement QUAND et OU la
--   page lit chaque emplacement.
--
-- Re-executable sans risque (IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- =============================================================================

-- ─── 1. Une section de page (ordre, nom, type, configuration) ────────────────
CREATE TABLE IF NOT EXISTS public.page_sections (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Page concernee. Plus tard (phase 2), `page_ref` portera le slug de la
  -- categorie, l'id du produit ou l'id de la boutique ; '' = la page entiere.
  page        TEXT        NOT NULL DEFAULT 'home'
              CHECK (page IN ('home','category','product','shop','vendors')),
  page_ref    TEXT        NOT NULL DEFAULT '',
  -- Identite technique de la section (sert a la retrouver entre deux versions).
  section_key TEXT        NOT NULL,
  -- Nom affiche dans la page ET dans l'administration : librement modifiable.
  label       TEXT        NOT NULL,
  -- Nature du contenu : banniere, bloc mixte, grille de produits, categories...
  kind        TEXT        NOT NULL
              CHECK (kind IN ('banner','promo','deals','products','categories','shops','category_rows')),
  -- Ordre d'affichage (croissant). L'admin le change par fleches ou glisser-deposer.
  position    INTEGER     NOT NULL DEFAULT 0,
  is_enabled  BOOLEAN     NOT NULL DEFAULT TRUE,
  -- Configuration propre au type :
  --   banner     : {"placement":"top","maxHeight":380}
  --   products   : {"productSource":"new","productLimit":10,"layout":"grid","columns":5}
  --   promo      : {"placement":"trending","productSource":"promo","productLimit":8}
  --   categories : {"categoryLimit":8,"showImages":true}
  settings    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_by  UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Une section ne peut exister qu'une fois par page.
  UNIQUE (page, page_ref, section_key)
);

CREATE INDEX IF NOT EXISTS idx_page_sections_order
  ON public.page_sections (page, page_ref, position);

DROP TRIGGER IF EXISTS trg_page_sections_updated_at ON public.page_sections;
CREATE TRIGGER trg_page_sections_updated_at
  BEFORE UPDATE ON public.page_sections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.page_sections IS
  'Organisation des pages (ordre, nom, activation, configuration) pilotee par l''administration.';
COMMENT ON COLUMN public.page_sections.settings IS
  'Configuration du type de section : emplacement publicitaire, source et nombre de produits, mise en page.';


-- ─── 2. L'ordre recommande de l'accueil (enregistre UNE fois) ────────────────
-- La composition demandee : banniere principale, produits recommandes,
-- tendances et promotions, top categories, banniere intermediaire, nouveautes,
-- produits sponsorises, boutiques, rayons, banniere de bas de page.
-- `ON CONFLICT DO NOTHING` : si l'administration a deja reorganise la page, ce
-- script ne touche a rien (aucun ecrasement silencieux).
INSERT INTO public.page_sections (page, page_ref, section_key, label, kind, position, settings)
VALUES
  ('home','','main_banner','Banniere principale','banner',1,
   '{"placement":"top","maxHeight":380}'::jsonb),

  ('home','','recommended','Produits recommandes','products',2,
   '{"productSource":"top_rated","productLimit":10,"layout":"grid","columns":5}'::jsonb),

  ('home','','trending_deals','Tendances et promotions','promo',3,
   '{"placement":"trending","productSource":"promo","productLimit":8,"layout":"row"}'::jsonb),

  ('home','','top_categories','Top categories','categories',4,
   '{"categoryLimit":8,"showImages":true}'::jsonb),

  ('home','','mid_banner','Banniere intermediaire','banner',5,
   '{"placement":"mid","maxHeight":220}'::jsonb),

  ('home','','new_arrivals','Nouveautes','products',6,
   '{"productSource":"new","productLimit":10,"layout":"grid","columns":5}'::jsonb),

  ('home','','sponsored_products','Produits sponsorises','products',7,
   '{"productSource":"sponsored","productLimit":8,"layout":"row"}'::jsonb),

  ('home','','shops','Boutiques officielles','shops',8,
   '{"shopLimit":8}'::jsonb),

  ('home','','category_rows','Rayons par categorie','category_rows',9,
   '{"rowCount":3,"productLimit":10}'::jsonb),

  ('home','','bottom_banner','Banniere de bas de page','banner',10,
   '{"placement":"bottom","maxHeight":220}'::jsonb)
ON CONFLICT (page, page_ref, section_key) DO NOTHING;

-- Composition par défaut des pages CATÉGORIE et FICHE PRODUIT.
-- C'est `settings.slot` qui rend possible « une bannière ENTRE deux grilles de
-- produits » : 'before' (avant la grille), 'between' (entre les deux moitiés de
-- la grille), 'after' (après la grille).
-- `page_ref` vide = composition COMMUNE à toutes les catégories. Pour cibler une
-- seule catégorie (ex. Électronique), insérez la même ligne avec page_ref='electronics'.
INSERT INTO public.page_sections (page, page_ref, section_key, label, kind, position, settings)
VALUES
  ('category','','category_top_banner','Bannière de la catégorie','banner',1,
   '{"placement":"top","maxHeight":260,"slot":"before"}'::jsonb),

  ('category','','category_between_banner','Bannière entre les produits','banner',2,
   '{"placement":"mid","maxHeight":220,"slot":"between"}'::jsonb),

  ('category','','category_sponsored','Produits sponsorisés','products',3,
   '{"productSource":"sponsored","productLimit":8,"layout":"row","slot":"after"}'::jsonb),

  ('product','','product_banner','Bannière de la fiche produit','banner',1,
   '{"placement":"sponsored","maxHeight":220,"slot":"after"}'::jsonb)
ON CONFLICT (page, page_ref, section_key) DO NOTHING;

-- ─── 3. Lire les sections d'une page (ordre pret pour l'affichage) ───────────
CREATE OR REPLACE FUNCTION public.page_sections_for(
  p_page     TEXT,
  p_page_ref TEXT DEFAULT ''
)
RETURNS SETOF public.page_sections
LANGUAGE sql
STABLE
AS $$
  SELECT *
    FROM public.page_sections
   WHERE page = p_page
     AND page_ref = COALESCE(p_page_ref, '')
   ORDER BY position ASC, created_at ASC;
$$;

COMMENT ON FUNCTION public.page_sections_for(TEXT, TEXT) IS
  'Sections d''une page, dans l''ordre d''affichage.';

-- ─── 4. Enregistrer un nouvel ordre (une seule ecriture, tout ou rien) ───────
-- `p_ids` : la liste des identifiants DANS L'ORDRE VOULU. Toute section de la
-- page absente de la liste est laissee telle quelle (aucune suppression).
-- La fonction ne verifie PAS les droits : l'API d'administration le fait avant
-- de l'appeler (meme procede que `banner_campaigns_tick`).
CREATE OR REPLACE FUNCTION public.page_sections_reorder(
  p_page     TEXT,
  p_page_ref TEXT,
  p_ids      UUID[]
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_id       UUID;
  v_position INTEGER := 0;
  v_count    INTEGER := 0;
BEGIN
  IF p_ids IS NULL THEN
    RETURN 0;
  END IF;

  FOREACH v_id IN ARRAY p_ids LOOP
    v_position := v_position + 1;
    UPDATE public.page_sections
       SET position = v_position
     WHERE id = v_id
       AND page = p_page
       AND page_ref = COALESCE(p_page_ref, '');
    IF FOUND THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.page_sections_reorder(TEXT, TEXT, UUID[]) IS
  'Applique un nouvel ordre de sections (position = rang dans p_ids).';

-- ─── 5. SECURITE (RLS) ───────────────────────────────────────────────────────
-- Lecture publique : le navigateur doit pouvoir lire la composition de la page.
-- Ecriture : administration uniquement. Les routes API utilisent la cle de
-- service (elle ignore la RLS) : ces regles protegent un acces DIRECT.
ALTER TABLE public.page_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "page_sections_public_read" ON public.page_sections;
CREATE POLICY "page_sections_public_read"
  ON public.page_sections FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "page_sections_admin_write" ON public.page_sections;
CREATE POLICY "page_sections_admin_write"
  ON public.page_sections FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ─── 6. CONTROLES (lecture seule) ────────────────────────────────────────────
--   SELECT position, label, kind, is_enabled, settings
--     FROM public.page_sections_for('home');
--   SELECT public.page_sections_reorder('home','', ARRAY[
--     (SELECT id FROM public.page_sections WHERE page='home' AND section_key='recommended'),
--     (SELECT id FROM public.page_sections WHERE page='home' AND section_key='main_banner')
--   ]);
