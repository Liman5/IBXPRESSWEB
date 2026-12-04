-- =============================================================================
-- 133 – IMAGE CHOISIE PAR L'ACHETEUR (ligne de commande)
--
-- À EXÉCUTER MANUELLEMENT (Supabase > SQL editor). Aucune donnée modifiée :
-- ajout d'une colonne NULLABLE, donc rétrocompatible (les anciennes lignes et les
-- anciennes versions des applications continuent de fonctionner).
--
-- POURQUOI : quand un produit a plusieurs images, l'acheteur choisit celle qu'il
-- commande (comme une couleur). Le vendeur doit savoir exactement quoi préparer.
--
--   * `selected_image` : URL publique de l'image choisie (NULL = une seule image
--     ou choix non requis). On stocke l'URL, pas l'index : elle reste lisible même
--     si le vendeur réordonne ses photos ensuite.
--
-- Commande : psql "<URL_POSTGRES>" -f prisma/sql/133_order_items_selected_image.sql
-- (ou coller ce fichier dans l'éditeur SQL Supabase).
-- =============================================================================

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS selected_image TEXT NULL;

COMMENT ON COLUMN public.order_items.selected_image IS
  'Image du produit choisie par l''acheteur au moment de la commande (NULL = choix non requis).';

-- Contrôle
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name = 'order_items'
   AND column_name = 'selected_image';
