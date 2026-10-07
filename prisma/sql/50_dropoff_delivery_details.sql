-- =============================================================================
-- 50 – Détails de l'adresse de LIVRAISON utiles au livreur
-- A executer apres 49_driver_retake_cooldown.sql
--
-- PROBLÈME RÉSOLU
--   Le livreur ne disposait que de l'adresse saisie par l'acheteur et de sa
--   position. Deux informations utiles à sa course étaient perdues à la
--   création de l'expédition :
--     * l'adresse RECONNUE par le géocodage (« Rue 12, Bè, Lomé, Togo ») —
--       plus facile à retrouver sur le terrain que « Lomé » ;
--     * la PRÉCISION de la mesure GPS de l'acheteur (±X m) — indique au livreur
--       à quel point le point est fiable.
--
-- PORTÉE
--   Ces colonnes sont des SNAPSHOTS (§7) : écrites à la création de la mission,
--   jamais recalculées. Elles sont NULL pour toute adresse dont l'acheteur n'a
--   jamais mesuré la position — aucune valeur n'est inventée.
--
-- ORDRE D'EXÉCUTION
--   Ce fichier peut être exécuté AVANT ou APRÈS le déploiement du code :
--   `createMission` rejoue l'insertion sans ces colonnes si elles n'existent pas
--   encore (avertissement journalisé côté serveur), la livraison n'est jamais
--   bloquée.
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS dropoff_formatted_address TEXT,
  ADD COLUMN IF NOT EXISTS dropoff_accuracy_m        INTEGER;

COMMENT ON COLUMN public.delivery_orders.dropoff_formatted_address IS
  'Adresse reconnue par le géocodage de l''acheteur (snapshot, migration 50).';
COMMENT ON COLUMN public.delivery_orders.dropoff_accuracy_m IS
  'Précision de la mesure GPS de l''acheteur en mètres (snapshot, migration 50).';

-- ─── Rattrapage des missions existantes ──────────────────────────────────────
-- Reprend les informations de l'adresse enregistrée de la commande, uniquement
-- lorsqu'elles manquent : aucune valeur existante n'est écrasée, et seules les
-- adresses réellement mesurées (position non nulle) sont reprises.
UPDATE public.delivery_orders d
   SET dropoff_formatted_address = NULLIF(BTRIM(a.formatted_address), ''),
       dropoff_accuracy_m        = a.accuracy_m::INTEGER
  FROM public.orders o
  JOIN public.addresses a ON a.id = o.address_id
 WHERE d.order_id = o.id
   AND d.dropoff_formatted_address IS NULL
   AND d.dropoff_accuracy_m IS NULL
   AND a.formatted_address IS NOT NULL
   AND BTRIM(a.formatted_address) <> '';

-- Vérification :
--   select id, dropoff_address, dropoff_formatted_address, dropoff_accuracy_m
--     from public.delivery_orders
--    order by created_at desc limit 10;
--   select count(*) from public.delivery_orders where dropoff_lat is null;
