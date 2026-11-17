-- =============================================================================
-- 111 – CORRECTIF : `create_order` échouait dès qu'une devise était transmise
-- A exécuter après 96_live_coupons.sql
--
-- ⚠️ SUPERSÉDÉE PAR 112 : ce correctif est INCLUS dans
--    `112_fix_create_order_promo_record.sql`, qui corrige EN PLUS la cause
--    réelle du 500 sur POST /api/checkout (SQLSTATE 55000 :
--    record "v_promo" is not assigned yet, quand le panier n'a pas de code
--    promo). Si vous n'avez pas encore exécuté ce fichier, exécutez 112
--    uniquement. Si vous l'avez déjà exécuté, exécutez 112 : elle remplace la
--    fonction et ajoute le second correctif (aucun conflit).
--
-- LE BUG (reproduit sur la base de production)
--   Appeler `public.create_order(..., p_currency => 'XOF')` renvoyait TOUJOURS :
--     ERREUR 42702 : column reference "currency" is ambiguous
--   Conséquence côté API : le checkout répondait 500
--   « La commande n'a pas pu être enregistrée. Aucun montant n'a été prélevé. »
--
--   Pourquoi : la fonction déclare une variable de SORTIE nommée `currency`
--   (RETURNS TABLE ... currency TEXT ...). Or le contrôle de la devise fait :
--       SELECT 1 FROM public.delivery_countries
--        WHERE upper(currency) = upper(btrim(p_currency))
--   `currency` désigne alors à la fois la variable de sortie et la colonne de
--   `delivery_countries` : PostgreSQL refuse (42702).
--
-- LE CORRECTIF
--   Une seule chose change : la colonne est qualifiée par un alias de table
--       SELECT 1 FROM public.delivery_countries dc
--        WHERE upper(dc.currency) = upper(btrim(p_currency))
--
--   Le reste de la fonction est IDENTIQUE à la version de 96_live_coupons.sql
--   (même signature, mêmes règles, mêmes messages, mêmes plafonds de coupon) :
--   aucun comportement métier n'est modifié.
--
--   Remarque : `wallet` n'est volontairement PAS ajouté à la liste des moyens
--   de paiement castés ici (comportement inchangé : la commande est créée avec
--   `payment_method = NULL`, puis `wallet_charge_order` la marque `wallet`).
-- =============================================================================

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

  -- ⚠️ CORRECTIF 111 : `dc.currency` (et non `currency`) — sans cet alias, le nom
  -- est ambigu avec la variable de sortie `currency` et l'appel échoue en 42702.
  IF p_currency IS NOT NULL AND length(btrim(p_currency)) = 3 THEN
    IF EXISTS (
      SELECT 1 FROM public.delivery_countries dc
       WHERE upper(dc.currency) = upper(btrim(p_currency))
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

-- Droits inchangés : la fonction n'est exécutable que par le serveur.
REVOKE ALL ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

COMMENT ON FUNCTION public.create_order(UUID, JSONB, UUID, TEXT, TEXT, TEXT, TEXT) IS
  'Cree une commande (transaction unique) : prix relus en base, livraison et coupon verifies, stock decremente. Depuis la migration 111, l''appel avec une devise (p_currency) fonctionne : la colonne delivery_countries.currency est qualifiee, plus d''erreur 42702 "column reference currency is ambiguous".';

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture)
--   Avant 111 : l'appel ci-dessous levait « column reference "currency" is
--   ambiguous » (SQLSTATE 42702) et le checkout répondait 500.
--   Après 111 : il doit lever COMMANDE_INVALIDE (« panier vide ») — preuve que
--   la fonction accepte la devise et va jusqu'au contrôle du panier.
--   Le panier est vide : aucune commande, aucun stock, aucun coupon n'est touché.
-- =============================================================================
DO $$
BEGIN
  PERFORM public.create_order(
    p_user_id  => '00000000-0000-0000-0000-000000000000'::UUID,
    p_items    => '[]'::JSONB,
    p_currency => 'XOF'
  );

  RAISE EXCEPTION 'CONTROLE 111: create_order aurait dû refuser un panier vide.';
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE '%panier est vide%' THEN
      RAISE NOTICE 'CONTROLE 111 OK : create_order accepte la devise (erreur attendue : %)', SQLERRM;
    ELSE
      RAISE EXCEPTION 'CONTROLE 111 ECHEC : % (SQLSTATE %)', SQLERRM, SQLSTATE;
    END IF;
END;
$$;
