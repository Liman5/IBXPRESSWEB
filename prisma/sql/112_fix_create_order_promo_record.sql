-- =============================================================================
-- 112 – CORRECTIF DÉFINITIF de `create_order` (le 500 de POST /api/checkout)
-- A exécuter après 96_live_coupons.sql — remplace et complète 111
--
-- DEUX DÉFAUTS, DEUX CORRECTIFS — un seul fichier à exécuter
--
-- 1) LA CAUSE RÉELLE DU 500 SUR /api/checkout (reproduite sur la base)
--    Appeler `public.create_order(...)` SANS code promo renvoyait :
--      SQLSTATE 55000 : record "v_promo" is not assigned yet
--    Pourquoi : `v_promo` est un RECORD affecté seulement dans le bloc
--    « IF v_code IS NOT NULL », alors que la fin de la fonction le lisait
--    TOUJOURS :
--      live_id = CASE WHEN v_promo.id IS NOT NULL THEN v_promo.live_id ... END
--      source  = CASE WHEN v_promo.live_id IS NOT NULL THEN 'live' ... END
--      IF v_promo.id IS NOT NULL AND v_discount > 0 THEN ...
--    Sans code promo, PostgreSQL refuse de lire un champ d'un RECORD jamais
--    affecté : l'exception annule TOUTE la commande (aucune commande écrite),
--    alors que le GROUPE de paiement, créé avant, reste à 0 FCFA. L'API répond
--    donc 500 « La commande n'a pas pu être enregistrée. Aucun montant n'a été
--    prélevé. » (voir describeOrderDatabaseError).
--    Correctif : deux variables scalaires (`v_promo_id`, `v_promo_live_id`),
--    NULL par défaut, recopiées À L'INTÉRIEUR du bloc promo. Plus aucune lecture
--    de `v_promo` en dehors du bloc où il est affecté.
--
-- 2) L'ERREUR 42702 DÈS QU'UNE DEVISE EST TRANSMISE (défaut latent)
--    `RETURNS TABLE (... currency TEXT ...)` déclare une variable de sortie
--    `currency`, et le contrôle de devise faisait :
--      SELECT 1 FROM public.delivery_countries WHERE upper(currency) = ...
--    `currency` désignait alors à la fois la variable et la colonne → 42702.
--    Correctif : la colonne est qualifiée par un alias (`dc.currency`).
--
--   Le reste de la fonction est IDENTIQUE à la version de 96_live_coupons.sql
--   (même signature, mêmes règles, mêmes messages, mêmes plafonds de coupon) :
--   aucun autre comportement métier n'est modifié.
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
  /*
   * ⚠️ CORRECTIF 112 : `v_promo` (RECORD) n'est affecté QUE s'il y a un code
   * promo. Ces deux scalaires, NULL par défaut, portent les seules valeurs
   * utilisées APRÈS le bloc promo : lire `v_promo` sans l'avoir affecté lève
   * « 55000 record "v_promo" is not assigned yet » et annule la commande.
   */
  v_promo_id      UUID;
  v_promo_live_id UUID;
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

    -- ⚠️ CORRECTIF 112 : on recopie ICI les seules valeurs lues plus bas, hors
    -- du bloc. Sans cela, un panier SANS code promo lit un RECORD non affecté
    -- (55000) et le checkout répond 500 après avoir créé le groupe de paiement.
    v_promo_id      := v_promo.id;
    v_promo_live_id := v_promo.live_id;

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
         -- ⚠️ CORRECTIF 112 : `v_promo_live_id` (NULL si aucun code promo) au
         -- lieu de `v_promo.live_id`, qui n'existe que dans le bloc promo.
         live_id         = v_promo_live_id,
         source          = CASE WHEN v_promo_live_id IS NOT NULL THEN 'live' ELSE 'shop' END
   WHERE id = v_order_id;

  -- 6. Traçabilité : une ligne par utilisation réelle du coupon.
  IF v_promo_id IS NOT NULL AND v_discount > 0 THEN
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
  'Cree une commande (transaction unique) : prix relus en base, livraison et coupon verifies, stock decremente. Migration 112 : (1) plus de 55000 "record v_promo is not assigned yet" quand le panier n''a pas de code promo (v_promo_id / v_promo_live_id), (2) l''appel avec une devise (p_currency) fonctionne : delivery_countries.currency est qualifiee, plus d''erreur 42702.';

-- =============================================================================
-- CONTRÔLE AUTOMATIQUE (aucune écriture, aucune commande créée)
--   A) La fonction installée contient bien les DEUX correctifs.
--   B) L'appel avec une devise n'échoue plus en 42702 : il atteint le contrôle
--      du panier (COMMANDE_INVALIDE sur un panier vide).
--   C) Le panier est vide : aucune commande, aucun stock, aucun coupon touché.
-- =============================================================================
DO $$
DECLARE
  v_src TEXT;
BEGIN
  SELECT p.prosrc
    INTO v_src
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'create_order'
     AND p.pronargs = 7
   LIMIT 1;

  IF v_src IS NULL THEN
    RAISE EXCEPTION 'CONTROLE 112 ECHEC : public.create_order(7 arguments) est introuvable.';
  END IF;

  IF strpos(v_src, 'v_promo_live_id') = 0 THEN
    RAISE EXCEPTION 'CONTROLE 112 ECHEC : le correctif 55000 (v_promo non affecte) n''est pas installé.';
  END IF;

  IF strpos(v_src, 'dc.currency') = 0 THEN
    RAISE EXCEPTION 'CONTROLE 112 ECHEC : la devise (delivery_countries.currency) n''est pas qualifiée.';
  END IF;

  BEGIN
    PERFORM public.create_order(
      p_user_id  => '00000000-0000-0000-0000-000000000000'::UUID,
      p_items    => '[]'::JSONB,
      p_currency => 'XOF'
    );

    RAISE EXCEPTION 'CONTROLE 112 ECHEC : create_order aurait dû refuser un panier vide.';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM LIKE '%panier est vide%' THEN
        RAISE NOTICE 'CONTROLE 112 OK : les deux correctifs sont installés (erreur attendue : %)', SQLERRM;
      ELSE
        RAISE EXCEPTION 'CONTROLE 112 ECHEC (appel avec devise) : % (SQLSTATE %)', SQLERRM, SQLSTATE;
      END IF;
  END;
END;
$$;
