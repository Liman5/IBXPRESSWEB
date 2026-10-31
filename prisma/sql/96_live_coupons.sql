-- =============================================================================
-- 96 – Coupons du live et commandes rattachées au direct (Phase 4 / 5).
-- =============================================================================
-- Objectif : un vendeur crée un coupon POUR SON LIVE (code, remise en %, nombre
-- d'utilisations maximum, minimum de panier). Le coupon est un `seller_promos`
-- ordinaire — on ne duplique PAS le moteur de remise — auquel on ajoute :
--   * `live_id` : le live auquel il appartient ;
--   * `max_uses` : plafond global (NULL = illimité) ;
--   * `max_uses_per_buyer` : plafond par acheteur (défaut 1).
--
-- `create_order` est remplacé par une version qui :
--   1. verrouille la ligne du code (`FOR UPDATE`) → plus de dépassement en cas
--      d'achats simultanés ;
--   2. refuse au-delà de `max_uses` et de `max_uses_per_buyer` ;
--   3. enregistre chaque utilisation dans `live_coupon_redemptions` ;
--   4. rattache la commande au live (`orders.live_id`, `orders.source = 'live'`).
--
-- La signature de `create_order` NE CHANGE PAS (7 paramètres, tous les appels
-- existants restent valides) : le rattachement au live se déduit du code.
--
-- ⚠️ Installation : exécuter ce fichier dans Supabase → SQL Editor.
-- =============================================================================

-- 1. Coupons rattachés à un live -------------------------------------------------
ALTER TABLE public.seller_promos
  ADD COLUMN IF NOT EXISTS live_id UUID REFERENCES public.live_sessions (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS max_uses INTEGER,
  ADD COLUMN IF NOT EXISTS max_uses_per_buyer INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_promos_max_uses_check'
  ) THEN
    ALTER TABLE public.seller_promos
      ADD CONSTRAINT seller_promos_max_uses_check
      CHECK (max_uses IS NULL OR max_uses > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_promos_max_uses_per_buyer_check'
  ) THEN
    ALTER TABLE public.seller_promos
      ADD CONSTRAINT seller_promos_max_uses_per_buyer_check
      CHECK (max_uses_per_buyer > 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_seller_promos_live
  ON public.seller_promos (live_id)
  WHERE live_id IS NOT NULL;

COMMENT ON COLUMN public.seller_promos.live_id IS
  'Live auquel ce coupon est rattaché (NULL = coupon de boutique classique).';
COMMENT ON COLUMN public.seller_promos.max_uses IS
  'Nombre maximum d''utilisations du coupon (NULL = illimité).';
COMMENT ON COLUMN public.seller_promos.max_uses_per_buyer IS
  'Nombre maximum d''utilisations par acheteur (défaut 1).';

-- 2. Utilisations réelles --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.live_coupon_redemptions (
  id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  promo_id        UUID        NOT NULL REFERENCES public.seller_promos (id) ON DELETE CASCADE,
  order_id        UUID        NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  buyer_id        UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  seller_id       UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  live_id         UUID        REFERENCES public.live_sessions (id) ON DELETE SET NULL,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (promo_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_live_coupon_redemptions_promo
  ON public.live_coupon_redemptions (promo_id, buyer_id);
CREATE INDEX IF NOT EXISTS idx_live_coupon_redemptions_live
  ON public.live_coupon_redemptions (live_id);

-- Aucune politique : table privée, écrite par la fonction SECURITY DEFINER
-- ci-dessous ou par le client service_role côté serveur.
ALTER TABLE public.live_coupon_redemptions ENABLE ROW LEVEL SECURITY;

-- 3. Commandes rattachées au live ------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS live_id UUID REFERENCES public.live_sessions (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'shop';

CREATE INDEX IF NOT EXISTS idx_orders_live ON public.orders (live_id) WHERE live_id IS NOT NULL;

COMMENT ON COLUMN public.orders.live_id IS
  'Live pendant lequel la commande a été passée (via un coupon du live).';
COMMENT ON COLUMN public.orders.source IS
  'Origine de la commande : ''shop'' (boutique) ou ''live'' (direct).';

-- 4. create_order v3 : plafonds de coupon, traçabilité, rattachement au live ------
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
  v_used       INTEGER := 0;
  v_used_buyer INTEGER := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: acheteur manquant.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'COMMANDE_INVALIDE: le panier est illisible.';
  END IF;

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
    -- Le verrou sérialise les utilisations simultanées du même code : deux
    -- acheteurs qui valident au même instant ne peuvent pas dépasser le plafond.
    SELECT * INTO v_promo
      FROM public.seller_promos
     WHERE upper(btrim(COALESCE(code, ''))) = v_code
       AND is_active IS TRUE
       AND promo_type = 'coupon'
     ORDER BY updated_at DESC
     LIMIT 1
       FOR UPDATE;

    IF v_promo.id IS NULL THEN
      RAISE EXCEPTION 'CODE_PROMO_INVALIDE: ce code promo n''existe pas ou n''est plus actif.';
    END IF;

    IF v_promo.end_date IS NOT NULL AND v_promo.end_date < CURRENT_DATE THEN
      RAISE EXCEPTION 'CODE_PROMO_EXPIRE: ce code promo a expiré le %.',
        to_char(v_promo.end_date, 'DD/MM/YYYY');
    END IF;

    -- Plafonds (uniquement pour les coupons qui en définissent un).
    IF v_promo.max_uses IS NOT NULL THEN
      SELECT COUNT(*)::INTEGER INTO v_used
        FROM public.live_coupon_redemptions r
       WHERE r.promo_id = v_promo.id;

      IF v_used >= v_promo.max_uses THEN
        RAISE EXCEPTION 'CODE_PROMO_EPUISE: ce code a atteint sa limite d''utilisations (%).',
          v_promo.max_uses;
      END IF;
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_used_buyer
      FROM public.live_coupon_redemptions r
     WHERE r.promo_id = v_promo.id
       AND r.buyer_id = p_user_id;

    IF v_used_buyer >= COALESCE(v_promo.max_uses_per_buyer, 1) THEN
      RAISE EXCEPTION 'CODE_PROMO_DEJA_UTILISE: vous avez déjà utilisé ce code.';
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
         promo_code      = v_code,
         live_id         = CASE WHEN v_promo.id IS NOT NULL THEN v_promo.live_id ELSE NULL END,
         source          = CASE WHEN v_promo.live_id IS NOT NULL THEN 'live' ELSE 'shop' END
   WHERE id = v_order_id;

  -- 6. Traçabilité : une ligne par utilisation réelle du coupon.
  IF v_promo.id IS NOT NULL AND v_discount > 0 THEN
    INSERT INTO public.live_coupon_redemptions (
      promo_id, order_id, buyer_id, seller_id, live_id, discount_amount
    ) VALUES (
      v_promo.id, v_order_id, p_user_id, v_promo.seller_id, v_promo.live_id, v_discount
    );
  END IF;

  RETURN QUERY SELECT v_order_id, v_total, v_currency, v_count, v_discount;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

