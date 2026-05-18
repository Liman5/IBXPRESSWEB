-- =============================================================================
-- 00 – Extensions & Enums
-- À exécuter EN PREMIER avant toutes les autres migrations
-- =============================================================================

-- Extension UUID
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─── Rôle utilisateur ─────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.role_enum AS ENUM ('buyer', 'seller', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Statut commande ──────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.order_status_enum AS ENUM (
    'pending',
    'confirmed',
    'shipped',
    'delivered',
    'cancelled',
    'refunded'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Méthode de paiement ──────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.payment_method_enum AS ENUM (
    'mobile_money',
    'card',
    'cash_on_delivery',
    'bank_transfer'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── Fonction partagée : mise à jour automatique de updated_at ────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
