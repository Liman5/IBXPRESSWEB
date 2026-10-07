-- =============================================================================
-- 58 – Livraison : les manques identifiés par l'audit
-- A executer apres 57_product_weight_and_delivery_quote.sql
--
-- CE QUI EXISTAIT DÉJÀ (rien n'est recréé ici) :
--   * 5 modes de livraison, zones, tarifs (5 modèles), points de collecte ;
--   * `accepts_cod` et `requires_quote` dans `seller_delivery_settings` ;
--   * codes de collecte / de livraison, preuves, journal d'événements ;
--   * missions, pool de livreurs, réattribution, équipe du vendeur ;
--   * options de livraison par vendeur + devis (migrations 56-57).
--
-- CE QUI MANQUAIT, et qui est ajouté ici :
--   A. le RETRAIT client n'avait aucun état : une commande retirée chez le
--      vendeur ne pouvait pas être distinguée d'une commande en attente ;
--   B. le PAIEMENT À LA LIVRAISON n'avait aucun statut propre : il partageait
--      `payment_method`, sans trace du montant réellement collecté ;
--   C. le panier multi-vendeurs ne produisait qu'UNE commande, sans notion de
--      paiement global ni de répartition ;
--   D. l'instantané de livraison d'une commande ne conservait ni la source du
--      prix, ni le poids, ni la configuration du vendeur au moment de l'achat.
-- =============================================================================

-- ─── A. Retrait chez le vendeur : des états explicites ───────────────────────
-- ATTENTION : `ALTER TYPE ... ADD VALUE` est isolé dans ce fichier et les
-- nouvelles valeurs ne sont utilisées par AUCUNE instruction SQL d'ici (elles
-- le sont par le code applicatif). C'est la seule façon sûre de les ajouter.
ALTER TYPE public.order_status_enum ADD VALUE IF NOT EXISTS 'ready_for_pickup';
ALTER TYPE public.order_status_enum ADD VALUE IF NOT EXISTS 'picked_up';

-- ─── B. Statut de paiement, distinct du statut de livraison ─────────────────
DO $$ BEGIN
  CREATE TYPE public.order_payment_status_enum AS ENUM (
    'unpaid',        -- rien n'a encore été annoncé
    'declared',      -- le client a annoncé un paiement, en attente de confirmation
    'paid',          -- paiement confirmé (par le vendeur ou par un encaissement)
    'cod_pending',   -- paiement à la livraison : à encaisser à la remise
    'cod_collected', -- paiement à la livraison : encaissé par le livreur
    'refunded'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_status public.order_payment_status_enum NOT NULL DEFAULT 'unpaid';

-- Encaissement à la livraison : montant réellement collecté, par qui, quand.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cod_amount NUMERIC(14,2);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cod_collected_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cod_collected_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cod_incident TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON public.orders (payment_status);

-- ─── A bis. Retrait : horodatage de la remise au client ─────────────────────
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ready_for_pickup_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;
-- Méthode de livraison figée sur la commande (spec §22) : une commande déjà
-- payée ne change pas parce que le vendeur a modifié ses réglages depuis.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_method TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_status TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_delivery_method
  ON public.orders (delivery_method) WHERE delivery_method IS NOT NULL;

-- ─── C. Paiement global d'un panier multi-vendeurs ──────────────────────────
-- Un seul paiement client, PLUSIEURS commandes vendeurs : le groupe porte le
-- total et la référence commune ; chaque commande reste la propriété de son
-- vendeur (spec §17, §19).
CREATE TABLE IF NOT EXISTS public.checkout_groups (
  id             UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  buyer_id       UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  currency       TEXT          NOT NULL DEFAULT 'XOF',
  -- Somme des commandes du groupe (recalculée par le serveur, jamais par le client).
  total_amount   NUMERIC(14,2) NOT NULL DEFAULT 0,
  status         TEXT          NOT NULL DEFAULT 'open'
                               CHECK (status IN ('open','paid','cancelled')),
  payment_method TEXT,
  -- Code promo appliqué au panier ENTIER (jamais commande par commande) et
  -- remise correspondante, répartie au prorata sur les commandes vendeurs.
  promo_code     TEXT,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  paid_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_checkout_groups_buyer ON public.checkout_groups (buyer_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_checkout_groups_updated_at ON public.checkout_groups;
CREATE TRIGGER trg_checkout_groups_updated_at
  BEFORE UPDATE ON public.checkout_groups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_group_id UUID REFERENCES public.checkout_groups (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_checkout_group
  ON public.orders (checkout_group_id) WHERE checkout_group_id IS NOT NULL;

-- ─── D. Instantané de livraison complet (spec §23) ──────────────────────────
-- « Pourquoi cette commande a coûté ce montant » doit rester lisible des mois
-- plus tard, même si le vendeur change tous ses tarifs demain.
ALTER TABLE public.order_deliveries ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(10,3);
ALTER TABLE public.order_deliveries ADD COLUMN IF NOT EXISTS pricing_source TEXT;
ALTER TABLE public.order_deliveries ADD COLUMN IF NOT EXISTS seller_configuration_snapshot JSONB;
ALTER TABLE public.order_deliveries ADD COLUMN IF NOT EXISTS selected_zone_id UUID REFERENCES public.delivery_zones (id) ON DELETE SET NULL;
ALTER TABLE public.order_deliveries ADD COLUMN IF NOT EXISTS zone_name TEXT;

-- ─── A ter. Code de RETRAIT rattaché à la COMMANDE (pas à une mission) ──────
-- Le retrait chez le vendeur ne crée aucune expédition : il n'y a donc aucune
-- mission à laquelle rattacher un code. `delivery_codes` accepte désormais soit
-- une mission (collecte/livraison), soit une commande (retrait).
ALTER TABLE public.delivery_codes ALTER COLUMN delivery_id DROP NOT NULL;
ALTER TABLE public.delivery_codes
  ADD COLUMN IF NOT EXISTS order_id UUID REFERENCES public.orders (id) ON DELETE CASCADE;

DO $$ BEGIN
  ALTER TABLE public.delivery_codes DROP CONSTRAINT IF EXISTS delivery_codes_target_check;
  ALTER TABLE public.delivery_codes
    ADD CONSTRAINT delivery_codes_target_check
    CHECK ((delivery_id IS NOT NULL) <> (order_id IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Un seul code par (commande, usage) : le conflit d'unicité existant porte sur
-- `delivery_id`, qui est NULL ici — il ne protégerait donc rien.
CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_codes_order_purpose
  ON public.delivery_codes (order_id, purpose) WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_codes_order
  ON public.delivery_codes (order_id) WHERE order_id IS NOT NULL;

-- ─── RLS : le groupe de paiement appartient à son acheteur ──────────────────
ALTER TABLE public.checkout_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "checkout_groups_buyer_read" ON public.checkout_groups;
CREATE POLICY "checkout_groups_buyer_read"
  ON public.checkout_groups FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id OR public.is_admin());

-- AUCUNE politique d'écriture : les totaux et la répartition sont écrits par le
-- serveur (routes `/api/checkout`), jamais depuis un navigateur ou un téléphone.

-- =============================================================================
-- 58e – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT o.id, o.status, o.payment_status, o.delivery_method, o.checkout_group_id
--     FROM public.orders o ORDER BY o.created_at DESC LIMIT 20;
-- =============================================================================
