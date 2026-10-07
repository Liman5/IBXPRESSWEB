-- =============================================================================
-- 63 – Devises : le FCFA (XOF) devient la devise de référence de la plateforme
-- A executer apres 62_delivery_fee_cod.sql
--
-- PROBLEME CORRIGE
--   Les prix etaient saisis et affiches en dollars ($) tandis que les commandes,
--   les factures et la livraison etaient enregistrees en FCFA (XOF) : deux
--   devises cohabitaient sur un meme ecran, sans que l'on sache laquelle
--   s'appliquait. La colonne `products.currency` n'existait meme pas.
--
-- DECISION
--   1. la devise de REFERENCE est le FCFA (XOF) : tous les montants sont
--      desormais STOCKES en XOF (produits, commandes, factures, livraison) ;
--   2. les montants historiques sont CONVERTIS avec les taux de reference de
--      `app/lib/currency.js` (meme table de taux des deux cotes : aucun montant
--      n'est perdu, aucune valeur n'est inventee) ;
--   3. chaque profil porte sa devise d'AFFICHAGE (`profiles.preferred_currency`,
--      FCFA par defaut) : les ecrans convertissent a l'affichage, la base reste
--      en FCFA. Choisie a l'inscription, modifiable dans les Parametres.
--
-- RE-EXECUTION SANS DANGER
--   Chaque conversion ne s'applique qu'aux lignes dont la devise n'est PAS encore
--   'XOF' (ou NULL pour les tables qui n'avaient pas de devise). Un second passage
--   ne modifie donc aucun montant.
--
-- TAUX DE REFERENCE (combien de XOF vaut 1 unite)
--   XAF 1 | EUR 655.957 (parite fixe officielle) | USD 623.16 | GBP 759.95
--   CHF 684.79 | CAD 458.21 | MAD 59.35 | DZD 4.65 | TND 200.5 | EGP 12.6
--   GHS 40.2 | NGN 0.4 | ZAR 34.1 | KES 4.82 | GNF 0.072 | CDF 0.22
-- =============================================================================

-- ─── 1. Devise d'affichage du profil ────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_currency TEXT NOT NULL DEFAULT 'XOF';

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_preferred_currency_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_preferred_currency_check
  CHECK (preferred_currency IN (
    'XOF','XAF','EUR','USD','GBP','CHF','CAD','MAD',
    'DZD','TND','EGP','GHS','NGN','ZAR','KES','GNF','CDF'
  ));

COMMENT ON COLUMN public.profiles.preferred_currency IS
  'Devise d''AFFICHAGE choisie par l''utilisateur (inscription ou Parametres). Les montants restent stockes en XOF.';

-- ─── 2. Inscription : la devise choisie est reprise dans le profil ──────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_currency TEXT;
BEGIN
  -- Devise envoyee par l'ecran d'inscription (metadonnees Supabase) ; toute
  -- valeur hors liste retombe sur le FCFA plutot que d'etre stockee telle quelle.
  v_currency := upper(btrim(COALESCE(NEW.raw_user_meta_data->>'currency', 'XOF')));
  IF v_currency NOT IN (
    'XOF','XAF','EUR','USD','GBP','CHF','CAD','MAD',
    'DZD','TND','EGP','GHS','NGN','ZAR','KES','GNF','CDF'
  ) THEN
    v_currency := 'XOF';
  END IF;

  INSERT INTO public.profiles (id, email, full_name, avatar_url, preferred_currency)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url',
    v_currency
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ─── 3. Prix des produits : colonne devise + conversion USD -> XOF ──────────
-- `products` n'avait AUCUNE devise : les prix etaient saisis en dollars (l'ecran
-- vendeur affichait « Prix (USD) »). On convertit donc ces montants en FCFA et on
-- ajoute la colonne, afin qu'un prix enregistre ne soit plus jamais ambigu.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS currency TEXT;

UPDATE public.products
SET price     = ROUND(price * 623.16, 2),
    old_price = CASE WHEN old_price IS NULL THEN NULL ELSE ROUND(old_price * 623.16, 2) END,
    currency  = 'XOF'
WHERE currency IS NULL;

ALTER TABLE public.products ALTER COLUMN currency SET DEFAULT 'XOF';
ALTER TABLE public.products ALTER COLUMN currency SET NOT NULL;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_currency_format;
ALTER TABLE public.products ADD CONSTRAINT products_currency_format
  CHECK (char_length(currency) = 3);

COMMENT ON COLUMN public.products.currency IS
  'Devise du prix. FCFA (XOF) depuis la migration 63 : les prix ne sont plus en dollars.';

-- ─── 4. Variantes : memes prix, memes regles ────────────────────────────────
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS currency TEXT;

UPDATE public.product_variants
SET price     = CASE WHEN price IS NULL THEN NULL ELSE ROUND(price * 623.16, 2) END,
    old_price = CASE WHEN old_price IS NULL THEN NULL ELSE ROUND(old_price * 623.16, 2) END,
    currency  = 'XOF'
WHERE currency IS NULL;

ALTER TABLE public.product_variants ALTER COLUMN currency SET DEFAULT 'XOF';
ALTER TABLE public.product_variants ALTER COLUMN currency SET NOT NULL;

COMMENT ON COLUMN public.product_variants.currency IS
  'Devise du prix de la variante. FCFA (XOF) depuis la migration 63.';

-- ─── 5. Tables qui portaient deja une devise : conversion vers le FCFA ──────
-- Les taux sont IDENTIQUES a ceux de `app/lib/currency.js`. Seules les lignes dont
-- la devise n'est pas encore le FCFA sont converties (le script est donc
-- re-executable sans doubler les montants).
--
-- La table de taux est TEMPORAIRE : elle vit le temps du script et est supprimee
-- a la fin (aucun objet persistant ajoute a la base par cette migration).
DROP TABLE IF EXISTS ibx_xof_rates;

CREATE TEMP TABLE ibx_xof_rates (code TEXT PRIMARY KEY, xof_per_unit NUMERIC NOT NULL);

INSERT INTO ibx_xof_rates (code, xof_per_unit) VALUES
  ('XAF', 1),      ('EUR', 655.957), ('USD', 623.16), ('GBP', 759.95),
  ('CHF', 684.79), ('CAD', 458.21),  ('MAD', 59.35),  ('DZD', 4.65),
  ('TND', 200.5),  ('EGP', 12.6),    ('GHS', 40.2),   ('NGN', 0.4),
  ('ZAR', 34.1),   ('KES', 4.82),    ('GNF', 0.072),  ('CDF', 0.22);

-- 5.1 Commandes
UPDATE public.orders o
SET total_amount = ROUND(o.total_amount * r.xof_per_unit, 2),
    cod_amount   = CASE WHEN o.cod_amount IS NULL THEN NULL
                        ELSE ROUND(o.cod_amount * r.xof_per_unit, 2) END,
    currency     = 'XOF'
FROM ibx_xof_rates r
WHERE upper(o.currency) = r.code;

-- 5.2 Lignes de commande (elles portent leur propre devise)
UPDATE public.order_items i
SET unit_price  = ROUND(i.unit_price * r.xof_per_unit, 2),
    total_price = ROUND(i.total_price * r.xof_per_unit, 2),
    currency    = 'XOF'
FROM ibx_xof_rates r
WHERE upper(i.currency) = r.code;

-- 5.3 Factures du chat
UPDATE public.chat_invoices v
SET product_amount = ROUND(v.product_amount * r.xof_per_unit, 2),
    delivery_fee   = ROUND(v.delivery_fee * r.xof_per_unit, 2),
    additional_fee = ROUND(v.additional_fee * r.xof_per_unit, 2),
    discount       = ROUND(v.discount * r.xof_per_unit, 2),
    total_amount   = ROUND(v.total_amount * r.xof_per_unit, 2),
    currency       = 'XOF'
FROM ibx_xof_rates r
WHERE upper(v.currency) = r.code;

-- 5.4 Tarifs de livraison du vendeur (forfaits, prix au km / au kg)
UPDATE public.delivery_rates d
SET flat_amount  = CASE WHEN d.flat_amount IS NULL THEN NULL ELSE ROUND(d.flat_amount * r.xof_per_unit, 2) END,
    base_amount  = CASE WHEN d.base_amount IS NULL THEN NULL ELSE ROUND(d.base_amount * r.xof_per_unit, 2) END,
    price_per_km = CASE WHEN d.price_per_km IS NULL THEN NULL ELSE ROUND(d.price_per_km * r.xof_per_unit, 2) END,
    price_per_kg = CASE WHEN d.price_per_kg IS NULL THEN NULL ELSE ROUND(d.price_per_kg * r.xof_per_unit, 2) END,
    min_amount   = CASE WHEN d.min_amount IS NULL THEN NULL ELSE ROUND(d.min_amount * r.xof_per_unit, 2) END,
    max_amount   = CASE WHEN d.max_amount IS NULL THEN NULL ELSE ROUND(d.max_amount * r.xof_per_unit, 2) END,
    currency     = 'XOF'
FROM ibx_xof_rates r
WHERE upper(d.currency) = r.code;

-- 5.5 Reglages de livraison du vendeur (seuil de livraison offerte)
UPDATE public.seller_delivery_settings s
SET free_delivery_above = CASE WHEN s.free_delivery_above IS NULL THEN NULL
                               ELSE ROUND(s.free_delivery_above * r.xof_per_unit, 2) END,
    currency            = 'XOF'
FROM ibx_xof_rates r
WHERE upper(s.currency) = r.code;

-- 5.6 Missions de livraison
-- ⚠️ Le trigger `trg_delivery_orders_protect_snapshot` interdit de toucher aux
-- montants d'une mission confirmee lorsqu'aucun JWT n'est present (cas de
-- l'editeur SQL). Il est donc DESACTIVE le temps de la conversion, puis remis.
ALTER TABLE public.delivery_orders DISABLE TRIGGER trg_delivery_orders_protect_snapshot;

UPDATE public.delivery_orders m
SET parcel_value   = ROUND(m.parcel_value * r.xof_per_unit, 2),
    product_amount = ROUND(m.product_amount * r.xof_per_unit, 2),
    delivery_fee   = CASE WHEN m.delivery_fee IS NULL THEN NULL ELSE ROUND(m.delivery_fee * r.xof_per_unit, 2) END,
    platform_fee   = CASE WHEN m.platform_fee IS NULL THEN NULL ELSE ROUND(m.platform_fee * r.xof_per_unit, 2) END,
    seller_amount  = CASE WHEN m.seller_amount IS NULL THEN NULL ELSE ROUND(m.seller_amount * r.xof_per_unit, 2) END,
    driver_amount  = CASE WHEN m.driver_amount IS NULL THEN NULL ELSE ROUND(m.driver_amount * r.xof_per_unit, 2) END,
    quote_amount   = CASE WHEN m.quote_amount IS NULL THEN NULL ELSE ROUND(m.quote_amount * r.xof_per_unit, 2) END,
    currency       = 'XOF'
FROM ibx_xof_rates r
WHERE upper(m.currency) = r.code;

ALTER TABLE public.delivery_orders ENABLE TRIGGER trg_delivery_orders_protect_snapshot;

-- 5.7 Expeditions de commande (mode de livraison retenu, devis)
UPDATE public.order_deliveries d
SET amount       = CASE WHEN d.amount IS NULL THEN NULL ELSE ROUND(d.amount * r.xof_per_unit, 2) END,
    quote_amount = CASE WHEN d.quote_amount IS NULL THEN NULL ELSE ROUND(d.quote_amount * r.xof_per_unit, 2) END,
    currency     = 'XOF'
FROM ibx_xof_rates r
WHERE upper(d.currency) = r.code;

-- 5.8 Remunerations des livreurs
UPDATE public.delivery_payouts p
SET amount   = ROUND(p.amount * r.xof_per_unit, 2),
    currency = 'XOF'
FROM ibx_xof_rates r
WHERE upper(p.currency) = r.code;

-- 5.9 Paniers de commande groupes
UPDATE public.checkout_groups g
SET total_amount    = ROUND(g.total_amount * r.xof_per_unit, 2),
    discount_amount = ROUND(g.discount_amount * r.xof_per_unit, 2),
    currency        = 'XOF'
FROM ibx_xof_rates r
WHERE upper(g.currency) = r.code;

-- ─── 6. Nettoyage : la table de taux temporaire ne doit rien laisser ────────
DROP TABLE IF EXISTS ibx_xof_rates;

-- ─── 7. Controles (relecture seule, a executer a la demande) ────────────────
-- Aucun montant de commande ne doit plus porter une devise autre que le FCFA.
-- (Le catalogue des pays garde la devise LOCALE de chaque pays : c'est legitime,
-- c'est une information sur le pays, pas un montant facture.)
--
--   SELECT 'products' AS t, currency, COUNT(*) FROM public.products GROUP BY currency
--   UNION ALL SELECT 'orders', currency, COUNT(*) FROM public.orders GROUP BY currency
--   UNION ALL SELECT 'order_items', currency, COUNT(*) FROM public.order_items GROUP BY currency
--   UNION ALL SELECT 'chat_invoices', currency, COUNT(*) FROM public.chat_invoices GROUP BY currency
--   UNION ALL SELECT 'delivery_rates', currency, COUNT(*) FROM public.delivery_rates GROUP BY currency
--   UNION ALL SELECT 'order_deliveries', currency, COUNT(*) FROM public.order_deliveries GROUP BY currency
--   UNION ALL SELECT 'delivery_orders', currency, COUNT(*) FROM public.delivery_orders GROUP BY currency
--   UNION ALL SELECT 'delivery_payouts', currency, COUNT(*) FROM public.delivery_payouts GROUP BY currency
--   UNION ALL SELECT 'checkout_groups', currency, COUNT(*) FROM public.checkout_groups GROUP BY currency
--   ORDER BY 1, 2;
--
-- Devise des profils (le FCFA doit dominer) :
--   SELECT preferred_currency, COUNT(*) FROM public.profiles GROUP BY preferred_currency;
--
-- NB : `seller_shop_settings.free_delivery_above` (reglages de l'ancienne boutique)
-- n'est PAS convertie : cette table ne porte aucune devise, la devise d'origine de
-- ces montants ne peut donc pas etre etablie. Ce champ n'est plus alimente par
-- l'interface — les seuils vivent dans `seller_delivery_settings`, converti en 5.5.
