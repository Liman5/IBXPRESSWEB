-- =============================================================================
-- 37 – Médias des produits et de la boutique (Cloudflare R2)
-- A executer apres 36_delivery_reassignment_rpc.sql
--
-- CONTEXTE : les produits stockaient une simple URL d'image (`image_url`) et un
-- tableau d'URLs (`images`) fournies par le vendeur. La migration du stockage
-- vers Cloudflare R2 impose de conserver, pour chaque fichier réellement stocké :
--   * le fournisseur et le bucket (public / privé) ;
--   * la clé d'objet (chemin dans le bucket) ;
--   * l'URL publique (bucket public uniquement) ;
--   * le type MIME et la taille.
--
-- La base ne stocke JAMAIS le fichier : uniquement ces métadonnées.
--
-- COMPATIBILITÉ : `products.image_url` et `products.images` restent remplis par
-- le serveur à partir des médias enregistrés. Les pages qui les lisent déjà
-- continuent donc de fonctionner sans modification.
-- =============================================================================

-- ─── Vidéo de démonstration du produit (30 s maximum, bucket public) ─────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS video_duration_seconds NUMERIC(6,2)
    CHECK (video_duration_seconds IS NULL OR video_duration_seconds > 0);

-- ─── Logo de la boutique ─────────────────────────────────────────────────────
-- Le logo était limité au navigateur (aucune colonne) : il devient une référence
-- R2 persistée, partagée entre le site et l'application mobile.
ALTER TABLE public.seller_shop_settings
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- ─── Médias référencés (images et vidéos) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.product_media (
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  product_id    UUID        NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  seller_id     UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  media_type    TEXT        NOT NULL CHECK (media_type IN ('image','video')),
  /** Fournisseur de stockage : 'cloudflare-r2' (aucun autre n'est utilisé). */
  storage_provider TEXT     NOT NULL DEFAULT 'cloudflare-r2',
  /** Bucket LOGIQUE : 'public' (médias affichables) — jamais 'private'. */
  storage_bucket   TEXT     NOT NULL DEFAULT 'public' CHECK (storage_bucket = 'public'),
  /** Clé d'objet dans le bucket : products/{productId}/images|videos/{fichier}. */
  object_key    TEXT        NOT NULL UNIQUE,
  /** URL publique calculée depuis CLOUDFLARE_R2_PUBLIC_URL (domaine du CDN). */
  public_url    TEXT,
  mime_type     TEXT        NOT NULL,
  size_bytes    BIGINT      NOT NULL CHECK (size_bytes > 0),
  duration_seconds NUMERIC(6,2)
                            CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  /** Ordre d'affichage dans la galerie ; 0 pour l'image principale. */
  position      INTEGER     NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_media_product
  ON public.product_media (product_id, media_type, position);
CREATE INDEX IF NOT EXISTS idx_product_media_seller
  ON public.product_media (seller_id);

-- ─── Sécurité : lecture publique des médias, écriture réservée au vendeur ────
ALTER TABLE public.product_media ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_media_public_read" ON public.product_media;
CREATE POLICY "product_media_public_read"
  ON public.product_media FOR SELECT
  USING (TRUE);

-- Écriture par le vendeur propriétaire du produit uniquement (l'API serveur
-- utilise la clé de service et revérifie la propriété : défense en profondeur).
DROP POLICY IF EXISTS "product_media_owner_write" ON public.product_media;
CREATE POLICY "product_media_owner_write"
  ON public.product_media FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  )
  WITH CHECK (
    public.is_admin()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- Vérification :
--   select column_name from information_schema.columns where table_name = 'product_media';
--   select count(*) from public.product_media;
