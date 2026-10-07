-- =============================================================================
-- 53 – Chat : factures et paiement PASSIF (sans prestataire externe)
-- A executer apres 52_chat_conversations_messages.sql
--
-- PRINCIPE
--   Le vendeur compose une facture (produits + quantités + frais + remise) et
--   l'envoie dans la conversation. Le client annonce son paiement (Mobile Money,
--   espèces à la livraison…), puis le VENDEUR confirme la réception : la facture
--   passe à « payée » et la COMMANDE RÉELLE est créée avec les lignes facturées.
--
--   Aucun prestataire de paiement n'est branché : aucun argent ne circule
--   automatiquement. Le statut « payée » est une confirmation humaine, tracée
--   avec son auteur et son horodatage.
--
-- SÉCURITÉ
--   * lecture réservée aux participants de la conversation (RLS) ;
--   * AUCUNE écriture client : tout passe par les routes serveur, qui
--     revérifient le côté (acheteur / vendeur) à partir de la session ;
--   * la création de la commande est atomique et IDEMPOTENTE
--     (`create_invoice_order`) : deux confirmations ne créent jamais deux
--     commandes, et un stock insuffisant annule TOUTE l'opération ;
--   * les prix facturés sont figés dans la facture ; le vendeur ne peut pas
--     facturer un produit qui n'est pas le sien (vérifié en base).
-- =============================================================================

-- ─── 53a. Factures ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_invoices (
  id              UUID          PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID          NOT NULL REFERENCES public.conversations (id) ON DELETE CASCADE,
  -- Message de type `invoice` qui porte la carte dans le fil (facultatif).
  message_id      UUID          REFERENCES public.messages (id) ON DELETE SET NULL,
  buyer_id        UUID          NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  seller_id       UUID          NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  -- Commande réelle créée à la confirmation du vendeur (une seule par facture).
  order_id        UUID          REFERENCES public.orders (id) ON DELETE SET NULL,
  status          TEXT          NOT NULL DEFAULT 'sent'
                                CHECK (status IN ('sent','declared','paid','cancelled','expired')),
  currency        TEXT          NOT NULL DEFAULT 'XOF' CHECK (char_length(currency) = 3),
  product_amount  NUMERIC(12,2) NOT NULL CHECK (product_amount >= 0),
  delivery_fee    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  additional_fee  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (additional_fee >= 0),
  discount        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total_amount    NUMERIC(12,2) NOT NULL CHECK (total_amount >= 0),
  description     TEXT,
  -- Lignes facturées : [{ product_id, name, quantity, unit_price }]
  items           JSONB         NOT NULL DEFAULT '[]'::jsonb,
  -- Moyen annoncé par le client (mêmes valeurs que public.payment_method_enum).
  payment_method  TEXT          CHECK (payment_method IN ('mobile_money','card','cash_on_delivery','bank_transfer')),
  payment_note    TEXT,
  declared_at     TIMESTAMPTZ,
  paid_at         TIMESTAMPTZ,
  cancelled_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_invoices_conversation
  ON public.chat_invoices (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_invoices_buyer  ON public.chat_invoices (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_invoices_seller ON public.chat_invoices (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_invoices_status ON public.chat_invoices (status);

DROP TRIGGER IF EXISTS trg_chat_invoices_updated_at ON public.chat_invoices;
CREATE TRIGGER trg_chat_invoices_updated_at
  BEFORE UPDATE ON public.chat_invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.chat_invoices ENABLE ROW LEVEL SECURITY;

-- Lecture : uniquement les participants de la conversation concernée.
DROP POLICY IF EXISTS "chat_invoices_select_participants" ON public.chat_invoices;
CREATE POLICY "chat_invoices_select_participants"
  ON public.chat_invoices FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id));

-- AUCUNE politique d'écriture : une facture ne peut être créée ni modifiée
-- depuis un navigateur ou un téléphone. Les routes serveur s'en chargent, après
-- vérification de l'identité ET du côté (acheteur / vendeur).

-- =============================================================================
-- 53b – Commande réelle à partir d'une facture, atomique et idempotente
-- =============================================================================
-- Règles appliquées DANS la transaction :
--   1. l'appelant doit être LE vendeur de la facture ;
--   2. le client doit avoir annoncé son paiement (statut `declared`) ;
--   3. si une commande existe déjà, elle est renvoyée telle quelle (jamais deux) ;
--   4. chaque produit est relu sous verrou : il doit appartenir à ce vendeur,
--      être actif et avoir le stock suffisant — sinon TOUTE la commande échoue ;
--   5. les PRIX FACTURÉS sont conservés (le vendeur peut avoir négocié) : le
--      total de la commande est celui de la facture, frais et remise inclus ;
--   6. le stock est décrémenté et le compteur de ventes incrémenté, exactement
--      comme pour une commande passée par le panier.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_invoice_order(
  p_invoice_id UUID,
  p_actor_id   UUID
)
RETURNS TABLE (order_id UUID, total_amount NUMERIC, currency TEXT, item_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv      public.chat_invoices;
  v_seller   UUID;
  v_order_id UUID;
  v_total    NUMERIC(12,2);
  v_count    INTEGER := 0;
  v_payment  public.payment_method_enum := NULL;
  v_line     JSONB;
  v_prod     RECORD;
  v_pid      UUID;
  v_qty      INTEGER;
  v_unit     NUMERIC(12,2);
BEGIN
  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE: facture manquante.';
  END IF;

  SELECT * INTO v_inv FROM public.chat_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'FACTURE_INTROUVABLE: cette facture n''existe plus.';
  END IF;

  -- 1. Seul le vendeur de la facture peut confirmer.
  SELECT sp.user_id INTO v_seller FROM public.seller_profiles sp WHERE sp.id = v_inv.seller_id;
  IF v_seller IS NULL OR v_seller <> p_actor_id THEN
    RAISE EXCEPTION 'FACTURE_INTERDITE: seul le vendeur peut confirmer cette facture.';
  END IF;

  -- 3. Idempotence : une facture déjà confirmée renvoie SA commande.
  IF v_inv.order_id IS NOT NULL THEN
    RETURN QUERY
      SELECT o.id, o.total_amount, o.currency,
             COALESCE((SELECT SUM(oi.quantity)::INTEGER FROM public.order_items oi WHERE oi.order_id = o.id), 0)
        FROM public.orders o WHERE o.id = v_inv.order_id;
    RETURN;
  END IF;

  IF v_inv.status <> 'declared' THEN
    RAISE EXCEPTION 'FACTURE_ETAT: le client n''a pas encore annoncé son paiement.';
  END IF;

  IF v_inv.items IS NULL OR jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'FACTURE_INVALIDE: aucune ligne à commander.';
  END IF;

  IF v_inv.payment_method IS NOT NULL THEN
    v_payment := v_inv.payment_method::public.payment_method_enum;
  END IF;

  INSERT INTO public.orders (user_id, address_id, status, total_amount, currency, payment_method, note)
  VALUES (
    v_inv.buyer_id,
    NULL,
    'pending',
    0,
    v_inv.currency,
    v_payment,
    'Facture ' || upper(left(v_inv.id::text, 8))
  )
  RETURNING id INTO v_order_id;

  -- 4-6. Lignes, stock et ventes.
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_pid  := NULLIF(v_line ->> 'product_id', '')::UUID;
    v_qty  := COALESCE((v_line ->> 'quantity')::INTEGER, 0);
    v_unit := COALESCE((v_line ->> 'unit_price')::NUMERIC, 0);

    IF v_pid IS NULL OR v_qty <= 0 OR v_unit < 0 THEN
      RAISE EXCEPTION 'FACTURE_INVALIDE: ligne de facture incorrecte.';
    END IF;

    SELECT id, seller_id, name, stock, is_active
      INTO v_prod
      FROM public.products
     WHERE id = v_pid
       FOR UPDATE;

    IF v_prod.id IS NULL THEN
      RAISE EXCEPTION 'PRODUIT_INTROUVABLE: un produit de la facture n''existe plus.';
    END IF;

    IF v_prod.seller_id <> v_inv.seller_id THEN
      RAISE EXCEPTION 'FACTURE_INTERDITE: un produit facturé n''appartient pas à ce vendeur.';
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
      v_order_id, v_inv.seller_id, v_prod.id, v_prod.name, v_qty, v_unit,
      ROUND(v_unit * v_qty, 2), v_inv.currency
    );

    UPDATE public.products
       SET stock = stock - v_qty,
           sold  = sold + v_qty
     WHERE id = v_prod.id;

    v_count := v_count + v_qty;
  END LOOP;

  -- 5. Total facturé (frais de livraison et remise inclus) ; à défaut, la somme
  --    des lignes — jamais un montant inventé.
  v_total := ROUND(v_inv.total_amount, 2);
  IF v_total <= 0 THEN
    SELECT ROUND(COALESCE(SUM(total_price), 0), 2) INTO v_total
      FROM public.order_items WHERE order_id = v_order_id;
  END IF;

  UPDATE public.orders SET total_amount = v_total WHERE id = v_order_id;

  UPDATE public.chat_invoices
     SET status = 'paid', order_id = v_order_id, paid_at = NOW()
   WHERE id = v_inv.id;

  RETURN QUERY SELECT v_order_id, v_total, v_inv.currency, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice_order(UUID, UUID) FROM PUBLIC;

-- Le serveur (clé service_role) reste le SEUL à pouvoir appeler la fonction :
-- on lui redonne explicitement le droit d'exécution, sans quoi le retrait
-- ci-dessus le priverait aussi du grant par défaut.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.create_invoice_order(UUID, UUID) TO service_role;
  END IF;
END $$;

-- =============================================================================
-- 53c – Temps réel : les messages et les factures du fil
-- =============================================================================
-- Les nouveaux messages et les changements d'état de facture arrivent sans
-- rechargement. L'interrogation périodique reste en place comme filet de
-- sécurité (projet sans Realtime activé, réseau instable…).
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_invoices;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- =============================================================================
-- 53d – Vérification manuelle (facultatif)
-- =============================================================================
--   SELECT id, status, total_amount, order_id FROM public.chat_invoices
--    ORDER BY created_at DESC LIMIT 10;
-- =============================================================================
