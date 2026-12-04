-- =============================================================================
-- 130 – VISIBILITÉ PUBLIQUE DES PRODUITS (vue de lecture)
--
-- À EXÉCUTER MANUELLEMENT (Supabase > SQL editor). Aucune donnée n'est
-- supprimée : cette migration ne crée qu'une VUE en lecture seule.
--
-- RÈGLE (identique à `app/lib/products/visibility.js` et au miroir mobile
-- `src/features/catalog/visibility.ts`) :
--   un produit est PUBLIC si
--     1. `products.is_active = true` ;
--     2. son vendeur est approuvé et non banni
--        (`seller_profiles.application_status = 'approved'`, `is_banned = false`) ;
--     3. il a au moins une image (`image_url`, `images[]` ou `product_media`) ;
--     4. son stock vendable est > 0 : somme des variantes actives quand le
--        vendeur les ventile, sinon `products.stock`.
--
-- POURQUOI UNE VUE ET PAS UN DURCISSEMENT DE LA RLS :
-- l'application lit `products` directement (clé publique) pour afficher la fiche
-- d'un produit devenu indisponible ouverte par un ancien lien. Durcir
-- `products_public_read` empêcherait cette lecture et transformerait la fiche en
-- « produit introuvable ». La vue sert donc aux LISTES publiques ; la table reste
-- lisible pour la fiche.
-- =============================================================================

BEGIN;

CREATE OR REPLACE VIEW public.public_products AS
WITH variant_totals AS (
  SELECT
    v.product_id,
    SUM(GREATEST(COALESCE(v.stock, 0), 0))::INTEGER AS variant_stock,
    BOOL_OR(COALESCE(v.stock, 0) > 0) AS tracks_variant_stock
  FROM public.product_variants v
  WHERE v.is_active IS NOT FALSE
  GROUP BY v.product_id
),
media AS (
  SELECT m.product_id, COUNT(*)::INTEGER AS image_count
  FROM public.product_media m
  WHERE m.media_type IS DISTINCT FROM 'video'
  GROUP BY m.product_id
)
SELECT
  p.id,
  p.seller_id,
  p.name,
  p.description,
  p.category,
  p.subcategory,
  p.price,
  p.old_price,
  p.currency,
  p.sold,
  p.created_at,
  COALESCE(p.image_url, (p.images ->> 0), NULL) AS image_url,
  p.images,
  p.free_shipping,
  p.shipping_cost,
  p.delivery_days,
  CASE
    WHEN COALESCE(vt.tracks_variant_stock, FALSE) THEN COALESCE(vt.variant_stock, 0)
    ELSE GREATEST(COALESCE(p.stock, 0), 0)
  END AS public_stock
FROM public.products p
JOIN public.seller_profiles s ON s.id = p.seller_id
LEFT JOIN variant_totals vt ON vt.product_id = p.id
LEFT JOIN media m ON m.product_id = p.id
WHERE p.is_active IS TRUE
  AND s.application_status = 'approved'
  AND COALESCE(s.is_banned, FALSE) = FALSE
  AND (
    COALESCE(m.image_count, 0) > 0
    OR (p.image_url IS NOT NULL AND btrim(p.image_url) <> '')
    OR (jsonb_typeof(COALESCE(p.images, '[]'::jsonb)) = 'array' AND jsonb_array_length(COALESCE(p.images, '[]'::jsonb)) > 0)
  )
  AND (
    CASE
      WHEN COALESCE(vt.tracks_variant_stock, FALSE) THEN COALESCE(vt.variant_stock, 0)
      ELSE GREATEST(COALESCE(p.stock, 0), 0)
    END
  ) > 0;

COMMENT ON VIEW public.public_products IS
  'Produits réellement publics (image + vendeur approuvé + stock). Utiliser cette vue pour toute LISTE publique (accueil, catégories, recherche, similaires, promos, boutique).';

-- Lecture publique : la vue ne contient que des colonnes déjà publiques.
GRANT SELECT ON public.public_products TO anon, authenticated;

COMMIT;

-- Contrôle : liste des produits qui SORTENT de l'espace public.
--   SELECT p.name, p.stock, s.shop_name, s.application_status, s.is_banned
--     FROM public.products p
--     JOIN public.seller_profiles s ON s.id = p.seller_id
--    WHERE p.id NOT IN (SELECT id FROM public.public_products);
