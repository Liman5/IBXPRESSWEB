-- =============================================================================
-- 82 – IBXpress Sponsored Banners : régie publicitaire complète
-- A executer apres 81_chat_realtime.sql
--
-- CE QUE CE FICHIER MET EN PLACE
--   Un VERITABLE systeme de publicite, concu AVEC le portefeuille des le depart :
--     * des EMPLACEMENTS (placements) avec leurs DIMENSIONS et leur CAPACITE ;
--     * des CAMPAGNES payees depuis le solde IBXpress (vrai debit au registre,
--       cle d'idempotence : un rejeu ne debite jamais deux fois) ;
--     * la PROGRAMMATION (debut/fin) et une FILE D'ATTENTE quand un emplacement
--       est complet : la campagne suivante s'active TOUTE SEULE ;
--     * une ROTATION automatique entre les campagnes actives d'un emplacement ;
--     * les STATISTIQUES reelles (impressions, clics) — jamais inventees ;
--     * des REGLAGES pilotes par l'administration (prix par 24 h, remises,
--       validation automatique ou manuelle, mode simulation).
--
-- REGLE DE CONCEPTION
--   Aucun solde n'est stocke (comme partout ailleurs) : le debit d'une campagne
--   passe par `ledger_post`, la SEULE porte d'entree de l'argent. Une campagne
--   payee en mode simulation est marquee `is_sandbox` : on peut ainsi purger les
--   donnees de test sans toucher aux campagnes reelles.
--
-- Re-executable sans risque (IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- =============================================================================

-- ─── 1. Autoriser le type de transaction « banner_campaign » ─────────────────
-- `tx_type` porte une contrainte CHECK : on la remplace proprement (on cherche la
-- contrainte existante au lieu de supposer son nom — meme procede que la 71).
DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.ledger_transactions'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%tx_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.ledger_transactions DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END $$;

ALTER TABLE public.ledger_transactions
  ADD CONSTRAINT ledger_transactions_tx_type_check
  CHECK (tx_type IN (
    'deposit',
    'purchase',
    'sale_release',
    'sale_pending',
    'platform_fee',
    'courier_earning',
    'refund',
    'refund_reserve',
    'withdrawal',
    'withdrawal_return',
    'dispute_hold',
    'dispute_release',
    'adjustment',
    'correction',
    'settlement_diff',
    'transfer',
    -- Achat d'une campagne publicitaire : le solde disponible est debite au profit
    -- du compte « commissions » de la plateforme.
    'banner_campaign'
  ));

-- ─── 2. Réglages de la régie (LIGNE UNIQUE, pilotée par l'admin) ─────────────
CREATE TABLE IF NOT EXISTS public.banner_settings (
  id                  INTEGER       PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  currency            TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  -- Prix de reference d'une journee (24 h) : les durees se calculent a partir de la.
  base_price_24h      NUMERIC(14,2) NOT NULL DEFAULT 500 CHECK (base_price_24h >= 0),
  -- Prix explicites par duree. NULL = non fixe : on retombe sur base_price_24h * jours.
  price_1d            NUMERIC(14,2),
  price_2d            NUMERIC(14,2),
  price_3d            NUMERIC(14,2),
  price_4d            NUMERIC(14,2),
  price_5d            NUMERIC(14,2),
  price_7d            NUMERIC(14,2),
  -- Remise appliquee a la duree la plus longue quand aucun prix explicite n'est fixe.
  discount_7d_percent NUMERIC(5,2)  NOT NULL DEFAULT 0
                      CHECK (discount_7d_percent >= 0 AND discount_7d_percent <= 90),
  -- Validation : automatique (la campagne payee part toute seule) ou manuelle.
  auto_approve        BOOLEAN       NOT NULL DEFAULT TRUE,
  -- Capacite atteinte : « queue » = on encaisse et on met en file d'attente ;
  -- « refuse » = on empeche l'achat.
  capacity_mode       TEXT          NOT NULL DEFAULT 'queue'
                      CHECK (capacity_mode IN ('queue','refuse')),
  allow_future_booking BOOLEAN      NOT NULL DEFAULT TRUE,
  max_days            INTEGER       NOT NULL DEFAULT 7 CHECK (max_days BETWEEN 1 AND 90),
  -- Mode simulation : les campagnes payees pendant qu'il est actif sont marquees
  -- `is_sandbox` (memes ecritures, mais identifiables et purgables).
  sandbox_enabled     BOOLEAN       NOT NULL DEFAULT TRUE,
  -- Durees proposees au vendeur (jours).
  offered_days        INTEGER[]     NOT NULL DEFAULT ARRAY[1,2,3,4,5,7],
  updated_by          UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

INSERT INTO public.banner_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_banner_settings_updated_at ON public.banner_settings;
CREATE TRIGGER trg_banner_settings_updated_at
  BEFORE UPDATE ON public.banner_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.banner_settings IS
  'Reglages de la regie publicitaire (prix, remises, validation, simulation). Ligne unique id=1.';

-- ─── 3. Emplacements publicitaires (créés par l'admin) ───────────────────────
-- Chaque emplacement POSSEDE son format : c'est lui qui impose les dimensions de
-- l'image. Le vendeur n'a donc jamais a connaitre un nombre de pixels.
CREATE TABLE IF NOT EXISTS public.banner_placements (
  code                 TEXT          PRIMARY KEY,
  label                TEXT          NOT NULL,
  description          TEXT,
  page                 TEXT          NOT NULL DEFAULT 'home'
                       CHECK (page IN ('home','product','shop','global')),
  width                INTEGER       NOT NULL CHECK (width BETWEEN 100 AND 4000),
  height               INTEGER       NOT NULL CHECK (height BETWEEN 60 AND 4000),
  -- Prix propre a l'emplacement (par 24 h). NULL = prix general des reglages.
  price_24h            NUMERIC(14,2) CHECK (price_24h IS NULL OR price_24h >= 0),
  -- Nombre de campagnes ACTIVES simultanement sur cet emplacement.
  capacity             INTEGER       NOT NULL DEFAULT 5 CHECK (capacity BETWEEN 1 AND 50),
  rotation_mode        TEXT          NOT NULL DEFAULT 'round_robin'
                       CHECK (rotation_mode IN ('round_robin','weighted','random')),
  -- Priorite de diffusion (plus grand = servi plus souvent en mode pondere).
  priority             INTEGER       NOT NULL DEFAULT 1 CHECK (priority BETWEEN 1 AND 10),
  -- Capacite atteinte : herite des reglages si NULL.
  capacity_mode        TEXT          CHECK (capacity_mode IS NULL OR capacity_mode IN ('queue','refuse')),
  allow_future_booking BOOLEAN       NOT NULL DEFAULT TRUE,
  -- NULL = herite des reglages (`banner_settings.auto_approve`).
  auto_approve         BOOLEAN,
  is_active            BOOLEAN       NOT NULL DEFAULT TRUE,
  sort_order           INTEGER       NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_banner_placements_active
  ON public.banner_placements (is_active, sort_order);

DROP TRIGGER IF EXISTS trg_banner_placements_updated_at ON public.banner_placements;
CREATE TRIGGER trg_banner_placements_updated_at
  BEFORE UPDATE ON public.banner_placements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.banner_placements IS
  'Emplacements publicitaires : format (width x height), capacite simultanee, rotation, prix.';

-- Emplacements de depart (le vendeur ne connait que leur NOM, jamais leur taille).
INSERT INTO public.banner_placements
  (code, label, description, page, width, height, price_24h, capacity, rotation_mode, priority, sort_order)
VALUES
  ('HOME_HERO',      'Accueil — Bannière principale', 'Le grand bandeau en haut de la page d''accueil.', 'home',    1200, 400, 500, 5, 'round_robin', 3, 10),
  ('HOME_SECONDARY', 'Accueil — Bannière secondaire', 'Bandeau sous les catégories de l''accueil.',      'home',     800, 300, 350, 6, 'round_robin', 2, 20),
  ('PRODUCT_BANNER', 'Fiche produit — Bandeau',       'Bandeau affiché dans une fiche produit.',         'product', 1000, 250, 400, 5, 'round_robin', 2, 30),
  ('SHOP_BANNER',    'Boutique — Bandeau',            'Bandeau en tête d''une boutique vendeur.',        'shop',    1000, 300, 400, 4, 'round_robin', 2, 40),
  ('MOBILE_HERO',    'Mobile — Bannière principale',  'Bandeau plein largeur sur téléphone.',            'home',     750, 400, 450, 5, 'round_robin', 1, 50)
ON CONFLICT (code) DO NOTHING;

-- ─── 4. Campagnes publicitaires ──────────────────────────────────────────────
-- Une campagne est d'abord CREEE (pending_payment), puis PAYEE (paid) : le debit
-- passe par le registre. Viennent ensuite la validation puis la programmation.
CREATE TABLE IF NOT EXISTS public.banner_campaigns (
  id                  UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  kind                TEXT          NOT NULL DEFAULT 'seller' CHECK (kind IN ('seller','admin')),
  -- Vendeur proprietaire (NULL pour une campagne creee par l'administration).
  seller_id           UUID          REFERENCES public.seller_profiles (id) ON DELETE SET NULL,
  -- Compte DEBITE (portefeuille disponible) : le vendeur, ou l'admin createur.
  payer_id            UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_by          UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,

  placement_code      TEXT          NOT NULL REFERENCES public.banner_placements (code) ON DELETE RESTRICT,

  -- Ce qui est promu : un produit, une boutique, ou une adresse libre.
  objective           TEXT          NOT NULL DEFAULT 'url' CHECK (objective IN ('product','shop','url')),
  product_id          UUID          REFERENCES public.products (id) ON DELETE SET NULL,
  shop_id             UUID          REFERENCES public.seller_profiles (id) ON DELETE SET NULL,
  target_url          TEXT,

  -- Contenu de la publicite.
  cta_type            TEXT          NOT NULL DEFAULT 'discover'
                      CHECK (cta_type IN ('buy_now','view_product','view_shop','discover','learn_more')),
  title               TEXT          NOT NULL,
  subtitle            TEXT,
  badge               TEXT,
  image_url           TEXT          NOT NULL,
  image_original_url  TEXT,
  image_key           TEXT,
  -- Campagne DYNAMIQUE : la banniere relit le prix du produit au moment du rendu.
  is_dynamic          BOOLEAN       NOT NULL DEFAULT FALSE,

  -- Programmation.
  days                INTEGER       NOT NULL CHECK (days BETWEEN 1 AND 90),
  starts_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  ends_at             TIMESTAMPTZ   NOT NULL,
  CONSTRAINT banner_campaigns_window CHECK (ends_at > starts_at),

  -- Prix fige au moment de l'achat (le tarif peut changer ensuite).
  price               NUMERIC(14,2) NOT NULL CHECK (price >= 0),
  currency            TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),

  status              TEXT          NOT NULL DEFAULT 'pending_payment'
                      CHECK (status IN (
                        'draft','pending_payment','paid','pending_review','scheduled',
                        'active','paused','expired','rejected','cancelled'
                      )),
  -- Rang dans la file d'attente quand l'emplacement est complet (1 = premier).
  queue_position      INTEGER,

  wallet_transaction_id UUID        REFERENCES public.ledger_transactions (id) ON DELETE SET NULL,
  idempotency_key     TEXT          UNIQUE,
  is_sandbox          BOOLEAN       NOT NULL DEFAULT FALSE,

  admin_note          TEXT,
  reviewed_by         UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  reviewed_at         TIMESTAMPTZ,

  -- Compteurs REELS, alimentes uniquement par les evenements (migration).
  impressions         BIGINT        NOT NULL DEFAULT 0,
  clicks              BIGINT        NOT NULL DEFAULT 0,
  product_views       BIGINT        NOT NULL DEFAULT 0,
  orders_count        BIGINT        NOT NULL DEFAULT 0,

  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_banner_campaigns_seller   ON public.banner_campaigns (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_banner_campaigns_status   ON public.banner_campaigns (status, starts_at);
CREATE INDEX IF NOT EXISTS idx_banner_campaigns_placement ON public.banner_campaigns (placement_code, status);

DROP TRIGGER IF EXISTS trg_banner_campaigns_updated_at ON public.banner_campaigns;
CREATE TRIGGER trg_banner_campaigns_updated_at
  BEFORE UPDATE ON public.banner_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.banner_campaigns IS
  'Campagnes publicitaires payees depuis le solde IBX (debit au registre via wallet_charge_banner_campaign).';

-- Lien du registre vers la campagne (tracabilite du debit).
ALTER TABLE public.ledger_transactions
  ADD COLUMN IF NOT EXISTS banner_campaign_id UUID
  REFERENCES public.banner_campaigns (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_tx_banner_campaign
  ON public.ledger_transactions (banner_campaign_id)
  WHERE banner_campaign_id IS NOT NULL;

-- ─── 5. Événements (impressions / clics) : source UNIQUE des statistiques ────
CREATE TABLE IF NOT EXISTS public.banner_campaign_events (
  id             BIGSERIAL     PRIMARY KEY,
  campaign_id    UUID          NOT NULL REFERENCES public.banner_campaigns (id) ON DELETE CASCADE,
  kind           TEXT          NOT NULL CHECK (kind IN ('impression','click','product_view','order')),
  placement_code TEXT,
  page           TEXT,
  -- Empreinte de session (jamais l'adresse IP en clair) : sert a limiter les faux clics.
  session_hash   TEXT,
  user_id        UUID          REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_banner_events_campaign
  ON public.banner_campaign_events (campaign_id, kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_banner_events_kind_created
  ON public.banner_campaign_events (kind, created_at DESC);

COMMENT ON TABLE public.banner_campaign_events IS
  'Evenements de diffusion (impression, clic, vue produit, commande). Les compteurs des campagnes en sont le resume.';

-- ─── 6. Diffusion : la table du marketplace relie maintenant les campagnes ───
-- `marketplace_banners` reste LA table lue par le marketplace : une campagne
-- ACTIVE y depose une ligne (et la retire quand elle s'arrete). On evite ainsi
-- que la vitrine ait a connaitre deux sources differentes.
ALTER TABLE public.marketplace_banners
  ADD COLUMN IF NOT EXISTS banner_campaign_id UUID
    REFERENCES public.banner_campaigns (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS placement_code  TEXT,
  ADD COLUMN IF NOT EXISTS width           INTEGER,
  ADD COLUMN IF NOT EXISTS height          INTEGER,
  ADD COLUMN IF NOT EXISTS cta_label       TEXT,
  ADD COLUMN IF NOT EXISTS badge           TEXT,
  ADD COLUMN IF NOT EXISTS priority        INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_marketplace_banners_campaign
  ON public.marketplace_banners (banner_campaign_id)
  WHERE banner_campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketplace_banners_placement_code
  ON public.marketplace_banners (placement_code, priority DESC)
  WHERE is_active;

-- Unicite campagne -> banniere (NULL autorise en plusieurs exemplaires) : c'est
-- cette contrainte qui rend l'ecriture de diffusion IDEMPOTENTE (ON CONFLICT).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_marketplace_banners_campaign
  ON public.marketplace_banners (banner_campaign_id);

-- =============================================================================
-- 7. FONCTIONS METIER
-- =============================================================================

/**
 * Prix d'une campagne : prix de l'emplacement (ou prix general), multiplie par la
 * duree, avec le tarif explicite ou la remise des que l'administration en definit.
 * C'est la SEULE regle de tarification : le serveur ne recalcule rien ailleurs.
 */
CREATE OR REPLACE FUNCTION public.banner_price_for(p_placement TEXT, p_days INTEGER)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_price_24h NUMERIC;
  v_explicit  NUMERIC;
  v_discount  NUMERIC;
  v_total     NUMERIC;
BEGIN
  IF p_days IS NULL OR p_days < 1 THEN RETURN 0; END IF;

  SELECT COALESCE(pl.price_24h, s.base_price_24h)
    INTO v_price_24h
    FROM public.banner_settings s
    LEFT JOIN public.banner_placements pl ON pl.code = p_placement
   WHERE s.id = 1;

  IF v_price_24h IS NULL THEN v_price_24h := 0; END IF;

  SELECT CASE p_days
           WHEN 1 THEN s.price_1d
           WHEN 2 THEN s.price_2d
           WHEN 3 THEN s.price_3d
           WHEN 4 THEN s.price_4d
           WHEN 5 THEN s.price_5d
           WHEN 7 THEN s.price_7d
         END,
         s.discount_7d_percent
    INTO v_explicit, v_discount
    FROM public.banner_settings s
   WHERE s.id = 1;

  -- Prix explicite de l'administration : il gagne toujours.
  IF v_explicit IS NOT NULL THEN RETURN ROUND(v_explicit, 2); END IF;

  v_total := v_price_24h * p_days;
  IF p_days >= 7 AND COALESCE(v_discount, 0) > 0 THEN
    v_total := v_total * (1 - v_discount / 100.0);
  END IF;

  RETURN ROUND(v_total, 2);
END;
$$;

COMMENT ON FUNCTION public.banner_price_for(TEXT, INTEGER) IS
  'Prix d''une campagne (FCFA) : tarif de l''emplacement x duree, tarif explicite ou remise administrable.';

/**
 * Reglement d'une campagne publicitaire depuis le solde IBX.
 *
 *   PAYEUR  (portefeuille vendeur)  disponible  -prix
 *   PLATEFORME (commissions)        fee         +prix
 *
 * On ne fait JAMAIS « solde = solde - prix » : le debit passe par `ledger_post`
 * (double-entree + cle d'idempotence). Rejouer l'appel renvoie la transaction
 * existante au lieu de debiter deux fois. Une campagne a 0 F (offerte par
 * l'administration) est simplement marquee payee, sans mouvement d'argent — un
 * montant nul serait refuse par le registre.
 */
CREATE OR REPLACE FUNCTION public.wallet_charge_banner_campaign(
  p_campaign_id     UUID,
  p_payer_id        UUID,
  p_idempotency_key TEXT
)
RETURNS public.ledger_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign    public.banner_campaigns;
  v_payer       public.wallets;
  v_platform    public.wallets;
  v_acc_payer   UUID;
  v_acc_fee     UUID;
  v_available   NUMERIC;
  v_entries     JSONB;
  v_tx          public.ledger_transactions;
  v_existing    public.ledger_transactions;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Cle d''idempotence obligatoire.';
  END IF;

  -- (1) Idempotence : une campagne ne se paie qu'une fois.
  SELECT * INTO v_existing FROM public.ledger_transactions
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN v_existing; END IF;

  SELECT * INTO v_campaign FROM public.banner_campaigns
   WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campagne introuvable.'; END IF;

  IF v_campaign.wallet_transaction_id IS NOT NULL THEN
    RETURN (SELECT t FROM public.ledger_transactions t WHERE t.id = v_campaign.wallet_transaction_id);
  END IF;

  IF v_campaign.status NOT IN ('pending_payment','paid') THEN
    RAISE EXCEPTION 'Cette campagne ne peut pas etre reglee (statut %).', v_campaign.status;
  END IF;

  IF p_payer_id IS NULL OR v_campaign.payer_id IS DISTINCT FROM p_payer_id THEN
    RAISE EXCEPTION 'Seul le titulaire de la campagne peut la regler.';
  END IF;

  IF v_campaign.price IS NULL OR v_campaign.price < 0 THEN
    RAISE EXCEPTION 'Le prix de la campagne est invalide.';
  END IF;

  -- Campagne offerte (prix nul) : rien a debiter, elle est payee d'office.
  IF v_campaign.price = 0 THEN
    UPDATE public.banner_campaigns
       SET status = 'paid'
     WHERE id = v_campaign.id
     RETURNING * INTO v_campaign;
    RETURN NULL;
  END IF;

  v_payer    := public.wallet_for_user(p_payer_id, 'seller', v_campaign.currency);
  v_platform := public.wallet_for_user(NULL, 'platform', v_campaign.currency);

  v_acc_payer := public.wallet_account(v_payer.id, 'available', v_campaign.currency);
  v_acc_fee   := public.wallet_account(v_platform.id, 'fee', v_campaign.currency);

  -- Aucun solde negatif : on refuse d'encaisser sans provision.
  v_available := public.wallet_account_balance(v_acc_payer);
  IF v_available < v_campaign.price THEN
    RAISE EXCEPTION 'Solde insuffisant : disponible %, campagne %.', v_available, v_campaign.price;
  END IF;

  v_entries := jsonb_build_array(
    jsonb_build_object('account_id', v_acc_payer, 'direction', 'debit',  'amount', v_campaign.price),
    jsonb_build_object('account_id', v_acc_fee,   'direction', 'credit', 'amount', v_campaign.price)
  );

  v_tx := public.ledger_post(
    p_idempotency_key => p_idempotency_key,
    p_tx_type         => 'banner_campaign',
    p_amount          => v_campaign.price,
    p_currency        => v_campaign.currency,
    p_memo            => 'Campagne publicitaire ' || v_campaign.placement_code,
    p_entries         => v_entries,
    p_created_by      => p_payer_id
  );

  -- Tracabilite : la transaction sait quelle campagne elle a payee.
  UPDATE public.ledger_transactions
     SET banner_campaign_id = v_campaign.id
   WHERE id = v_tx.id;

  UPDATE public.banner_campaigns
     SET status = 'paid', wallet_transaction_id = v_tx.id
   WHERE id = v_campaign.id;

  RETURN v_tx;
END;
$$;

/**
 * « Battement » de la regie : expiration, file d'attente, activation, diffusion.
 *
 * Appelee a chaque lecture de la vitrine (et depuis l'administration). Elle est
 * IDEMPOTENTE : la relancer ne fait rien de plus. C'est elle qui fait vivre tout
 * le systeme SANS intervention humaine :
 *   1. une campagne ACTIVE dont la fenetre est passee devient EXPIRED ;
 *   2. les campagnes programmees recoivent leur rang de file d'attente ;
 *   3. sur chaque emplacement, les campagnes programmees demarrees entrent en
 *      ACTIVE tant que la capacite n'est pas atteinte (les suivantes attendent) ;
 *   4. la table de diffusion du marketplace est resynchronisee.
 */
CREATE OR REPLACE FUNCTION public.banner_campaigns_tick()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired   INTEGER := 0;
  v_activated INTEGER := 0;
  v_placement RECORD;
  v_campaign  RECORD;
  v_active    INTEGER;
  v_room      INTEGER;
BEGIN
  -- (1) Expiration automatique.
  UPDATE public.banner_campaigns
     SET status = 'expired', queue_position = NULL
   WHERE status = 'active' AND ends_at <= NOW();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  -- (2) Rangs de file d'attente (1 = prochaine servie) par emplacement.
  WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY placement_code
             ORDER BY starts_at ASC, created_at ASC
           ) AS rn
      FROM public.banner_campaigns
     WHERE status = 'scheduled'
  )
  UPDATE public.banner_campaigns c
     SET queue_position = r.rn
    FROM ranked r
   WHERE c.id = r.id;

  -- (3) Activation dans la limite de la capacite de chaque emplacement.
  FOR v_placement IN
    SELECT code, capacity FROM public.banner_placements WHERE is_active
  LOOP
    SELECT COUNT(*) INTO v_active
      FROM public.banner_campaigns
     WHERE placement_code = v_placement.code AND status = 'active';

    v_room := GREATEST(COALESCE(v_placement.capacity, 0) - v_active, 0);

    IF v_room > 0 THEN
      FOR v_campaign IN
        SELECT id FROM public.banner_campaigns
         WHERE placement_code = v_placement.code
           AND status = 'scheduled'
           AND starts_at <= NOW()
         ORDER BY starts_at ASC, created_at ASC
         LIMIT v_room
      LOOP
        UPDATE public.banner_campaigns
           SET status = 'active', queue_position = NULL
         WHERE id = v_campaign.id;
        v_activated := v_activated + 1;
      END LOOP;
    END IF;
  END LOOP;

  -- (4) Diffusion : on retire du marketplace tout ce qui n'est plus actif.
  UPDATE public.marketplace_banners b
     SET is_active = FALSE
   WHERE b.banner_campaign_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.banner_campaigns c
        WHERE c.id = b.banner_campaign_id
          AND c.status = 'active'
          AND c.starts_at <= NOW()
          AND c.ends_at > NOW()
     );

  -- (5) On (re)publie les campagnes actives. L'index unique sur
  --     `banner_campaign_id` rend l'ecriture rejouable sans doublon.
  INSERT INTO public.marketplace_banners (
    placement, kind, title, subtitle, image_url, link_url, seller_id,
    banner_campaign_id, placement_code, width, height, cta_label, badge, priority,
    is_active, starts_at, ends_at, created_by, position
  )
  SELECT
    CASE c.placement_code
      WHEN 'HOME_HERO'      THEN 'top'
      WHEN 'HOME_SECONDARY' THEN 'mid'
      WHEN 'PRODUCT_BANNER' THEN 'sponsored'
      WHEN 'SHOP_BANNER'    THEN 'top'
      ELSE 'bottom'
    END,
    CASE WHEN c.kind = 'admin' THEN 'admin_ad' ELSE 'seller_campaign' END,
    c.title, c.subtitle, c.image_url, c.target_url, c.seller_id,
    c.id, c.placement_code, pl.width, pl.height,
    c.cta_type, c.badge, pl.priority,
    TRUE, c.starts_at, c.ends_at, c.created_by, 0
  FROM public.banner_campaigns c
  JOIN public.banner_placements pl ON pl.code = c.placement_code
  WHERE c.status = 'active'
    AND c.starts_at <= NOW()
    AND c.ends_at > NOW()
  ON CONFLICT (banner_campaign_id) DO UPDATE SET
    placement      = EXCLUDED.placement,
    kind           = EXCLUDED.kind,
    title          = EXCLUDED.title,
    subtitle       = EXCLUDED.subtitle,
    image_url      = EXCLUDED.image_url,
    link_url       = EXCLUDED.link_url,
    placement_code = EXCLUDED.placement_code,
    width          = EXCLUDED.width,
    height         = EXCLUDED.height,
    cta_label      = EXCLUDED.cta_label,
    badge          = EXCLUDED.badge,
    priority       = EXCLUDED.priority,
    is_active      = TRUE,
    starts_at      = EXCLUDED.starts_at,
    ends_at        = EXCLUDED.ends_at,
    updated_at     = NOW();

  RETURN jsonb_build_object('expired', v_expired, 'activated', v_activated);
END;
$$;

COMMENT ON FUNCTION public.banner_campaigns_tick() IS
  'Expiration, file d''attente, activation dans la limite de capacite, puis diffusion. Idempotente.';

/**
 * Enregistre un evenement de diffusion (impression, clic, vue produit, commande)
 * et met a jour le compteur de la campagne.
 *
 * Les statistiques du vendeur sortent de CES lignes : aucun chiffre n'est
 * fabrique. L'empreinte de session (fournie par l'appelant, jamais l'IP en clair)
 * permet de reperer les clics repetes.
 */
CREATE OR REPLACE FUNCTION public.banner_campaign_track(
  p_campaign_id UUID,
  p_kind        TEXT,
  p_placement   TEXT DEFAULT NULL,
  p_page        TEXT DEFAULT NULL,
  p_session     TEXT DEFAULT NULL,
  p_user        UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_kind NOT IN ('impression','click','product_view','order') THEN
    RAISE EXCEPTION 'Type d''evenement inconnu : %', p_kind;
  END IF;

  INSERT INTO public.banner_campaign_events
    (campaign_id, kind, placement_code, page, session_hash, user_id)
  VALUES
    (p_campaign_id, p_kind, p_placement, p_page, p_session, p_user);

  UPDATE public.banner_campaigns
     SET impressions   = impressions   + CASE WHEN p_kind = 'impression'   THEN 1 ELSE 0 END,
         clicks        = clicks        + CASE WHEN p_kind = 'click'        THEN 1 ELSE 0 END,
         product_views = product_views + CASE WHEN p_kind = 'product_view' THEN 1 ELSE 0 END,
         orders_count  = orders_count  + CASE WHEN p_kind = 'order'        THEN 1 ELSE 0 END
   WHERE id = p_campaign_id;
END;
$$;

COMMENT ON FUNCTION public.banner_campaign_track(UUID, TEXT, TEXT, TEXT, TEXT, UUID) IS
  'Enregistre un evenement de diffusion et met a jour les compteurs de la campagne.';

-- =============================================================================
-- 8. SECURITE (RLS) : l'ecriture reste au serveur
-- =============================================================================
-- Les routes API utilisent la cle de service (elle ignore la RLS) ; ces regles
-- protegent donc un ACCES DIRECT depuis le navigateur : un vendeur ne peut lire
-- que ses campagnes, et PERSONNE ne peut ecrire un statut ou un prix a la main.

ALTER TABLE public.banner_settings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banner_placements      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banner_campaigns       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banner_campaign_events ENABLE ROW LEVEL SECURITY;

-- Reglages : administration uniquement (l'ecran client recoit l'etat par l'API).
DROP POLICY IF EXISTS "banner_settings_admin" ON public.banner_settings;
CREATE POLICY "banner_settings_admin"
  ON public.banner_settings FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Emplacements : lecture publique (le vendeur doit voir les formats disponibles),
-- ecriture par l'administration seule.
DROP POLICY IF EXISTS "banner_placements_public_read" ON public.banner_placements;
CREATE POLICY "banner_placements_public_read"
  ON public.banner_placements FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "banner_placements_admin_write" ON public.banner_placements;
CREATE POLICY "banner_placements_admin_write"
  ON public.banner_placements FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Campagnes : le vendeur voit les siennes, l'administration voit tout.
DROP POLICY IF EXISTS "banner_campaigns_owner_read" ON public.banner_campaigns;
CREATE POLICY "banner_campaigns_owner_read"
  ON public.banner_campaigns FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR payer_id = auth.uid()
    OR seller_id IN (SELECT id FROM public.seller_profiles WHERE user_id = auth.uid())
  );

-- Aucune insertion / modification directe : tout passe par le serveur (service
-- role), qui force le statut, le prix et le debit. Un vendeur ne peut donc pas
-- s'auto-approuver ni modifier le prix qu'il a paye.
DROP POLICY IF EXISTS "banner_campaigns_admin_write" ON public.banner_campaigns;
CREATE POLICY "banner_campaigns_admin_write"
  ON public.banner_campaigns FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Evenements : lisibles par l'administration (statistiques), ecrits par le serveur.
DROP POLICY IF EXISTS "banner_events_admin_read" ON public.banner_campaign_events;
CREATE POLICY "banner_events_admin_read"
  ON public.banner_campaign_events FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 9. CONTROLES (lecture seule)
-- =============================================================================
--   SELECT code, label, width, height, capacity, rotation_mode
--     FROM public.banner_placements ORDER BY sort_order;
--   SELECT banner_price_for('HOME_HERO', 1), banner_price_for('HOME_HERO', 3), banner_price_for('HOME_HERO', 7);
--   SELECT status, count(*) FROM public.banner_campaigns GROUP BY 1;
--   SELECT public.banner_campaigns_tick();
