-- =============================================================================
-- 32 – Boutique : collections et produits mis en avant
-- A executer apres 31_push_tokens.sql
--
-- La page `/my-shop` gère deux listes qui n'avaient pas de colonne : les
-- collections (nom + produits) et les produits mis en avant. Sans ces colonnes,
-- rebrancher la page sur l'API aurait fait DISPARAÎTRE silencieusement ces deux
-- informations. Elles sont donc ajoutées ici (aucune donnée supprimée).
-- =============================================================================

ALTER TABLE public.seller_shop_settings
  ADD COLUMN IF NOT EXISTS featured_ids UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS collections  JSONB  NOT NULL DEFAULT '[]'::jsonb;

-- Vérification :
--   select seller_id, array_length(featured_ids, 1) as mis_en_avant,
--          jsonb_array_length(collections) as collections
--     from public.seller_shop_settings;
