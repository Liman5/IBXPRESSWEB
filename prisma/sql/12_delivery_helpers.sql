-- =============================================================================
-- 12 – Livraison : Helpers RLS
-- A executer apres 11_delivery_enums.sql
--
-- Ces fonctions ne dependent que de tables deja existantes (profiles,
-- seller_profiles). Les helpers lies aux livreurs sont declares dans
-- 14_delivery_drivers.sql, apres la creation de la table delivery_drivers
-- (PostgreSQL valide le corps des fonctions SQL a la creation).
--
-- Toutes les fonctions sont SECURITY DEFINER : elles lisent les tables de
-- reference sans etre bloquees par la RLS de l'appelant, et comportent un
-- search_path fixe pour eviter tout detournement de schema.
-- =============================================================================

-- ─── L'appelant est-il administrateur IBXpress ? ─────────────────────────────
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
    -- Retroecompatibilite avec la policy admin deja en place (10_seller_applications.sql)
    OR COALESCE(auth.jwt() ->> 'email', '') = 'admin@ibxpress.com';
$$;

-- ─── L'appelant est-il proprietaire de cette boutique ? ──────────────────────
CREATE OR REPLACE FUNCTION public.is_seller_owner(p_seller_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.seller_profiles sp
    WHERE sp.id = p_seller_id
      AND sp.user_id = auth.uid()
  );
$$;

-- ─── L'appelant est-il proprietaire de cette commande ? ──────────────────────
-- Utilise plus tard par les policies de livraison (Phase 3) pour qu'un
-- acheteur ne puisse lire que ses propres livraisons.
CREATE OR REPLACE FUNCTION public.is_order_owner(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = p_order_id
      AND o.user_id = auth.uid()
  );
$$;
