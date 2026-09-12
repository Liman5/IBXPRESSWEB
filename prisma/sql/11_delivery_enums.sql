-- =============================================================================
-- 11 – Livraison : Enums & rôle livreur
-- A executer apres 10_seller_applications.sql
--
-- NOTE : "ALTER TYPE ... ADD VALUE" ne peut pas etre utilise dans la meme
--        transaction que l'utilisation de la nouvelle valeur. Comme rien
--        d'autre dans ce fichier n'utilise 'delivery_driver', l'instruction
--        peut etre executee telle quelle dans le SQL Editor Supabase.
--
-- Les valeurs de livraison sont stockees en snake_case minuscule (convention
-- des enums deja presents : order_status_enum, payment_method_enum...).
-- La correspondance avec les etats fonctionnels (ex : CREATED) est faite
-- dans app/lib/delivery/constants.ts, sans table de conversion.
-- =============================================================================

-- ─── Rôle utilisateur : ajout du rôle livreur IBXpress ───────────────────────
ALTER TYPE public.role_enum ADD VALUE IF NOT EXISTS 'delivery_driver';

-- ─── Modes de livraison supportes (§1 et §2) ─────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.delivery_mode_enum AS ENUM (
    'ibxpress_driver',   -- A. livraison par le reseau de livreurs IBXpress
    'seller_driver',     -- B. livraison par l'equipe propre du vendeur
    'external_carrier',  -- C. transporteur / partenaire externe
    'pickup_point',      -- point relais (§32)
    'seller_pickup'      -- D. retrait chez le vendeur
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Modeles de tarification de livraison (§3) ───────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.delivery_rate_model_enum AS ENUM (
    'provider',      -- modele 1 : tarif fourni par le partenaire (adapter)
    'seller_flat',   -- modele 2 : tarif fixe configure par le vendeur
    'zone',          -- modele 3 : tarif par zone
    'distance',      -- modele 4 : base + prix/km (+ poids/volume)
    'quote'          -- modele 5 : livraison sur devis
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Statut d'inscription d'un livreur IBXpress (§8) ─────────────────────────
DO $$ BEGIN
  CREATE TYPE public.delivery_driver_status_enum AS ENUM (
    'pending',       -- soumis, en attente
    'under_review',  -- en cours d'examen par l'administration
    'approved',      -- approuve (seul statut autorisant les missions)
    'rejected',      -- rejete
    'suspended',     -- suspendu
    'expired'        -- documents expires
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Machine d'etat de livraison (§17) ───────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.delivery_status_enum AS ENUM (
    -- Cycle nominal
    'created',
    'waiting_for_driver',
    'driver_assigned',
    'driver_accepted',
    'driver_en_route_to_pickup',
    'driver_arrived_pickup',
    'pickup_verification',
    'picked_up',
    'in_transit',
    'driver_arrived_delivery',
    'delivery_verification',
    'delivered',
    -- Etats exceptionnels
    'cancelled',
    'failed',
    'return_required',
    'return_assigned',
    'return_pickup',
    'return_in_transit',
    'returned_to_seller',
    'disputed',
    'incident',
    'suspended'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Correction de libellé : la plateforme s'appelle IBXpress ───────────────
-- Sur une base DEJA migree, la valeur d'enumeration 'ibspress_driver' peut
-- exister : on la renomme pour rester coherent avec le code applicatif.
-- Sur une base neuve, l'enumeration est creee directement avec
-- 'ibxpress_driver' et ce bloc ne fait rien (idempotent).
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'delivery_mode_enum' AND e.enumlabel = 'ibspress_driver'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_enum e2
    JOIN pg_type t2 ON t2.oid = e2.enumtypid
    WHERE t2.typname = 'delivery_mode_enum' AND e2.enumlabel = 'ibxpress_driver'
  ) THEN
    ALTER TYPE public.delivery_mode_enum RENAME VALUE 'ibspress_driver' TO 'ibxpress_driver';
  END IF;
END $$;
