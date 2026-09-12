-- =============================================================================
-- 21 – Livraison : livreurs propres aux vendeurs (§22)
-- A executer apres 20_delivery_payouts.sql
--
-- RAPPEL (§22) : ces personnes ne deviennent PAS des livreurs IBXpress.
--  - aucune mission IBXpress ne peut leur être proposée ;
--  - elles ne sont pas rémunérées par IBXpress (le vendeur reste responsable) ;
--  - elles n'ont aucun compte livreur et aucun accès à l'espace livreur.
-- IBXpress conserve en revanche le suivi, les statuts, les codes et les preuves.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.seller_delivery_drivers (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id    UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  full_name    TEXT        NOT NULL,
  phone        TEXT        NOT NULL,
  -- Identifiant interne choisi par le vendeur (matricule, numéro d'équipe…).
  internal_ref TEXT,
  -- Photo facultative : chemin dans un bucket PRIVÉ, jamais d'URL publique.
  photo_path   TEXT,
  status       TEXT        NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active','suspended','removed')),
  notes        TEXT,
  created_by   UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_seller_driver_ref
  ON public.seller_delivery_drivers (seller_id, internal_ref)
  WHERE internal_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_seller_delivery_drivers_seller
  ON public.seller_delivery_drivers (seller_id, status);

DROP TRIGGER IF EXISTS trg_seller_delivery_drivers_updated_at ON public.seller_delivery_drivers;
CREATE TRIGGER trg_seller_delivery_drivers_updated_at
  BEFORE UPDATE ON public.seller_delivery_drivers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.seller_delivery_drivers ENABLE ROW LEVEL SECURITY;

-- Le vendeur ne voit QUE sa propre équipe ; l'administration voit tout.
-- Aucune policy d'écriture : tout passe par l'API serveur (§33).
DROP POLICY IF EXISTS "seller_delivery_drivers_own_read" ON public.seller_delivery_drivers;
CREATE POLICY "seller_delivery_drivers_own_read"
  ON public.seller_delivery_drivers FOR SELECT TO authenticated
  USING (public.is_seller_owner(seller_id));

DROP POLICY IF EXISTS "seller_delivery_drivers_admin_read" ON public.seller_delivery_drivers;
CREATE POLICY "seller_delivery_drivers_admin_read"
  ON public.seller_delivery_drivers FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 21b – Rattachement d'une mission à un livreur du vendeur
-- =============================================================================

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS seller_driver_id UUID
    REFERENCES public.seller_delivery_drivers (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_orders_seller_driver
  ON public.delivery_orders (seller_driver_id);

-- Cohérence garantie EN BASE : mode correct, même vendeur, livreur actif.
CREATE OR REPLACE FUNCTION public.delivery_orders_check_seller_driver()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_driver public.seller_delivery_drivers;
BEGIN
  IF NEW.seller_driver_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.mode <> 'seller_driver' THEN
    RAISE EXCEPTION 'SELLER_DRIVER_WRONG_MODE';
  END IF;

  SELECT * INTO v_driver
    FROM public.seller_delivery_drivers
   WHERE id = NEW.seller_driver_id;

  IF v_driver.id IS NULL OR v_driver.seller_id <> NEW.seller_id THEN
    RAISE EXCEPTION 'SELLER_DRIVER_MISMATCH';
  END IF;

  IF v_driver.status <> 'active' THEN
    RAISE EXCEPTION 'SELLER_DRIVER_INACTIVE';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_orders_seller_driver ON public.delivery_orders;
CREATE TRIGGER trg_delivery_orders_seller_driver
  BEFORE INSERT OR UPDATE OF seller_driver_id, mode ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.delivery_orders_check_seller_driver();
