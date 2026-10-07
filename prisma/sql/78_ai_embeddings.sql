-- =============================================================================
-- 78 – IBX AI CORE : INDEX VECTORIEL (recherche par similarité)
-- A executer apres 77_ai_core.sql
--
-- POURQUOI
--   La recherche par photo (lot 2) fonctionne aujourd'hui en deux temps :
--   lecture de l'image par un modele de vision, puis recherche par mots-cles sur
--   le catalogue reel. C'est honnete, mais limite : « ce fauteuil bleu » ne
--   trouvera pas un produit dont la fiche dit « chaise navy ».
--
--   L'index vectoriel permet de comparer un SENS, pas une orthographe. Il est
--   livre ICI en SOCLE : la table, la fonction de recherche et la possibilite de
--   (re)indexer depuis l'administration. Tant que l'index n'est pas rempli, la
--   recherche par mots-cles reste la seule utilisee — et l'interface le dit.
--
--   RIEN N'EST INVENTE : un produit non indexe n'existe pas dans l'index. Une
--   recherche vectorielle ne renvoie donc que des produits REELS deja indexes.
--
-- Re-executable sans risque (extensions et table idempotentes).
-- =============================================================================

-- L'extension est fournie par Supabase : « vector » (pgvector).
CREATE EXTENSION IF NOT EXISTS vector;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) VECTEURS DES PRODUITS
-- ─────────────────────────────────────────────────────────────────────────────
-- Dimension VOLONTAIREMENT LIBRE (`vector` sans taille fixe) : les modeles
-- d'embedding n'ont pas tous la meme dimension (768, 1536, 3072…). La colonne
-- `dimensions` permet de ne comparer que des vecteurs compatibles — comparer des
-- dimensions differentes donnerait des resultats faux, silencieusement.
CREATE TABLE IF NOT EXISTS public.ai_embeddings (
  product_id  UUID        NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  provider    TEXT        NOT NULL,
  model       TEXT        NOT NULL,
  dimensions  INTEGER     NOT NULL CHECK (dimensions > 0),
  embedding   vector      NOT NULL,
  -- Texte exactement indexe : permet de savoir QUAND reindexer (le produit a
  -- change) et de verifier ce qui a ete envoye au fournisseur.
  source_hash TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (product_id, provider, model)
);

CREATE INDEX IF NOT EXISTS idx_ai_embeddings_model
  ON public.ai_embeddings (provider, model, dimensions);

DROP TRIGGER IF EXISTS trg_ai_embeddings_updated_at ON public.ai_embeddings;
CREATE TRIGGER trg_ai_embeddings_updated_at
  BEFORE UPDATE ON public.ai_embeddings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.ai_embeddings IS
  'Vecteurs des PRODUITS REELS du catalogue (un par produit et par modele d''embedding). Sert a la recherche par similarite. Un produit non indexe est simplement absent : aucun resultat n''est fabrique.';
COMMENT ON COLUMN public.ai_embeddings.dimensions IS
  'Dimension du vecteur. La recherche ne compare QUE des vecteurs de meme dimension (sinon les scores seraient faux).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) RECHERCHE PAR SIMILARITE (RPC)
-- ─────────────────────────────────────────────────────────────────────────────
-- Renvoie des PRODUITS REELS (identifiant + similarite), jamais des contenus
-- inventes. La fonction est volontairement limitee : elle ne fait que comparer
-- des vecteurs deja stockes.
CREATE OR REPLACE FUNCTION public.match_ai_embeddings(
  p_embedding  vector,
  p_dimensions INTEGER,
  p_provider   TEXT,
  p_model      TEXT,
  p_limit      INTEGER DEFAULT 20,
  p_min_score  DOUBLE PRECISION DEFAULT 0.2
)
RETURNS TABLE (product_id UUID, similarity DOUBLE PRECISION)
LANGUAGE sql
STABLE
AS $$
  SELECT
    e.product_id,
    (1 - (e.embedding <=> p_embedding))::DOUBLE PRECISION AS similarity
  FROM public.ai_embeddings e
  WHERE e.provider = p_provider
    AND e.model = p_model
    AND e.dimensions = p_dimensions
  ORDER BY e.embedding <=> p_embedding
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100));
$$;

COMMENT ON FUNCTION public.match_ai_embeddings IS
  'Produits les plus proches d''un vecteur, pour un modele et une dimension DONNES. Aucun produit non indexe ne peut apparaitre.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) SECURITE : reserve au SERVEUR
-- ─────────────────────────────────────────────────────────────────────────────
-- L'index est alimente et interroge par l'AI Core (cle service role), dans les
-- Route Handlers. Aucun acces client : les vecteurs n'ont rien a faire dans un
-- navigateur, et leur lecture ne doit pas dependre d'une politique RLS.
ALTER TABLE public.ai_embeddings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_embeddings_admin_read" ON public.ai_embeddings;
CREATE POLICY "ai_embeddings_admin_read"
  ON public.ai_embeddings FOR SELECT TO authenticated
  USING (public.is_admin());

-- Controle (lecture seule) :
--   SELECT count(*) AS vecteurs, min(dimensions), max(dimensions) FROM public.ai_embeddings;
--   SELECT * FROM public.ai_embeddings ORDER BY updated_at DESC LIMIT 10;
