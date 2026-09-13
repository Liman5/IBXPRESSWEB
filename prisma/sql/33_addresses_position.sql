-- =============================================================================
-- 33 – Position exacte des adresses de livraison
-- A executer apres 32_shop_collections.sql
--
-- CONSTAT : la page web `/addresses` conserve les coordonnées GPS uniquement dans
-- le `localStorage` du navigateur, et la table `public.addresses` n'avait AUCUNE
-- colonne de position : la position exacte de l'acheteur était donc perdue
-- (impossible de la réutiliser pour calculer une livraison).
--
-- Cette migration ajoute les colonnes nécessaires pour CONSERVER la position :
--   lat / lng            coordonnées fournies par le GPS de l'appareil
--   accuracy_m           précision annoncée par l'appareil (mètres)
--   formatted_address    adresse textuelle résolue (géocodage inverse)
--   location_updated_at  date de la dernière mesure
--
-- Aucune donnée existante n'est supprimée : les colonnes sont facultatives.
-- =============================================================================

ALTER TABLE public.addresses
  ADD COLUMN IF NOT EXISTS lat                 NUMERIC(10,7),
  ADD COLUMN IF NOT EXISTS lng                 NUMERIC(10,7),
  ADD COLUMN IF NOT EXISTS accuracy_m          NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS formatted_address   TEXT,
  ADD COLUMN IF NOT EXISTS location_updated_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.addresses
    ADD CONSTRAINT addresses_lat_check CHECK (lat IS NULL OR (lat >= -90 AND lat <= 90)),
    ADD CONSTRAINT addresses_lng_check CHECK (lng IS NULL OR (lng >= -180 AND lng <= 180)),
    ADD CONSTRAINT addresses_accuracy_check CHECK (accuracy_m IS NULL OR accuracy_m >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Vérification :
--   select label, city, lat, lng, accuracy_m, formatted_address
--     from public.addresses order by created_at desc limit 5;
