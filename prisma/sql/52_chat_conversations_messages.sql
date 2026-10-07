-- =============================================================================
-- 52 – Chat Acheteur ↔ Vendeur (marketplace)
-- A executer apres 51_signup_role_and_admin_guard.sql
--
-- OBJECTIF
--   Un acheteur peut contacter un vendeur À PROPOS D'UN PRODUIT, le vendeur
--   répond, tout est persistant et les images passent par le stockage R2.
--
-- MODÈLE
--   conversations : (buyer, seller, produit) — une seule conversation active par
--                   triplet, pour ne pas dupliquer les fils.
--   messages      : texte, image, facture, système, référence de commande.
--
-- EXTENSIONS PRÉVUES (aucune implémentation ici, aucune donnée inventée) :
--   * `channel` / `external_thread_id` → WhatsApp ou autre canal externe ;
--   * `order_id` + message `order_reference` → commande créée depuis une facture ;
--   * message `invoice` → `metadata.invoice` (montants, devise, statut, échéance) ;
--   * message `system` → ex. « Seller cancelled the order ».
--   * lecture par participant : `buyer_last_read_at` / `seller_last_read_at`
--     (suffisant pour un fil à 2 ; un modèle `participants` sera nécessaire
--     seulement si des fils à plus de 2 personnes apparaissent).
--
-- SÉCURITÉ
--   RLS activée : chacun ne voit que SES conversations (acheteur OU vendeur
--   propriétaire) et les messages qui en font partie. Les routes serveur
--   revérifient l'appartenance à partir de la session — jamais d'un identifiant
--   envoyé par le client.
-- =============================================================================

-- ─── 52a. Conversations ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.conversations (
  id                     UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  buyer_id               UUID        NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  seller_id              UUID        NOT NULL REFERENCES public.seller_profiles (id) ON DELETE CASCADE,
  product_id             UUID        REFERENCES public.products (id) ON DELETE SET NULL,
  product_variant_id     UUID        REFERENCES public.product_variants (id) ON DELETE SET NULL,
  order_id               UUID        REFERENCES public.orders (id) ON DELETE SET NULL,
  -- Canal d'échange : `internal` aujourd'hui, externe plus tard (WhatsApp…).
  channel                TEXT        NOT NULL DEFAULT 'internal'
                                     CHECK (channel IN ('internal','whatsapp','email','sms','other')),
  -- Identifiant du fil chez le fournisseur externe (WhatsApp `id`, etc.).
  external_thread_id     TEXT,
  subject                TEXT,
  status                 TEXT        NOT NULL DEFAULT 'open'
                                     CHECK (status IN ('open','archived','closed')),
  -- Tri et aperçu de la liste : mis à jour par trigger à chaque message.
  last_message_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Lecture par participant (états lu/non lu et compteurs).
  buyer_last_read_at     TIMESTAMPTZ,
  seller_last_read_at    TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Une seule conversation ACTIVE par (acheteur, vendeur, produit) : évite les
-- doublons quand l'acheteur reclique « Contacter le vendeur » sur le même
-- produit. Les fils archivés/fermés ne bloquent pas la création d'un nouveau.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_active_scope
  ON public.conversations (
    buyer_id,
    seller_id,
    COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_conversations_buyer     ON public.conversations (buyer_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_seller    ON public.conversations (seller_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_order     ON public.conversations (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_channel   ON public.conversations (channel) WHERE channel <> 'internal';

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── 52b. Messages ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.messages (
  id               UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id  UUID        NOT NULL REFERENCES public.conversations (id) ON DELETE CASCADE,
  -- Auteur : NULL pour un événement système (annulation, facture automatique…).
  sender_id        UUID        REFERENCES public.profiles (id) ON DELETE SET NULL,
  -- Côté du fil : déterminé par le SERVEUR (jamais par le client).
  sender_role      TEXT        NOT NULL DEFAULT 'buyer'
                               CHECK (sender_role IN ('buyer','seller','system')),
  type             TEXT        NOT NULL DEFAULT 'text'
                               CHECK (type IN ('text','image','invoice','system','order_reference')),
  body             TEXT,
  /**
   * Données structurées, jamais du texte libre :
   *   attachments : [{ objectKey, mimeType, sizeBytes, name, width?, height? }]
   *   invoice     : { invoice_id, product_amount, delivery_fee, discount,
   *                   additional_fee, total_amount, currency, description,
   *                   status, expires_at }   (phase suivante : bouton Payer)
   *   order       : { order_id, reference }  (commande liée à la conversation)
   */
  metadata         JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at        TIMESTAMPTZ,
  deleted_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_sender       ON public.messages (sender_id) WHERE sender_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_type         ON public.messages (conversation_id, type);

-- ─── 52c. Un message fait vivre la conversation ──────────────────────────────
CREATE OR REPLACE FUNCTION public.messages_touch_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.conversations
     SET last_message_at = NEW.created_at,
         updated_at      = NOW()
   WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_touch_conversation ON public.messages;
CREATE TRIGGER trg_messages_touch_conversation
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.messages_touch_conversation();

-- ─── 52d. RLS ────────────────────────────────────────────────────────────────
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages      ENABLE ROW LEVEL SECURITY;

/** L'utilisateur courant participe-t-il à cette conversation ? */
CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.conversations c
     WHERE c.id = p_conversation_id
       AND (
         c.buyer_id = auth.uid()
         OR EXISTS (
           SELECT 1 FROM public.seller_profiles sp
            WHERE sp.id = c.seller_id AND sp.user_id = auth.uid()
         )
       )
  );
$$;

DROP POLICY IF EXISTS "conversations_select_participants" ON public.conversations;
CREATE POLICY "conversations_select_participants"
  ON public.conversations FOR SELECT TO authenticated
  USING (
    buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.seller_profiles sp
       WHERE sp.id = conversations.seller_id AND sp.user_id = auth.uid()
    )
  );

-- Création : l'acheteur ne peut créer qu'en SON nom, et jamais pour un autre
-- acheteur. Le vendeur peut ouvrir un fil vers un acheteur existant.
DROP POLICY IF EXISTS "conversations_insert_self" ON public.conversations;
CREATE POLICY "conversations_insert_self"
  ON public.conversations FOR INSERT TO authenticated
  WITH CHECK (
    buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.seller_profiles sp
       WHERE sp.id = conversations.seller_id AND sp.user_id = auth.uid()
    )
  );

-- Mise à jour : participants uniquement (archivage, états de lecture).
DROP POLICY IF EXISTS "conversations_update_participants" ON public.conversations;
CREATE POLICY "conversations_update_participants"
  ON public.conversations FOR UPDATE TO authenticated
  USING (
    buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.seller_profiles sp
       WHERE sp.id = conversations.seller_id AND sp.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "messages_select_participants" ON public.messages;
CREATE POLICY "messages_select_participants"
  ON public.messages FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id));

-- Écriture : uniquement dans une conversation dont on est participant, et
-- toujours en son propre nom (`sender_id` = l'utilisateur de la session).
DROP POLICY IF EXISTS "messages_insert_participants" ON public.messages;
CREATE POLICY "messages_insert_participants"
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    public.is_conversation_participant(conversation_id)
    AND (sender_id IS NULL OR sender_id = auth.uid())
  );

-- Modification limitée à ses propres messages (édition/suppression douce).
DROP POLICY IF EXISTS "messages_update_own" ON public.messages;
CREATE POLICY "messages_update_own"
  ON public.messages FOR UPDATE TO authenticated
  USING (sender_id = auth.uid())
  WITH CHECK (sender_id = auth.uid());

-- ─── Vérification ────────────────────────────────────────────────────────────
--   select c.id, c.buyer_id, c.seller_id, c.product_id, c.last_message_at,
--          (select count(*) from public.messages m where m.conversation_id = c.id) as messages
--     from public.conversations c
--    order by c.last_message_at desc limit 20;
--
--   -- aucun accès croisé : ce compte ne doit voir que ses fils
--   select public.is_conversation_participant('00000000-0000-0000-0000-000000000000');
