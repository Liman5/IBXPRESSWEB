-- =============================================================================
-- 47 – Codes promo : la remise est enfin APPLIQUÉE à la commande.
-- =============================================================================
-- Constat (25/09/2026) :
--   * le vendeur crée de VRAIS codes promo (`seller_promos`, `promo_type =
--     'coupon'`, `code`, `discount`, `min_order`, `product_ids`, `end_date`) ;
--   * mais `public.create_order` ne lisait AUCUN code et la table `orders`
--     n'avait AUCUNE colonne de remise : le total facturé restait le prix plein
--     (le champ « code promo » du site web était purement décoratif, et le
--     mobile n'en avait pas du tout).
--
-- Cette migration :
--   1. ajoute `orders.promo_code` et `orders.discount_amount` ;
--   2. remplace `public.create_order` par une version qui VALIDE le code en base
--      (existe, actif, non expiré, type « coupon », montant minimum atteint,
--      produits réellement présents dans le panier) et applique la remise en
--      pourcentage au sous-total éligible du vendeur concerné.
--
-- La remise n'est JAMAIS fournie par le client : seul le code est transmis, et
-- le montant est recalculé ici, dans la même transaction que la commande.
--
-- ⚠️ Installation existante : exécuter ce fichier dans Supabase → SQL Editor.
-- =============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Une remise ne peut jamais être négative (le plafond au total est appliqué au §5).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_discount_amount_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_discount_amount_check CHECK (discount_amount >= 0);
  END IF;
END $$;

COMMENT ON COLUMN public.orders.promo_code IS
  'Code promo réellement appliqué (seller_promos.code), NULL si aucun.';
COMMENT ON COLUMN public.orders.discount_amount IS
  'Remise réellement appliquée au total (0 si aucun code promo valide).';

-- L'ancienne signature (sans code promo) est retirée : il ne reste qu'UNE
-- version, dont le dernier paramètre a une valeur par défaut. Les appels à
-- 6 arguments continuent donc de fonctionner à l'identique.
DROP FUNCTION IF EXISTS public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_order(
  p_user_id        UUID,
  p_items          JSONB,
  p_address_id     UUID DEFAULT NULL,
  p_payment_method TEXT DEFAULT NULL,
  p_note           TEXT DEFAULT NULL,
  p_currency       TEXT DEFAULT NULL,
  p_promo_code     TEXT DEFAULT NULL
)
RETURNS TABLE (
  order_id        UUID,
  total_amount    NUMERIC,
  currency        TEXT,
  item_count      INTEGER,
  discount_amount NUMERIC
)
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
  v_code       TEXT;
  v_promo      RECORD;
  v_eligible   NUMERIC(12,2) := 0;
  v_discount   NUMERIC(12,2) := 0;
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

  -- 4. Code promo : relu et vérifié EN BASE (le client ne transmet qu'un code).
  v_code := NULLIF(upper(btrim(COALESCE(p_promo_code, ''))), '');

  IF v_code IS NOT NULL THEN
    SELECT * INTO v_promo
      FROM public.seller_promos
     WHERE upper(btrim(COALESCE(code, ''))) = v_code
       AND is_active IS TRUE
       AND promo_type = 'coupon'
     ORDER BY updated_at DESC
     LIMIT 1;

    IF v_promo.id IS NULL THEN
      RAISE EXCEPTION 'CODE_PROMO_INVALIDE: ce code promo n''existe pas ou n''est plus actif.';
    END IF;

    IF v_promo.end_date IS NOT NULL AND v_promo.end_date < CURRENT_DATE THEN
      RAISE EXCEPTION 'CODE_PROMO_EXPIRE: ce code promo a expiré le %.',
        to_char(v_promo.end_date, 'DD/MM/YYYY');
    END IF;

    -- Sous-total éligible : articles du vendeur concerné et, si le code cible des
    -- produits précis, uniquement ceux-là.
    SELECT COALESCE(SUM(oi.total_price), 0)
      INTO v_eligible
      FROM public.order_items oi
     WHERE oi.order_id = v_order_id
       AND oi.seller_id = v_promo.seller_id
       AND (
         v_promo.product_ids IS NULL
         OR cardinality(v_promo.product_ids) = 0
         OR oi.product_id = ANY (v_promo.product_ids)
       );

    IF v_eligible <= 0 THEN
      RAISE EXCEPTION 'CODE_PROMO_INVALIDE: ce code ne s''applique à aucun article de votre panier.';
    END IF;

    IF v_eligible < COALESCE(v_promo.min_order, 0) THEN
      RAISE EXCEPTION 'CODE_PROMO_MINIMUM: ce code demande un minimum de % (articles concernés : %).',
        v_promo.min_order, v_eligible;
    END IF;

    v_discount := ROUND(v_eligible * COALESCE(v_promo.discount, 0) / 100.0, 2);
    IF v_discount > v_total THEN
      v_discount := v_total;
    END IF;
  END IF;

  -- 5. Total définitif (arrondi monétaire), remise déduite.
  v_total := ROUND(v_total - v_discount, 2);
  IF v_total < 0 THEN
    v_total := 0;
  END IF;

  UPDATE public.orders
     SET total_amount    = v_total,
         discount_amount = v_discount,
         promo_code      = v_code
   WHERE id = v_order_id;

  RETURN QUERY SELECT v_order_id, v_total, v_currency, v_count, v_discount;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
