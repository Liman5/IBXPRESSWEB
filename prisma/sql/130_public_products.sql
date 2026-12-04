-- =============================================================================
-- 130 – VISIBILITÉ PUBLIQUE DES PRODUITS (vue de lecture)
--
-- À EXÉCUTER MANUELLEMENT (Supabase > SQL editor). Aucune donnée n'est
-- supprimée : cette migration ne crée qu'une VUE en lecture seule.
--
-- ⚠️ TYPES RÉELS (vérifiés dans 04_products.sql) :
--   `products.images` est un TABLEAU Postgres (`TEXT[]`, défaut '{}'), PAS du
--   jsonb. On utilise donc `p.images[1]` et `array_length(...)` / `unnest(...)`.
--   (`jsonb_typeof`, `->>` sur ce tableau : erreur 42883.)
--
-- RÈGLE (identique à `app/lib/products/visibility.js` et au miroir mobile
-- `src/features/catalog/visibility.ts`) :
--   un produit est PUBLIC si
--     1. `products.is_active = true` ;
--     2. son vendeur est approuvé et non banni
--        (`seller_profiles.application_status = 'approved'`, `is_banned = false`) ;
--     3. il a au moins une image (`image_url` non vide, `images[]` non vide ou
--        une ligne `product_media` de type image) ;
--     4. son stock vendable est > 0 : somme des variantes actives quand le
--        vendeur les ventile, sinon `products.stock`.
--
-- POURQUOI UNE VUE ET PAS UN DURCISSEMENT DE LA RLS :
-- l'application lit `products` directement (clé publique) pour afficher la fiche
-- d'un produit devenu indisponible ouverte par un ancien lien. Durcir
-- `products_public_read` empêcherait cette lecture et transformerait la fiche en
-- « produit introuvable ». La vue sert donc aux LISTES publiques ; la table reste
-- lisible pour la fiche.
--
-- Le script est IDEMPOTENT : il peut être relancé sans risque.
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
  /* Première image d'affichage : colonne historique puis premier élément du tableau. */
  COALESCE(
    NULLIF(btrim(COALESCE(p.image_url, '')), ''),
    NULLIF(btrim(COALESCE(p.images[1], '')), '')
  ) AS image_url,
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
    OR NULLIF(btrim(COALESCE(p.image_url, '')), '') IS NOT NULL
    OR EXISTS (
      SELECT 1
      FROM unnest(COALESCE(p.images, '{}'::TEXT[])) AS img
      WHERE btrim(img) <> ''
    )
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

/*
 * OPTIONNEL (PostgreSQL >= 15) : faire appliquer la RLS de l'APPELANT à la vue.
 * Sans cette ligne, la vue s'exécute avec les droits de son propriétaire — sans
 * conséquence ici puisqu'elle n'expose que des colonnes publiques et que
 * `products`, `seller_profiles`, `product_media` et `product_variants` sont déjà
 * en lecture publique. Décommentez si vous préférez que la RLS s'applique :
 *   ALTER VIEW public.public_products SET (security_invoker = on);
 */

COMMIT;

-- ─── Contrôle immédiat (résultat affiché par l'éditeur SQL) ──────────────────
SELECT
  (SELECT count(*) FROM public.products WHERE is_active IS TRUE) AS produits_actifs,
  (SELECT count(*) FROM public.public_products) AS produits_publics;

-- ─── Liste des produits qui SORTENT de l'espace public ───────────────────────
-- SELECT p.name, p.stock, s.shop_name, s.application_status, s.is_banned,
--        COALESCE(array_length(p.images, 1), 0) AS images_tableau,
--        NULLIF(btrim(COALESCE(p.image_url, '')), '') IS NOT NULL AS image_colonne
--   FROM public.products p
--   JOIN public.seller_profiles s ON s.id = p.seller_id
--  WHERE p.is_active IS TRUE
--    AND p.id NOT IN (SELECT id FROM public.public_products)
--  ORDER BY p.created_at DESC;
