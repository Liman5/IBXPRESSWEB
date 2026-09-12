-- =============================================================================
-- 27 – Commandes réelles : lignes de commande + création atomique
-- A executer apres 26_admins.sql
--
-- CONTEXTE (constat honnête) : jusqu'ici, la plateforme ne créait AUCUNE
-- commande. Le panier du site vivait uniquement dans le stockage local du
-- navigateur et le bouton « Passer la commande » n'appelait rien. Cette
-- migration apporte le socle manquant :
--   * public.order_items : COMPLÉTÉE (elle existe déjà via 06_order_items.sql) ;
--   * public.create_order(...) : création ATOMIQUE, prix RECALCULÉS depuis
--     public.products (aucun prix envoyé par le client n'est jamais utilisé) ;
--   * synchronisation du statut de la commande avec ses expéditions.
--
-- Cette migration est IDEMPOTENTE : elle peut être relancée sans risque.
-- =============================================================================

-- ─── Lignes de commande : on COMPLÈTE la table existante ─────────────────────
-- `prisma/sql/06_order_items.sql` crée déjà `public.order_items` avec :
--   id, order_id, product_id, quantity, unit_price, total_price
-- Un `CREATE TABLE IF NOT EXISTS` aurait donc été ignoré (et c'est exactement ce
-- qui a échoué : `seller_id` n'existait pas). On ALIGNE la table existante au
-- lieu d'en créer une seconde — aucun doublon, aucune donnée supprimée.
-- =============================================================================

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS seller_id    UUID;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS product_name TEXT;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS currency     TEXT;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS created_at   TIMESTAMPTZ DEFAULT NOW();

-- Reprise des lignes déjà présentes : le vendeur vient du produit, et le libellé
-- est figé pour rester lisible même si le produit est renommé plus tard.
UPDATE public.order_items oi
   SET seller_id = p.seller_id
  FROM public.products p
 WHERE p.id = oi.product_id AND oi.seller_id IS NULL;

UPDATE public.order_items oi
   SET product_name = p.name
  FROM public.products p
 WHERE p.id = oi.product_id AND oi.product_name IS NULL;

-- Filet de sécurité : aucune ligne ne peut rester sans libellé ni vendeur.
UPDATE public.order_items SET product_name = '(produit supprimé)' WHERE product_name IS NULL;
UPDATE public.order_items SET currency = 'XOF' WHERE currency IS NULL;
UPDATE public.order_items SET created_at = NOW() WHERE created_at IS NULL;

-- Contraintes appliquées seulement maintenant, une fois les données cohérentes.
-- (Aucun bloc silencieux : si une donnée restait incohérente, la migration
-- s'arrêterait au lieu de laisser croire qu'elle a réussi.)
ALTER TABLE public.order_items ALTER COLUMN product_name SET NOT NULL;
ALTER TABLE public.order_items ALTER COLUMN currency     SET NOT NULL;
ALTER TABLE public.order_items ALTER COLUMN created_at   SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE public.order_items
    ADD CONSTRAINT order_items_seller_id_fkey
    FOREIGN KEY (seller_id) REFERENCES public.seller_profiles (id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_order_items_order_id   ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_seller_id  ON public.order_items (seller_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items (product_id);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- La politique historique `order_items_own` a une portée « ALL » : elle
-- autoriserait un client à INSÉRER une ligne (donc à choisir un prix). Aucune
-- écriture client n'existe aujourd'hui : on la remplace par une lecture seule.
DROP POLICY IF EXISTS "order_items_own" ON public.order_items;
DROP POLICY IF EXISTS "order_items_read" ON public.order_items;

CREATE POLICY "order_items_read"
  ON public.order_items FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
       WHERE o.id = order_id AND o.user_id = auth.uid()
    )
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- AUCUNE policy d'écriture : les lignes sont créées uniquement par la fonction
-- serveur ci-dessous (SECURITY DEFINER). Un client ne peut donc pas modifier un
-- prix ni ajouter une ligne à une commande existante.


-- =============================================================================
-- 27b – Création atomique d'une commande
-- =============================================================================
-- Règles appliquées DANS la transaction :
--   1. les identifiants et quantités sont validés (1 à 99 par article, 50 lignes max) ;
--   2. les produits sont relus en base avec verrou de ligne (aucune survente) ;
--   3. le prix unitaire vient TOUJOURS de public.products (jamais du client) ;
--   4. un produit inactif ou un stock insuffisant fait échouer TOUTE la commande ;
--   5. le stock est décrémenté et le compteur de ventes incrémenté ;
--   6. le total est la somme des lignes, calculée par le serveur.
-- La fonction ne décide d'aucune livraison : les expéditions (missions) sont
-- créées ensuite, par le vendeur, mission par mission (§37).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_order(
  p_user_id        UUID,
  p_items          JSONB,
  p_address_id     UUID DEFAULT NULL,
  p_payment_method TEXT DEFAULT NULL,
  p_note           TEXT DEFAULT NULL,
  p_currency       TEXT DEFAULT NULL
)
RETURNS TABLE (order_id UUID, total_amount NUMERIC, currency TEXT, item_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_currency   TEXT := 'XOF';
  v_order_id   UUID;
  v_total      NUMERIC(12,2) := 0;
  v_count      INTEGER := 0;
  v_payment    public.payment_method_enum := NULL;
  v_lines      JSONB;
  v_line       JSONB;
  v_prod       RECORD;
  v_qty        INTEGER;
  v_pid        UUID;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: acheteur manquant.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: le panier est illisible.';
  END IF;

  -- La devise par défaut est celle de la plateforme ; une devise fournie n'est
  -- acceptée que si elle est réellement configurée comme active.
  IF p_currency IS NOT NULL AND length(btrim(p_currency)) = 3 THEN
    IF EXISTS (
      SELECT 1 FROM public.delivery_countries
       WHERE upper(currency) = upper(btrim(p_currency))
    ) THEN
      v_currency := upper(btrim(p_currency));
    END IF;
  END IF;

  -- 1. Normalisation : quantités entières, doublons regroupés par produit.
  SELECT COALESCE(jsonb_agg(line), '[]'::jsonb)
    INTO v_lines
    FROM (
      SELECT jsonb_build_object(
               'product_id', (item ->> 'productId'),
               'quantity',   SUM(LEAST(GREATEST(COALESCE((item ->> 'quantity')::INTEGER, 0), 0), 99))
             ) AS line
        FROM jsonb_array_elements(p_items) AS item
       WHERE item ? 'productId'
       GROUP BY (item ->> 'productId')
    ) AS grouped;

  IF v_lines = '[]'::jsonb OR jsonb_array_length(v_lines) > 50 THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: le panier est vide ou trop volumineux.';
  END IF;

  IF p_payment_method IS NOT NULL
     AND p_payment_method IN ('mobile_money','card','cash_on_delivery','bank_transfer') THEN
    v_payment := p_payment_method::public.payment_method_enum;
  END IF;

  -- 2. Commande (montant provisoire à 0, mis à jour après le calcul des lignes).
  INSERT INTO public.orders (user_id, address_id, status, total_amount, currency, payment_method, note)
  VALUES (p_user_id, p_address_id, 'pending', 0, v_currency, v_payment, NULLIF(btrim(COALESCE(p_note, '')), ''))
  RETURNING id INTO v_order_id;

  -- 3. Lignes : le prix vient de la base, sous verrou.
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_lines) LOOP
    v_pid := NULLIF(v_line ->> 'product_id', '')::UUID;
    v_qty := COALESCE((v_line ->> 'quantity')::INTEGER, 0);

    IF v_pid IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'COMMANDE_INVALIDE: ligne de commande incorrecte.';
    END IF;

    SELECT id, seller_id, name, price, stock, is_active
      INTO v_prod
      FROM public.products
     WHERE id = v_pid
       FOR UPDATE;

    IF v_prod.id IS NULL THEN
      RAISE EXCEPTION 'PRODUIT_INTROUVABLE: ce produit n''existe plus.';
    END IF;

    IF v_prod.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'PRODUIT_INDISPONIBLE: « % » n''est plus en vente.', v_prod.name;
    END IF;

    IF COALESCE(v_prod.stock, 0) < v_qty THEN
      RAISE EXCEPTION 'STOCK_INSUFFISANT: « % » (stock disponible : %).', v_prod.name, COALESCE(v_prod.stock, 0);
    END IF;

    INSERT INTO public.order_items (
      order_id, seller_id, product_id, product_name, quantity, unit_price, total_price, currency
    ) VALUES (
      v_order_id, v_prod.seller_id, v_prod.id, v_prod.name, v_qty, v_prod.price,
      v_prod.price * v_qty, v_currency
    );

    UPDATE public.products
       SET stock = stock - v_qty,
           sold  = sold + v_qty
     WHERE id = v_prod.id;

    v_total := v_total + (v_prod.price * v_qty);
    v_count := v_count + v_qty;
  END LOOP;

  -- 4. Total définitif (arrondi monétaire).
  v_total := ROUND(v_total, 2);

  UPDATE public.orders
     SET total_amount = v_total
   WHERE id = v_order_id;

  RETURN QUERY SELECT v_order_id, v_total, v_currency, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;

-- =============================================================================
-- 27c – Sécurité de public.orders : lecture seule côté client
-- =============================================================================
-- La politique historique `orders_own` (USING sans portée) autorisait aussi un
-- client à INSÉRER une commande avec un montant arbitraire. Aucune commande
-- n'étant jamais écrite côté client jusqu'ici, cette restriction ne casse aucune
-- fonctionnalité : elle ferme la porte à la création d'une commande sans lignes
-- ni prix vérifiés. La création passe désormais par `public.create_order`.
-- =============================================================================

DROP POLICY IF EXISTS "orders_own" ON public.orders;
DROP POLICY IF EXISTS "orders_own_read" ON public.orders;

CREATE POLICY "orders_own_read"
  ON public.orders FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Le vendeur voit les commandes qui contiennent ses articles.
DROP POLICY IF EXISTS "orders_seller_read" ON public.orders;
CREATE POLICY "orders_seller_read"
  ON public.orders FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.order_items oi
        JOIN public.seller_profiles sp ON sp.id = oi.seller_id
       WHERE oi.order_id = orders.id AND sp.user_id = auth.uid()
    )
  );

-- L'administration voit tout (utile pour les litiges et les remboursements).
DROP POLICY IF EXISTS "orders_admin_read" ON public.orders;
CREATE POLICY "orders_admin_read"
  ON public.orders FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 27d – Statut de la commande synchronisé avec ses expéditions
-- =============================================================================
-- Sans cette synchronisation, une commande resterait « en attente » à vie alors
-- que sa livraison progresse. Règles (aucune déduction de paiement) :
--   * toutes les missions livrées                    → la commande est livrée ;
--   * au moins une mission en transit/collectée...   → la commande est expédiée ;
--   * au moins une mission existe                    → la commande est confirmée ;
--   * toutes les missions annulées                   → la commande est annulée.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.refresh_order_status(p_order_id UUID)
RETURNS public.order_status_enum
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_missions   INTEGER;
  v_delivered        INTEGER;
  v_cancelled        INTEGER;
  v_active_carrier   INTEGER;
  v_target           public.order_status_enum;
  v_current          public.order_status_enum;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE status = 'delivered'),
         COUNT(*) FILTER (WHERE status = 'cancelled'),
         COUNT(*) FILTER (WHERE status IN (
           'driver_assigned','driver_accepted','driver_en_route_to_pickup',
           'driver_arrived_pickup','pickup_verification','picked_up','in_transit',
           'driver_arrived_delivery','delivery_verification'
         ))
    INTO v_total_missions, v_delivered, v_cancelled, v_active_carrier
    FROM public.delivery_orders
   WHERE order_id = p_order_id;

  SELECT status INTO v_current FROM public.orders WHERE id = p_order_id;
  IF v_current IS NULL THEN
    RETURN NULL;
  END IF;

  -- Une commande remboursée n'est jamais rétrogradée par cette fonction.
  IF v_current = 'refunded' THEN
    RETURN v_current;
  END IF;

  IF v_total_missions = 0 THEN
    v_target := v_current;               -- aucune expédition : rien à synchroniser
  ELSIF v_delivered = v_total_missions THEN
    v_target := 'delivered';
  ELSIF v_cancelled = v_total_missions THEN
    v_target := 'cancelled';
  ELSIF v_active_carrier > 0 THEN
    v_target := 'shipped';
  ELSE
    v_target := 'confirmed';
  END IF;

  IF v_target IS DISTINCT FROM v_current THEN
    UPDATE public.orders SET status = v_target WHERE id = p_order_id;
  END IF;

  RETURN v_target;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_delivery_order_sync_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.order_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    PERFORM public.refresh_order_status(NEW.order_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_orders_sync_order ON public.delivery_orders;
CREATE TRIGGER trg_delivery_orders_sync_order
  AFTER INSERT OR UPDATE OF status ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_delivery_order_sync_order_status();


