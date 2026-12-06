-- =============================================================================
-- 135 – Messagerie : UN SEUL CHAT par couple (acheteur, vendeur)
--
-- PROBLÈME : l'index unique partiel de la migration 52 incluait le PRODUIT
--   uq_conversations_active_scope (buyer_id, seller_id, COALESCE(product_id, 0))
--   → contacter le même vendeur sur 3 produits créait 3 conversations.
--
-- APRÈS : l'identité du fil est (buyer_id, seller_id). Le produit discuté est
--   mémorisé sur la conversation (`product_id` = dernier produit abordé) et sur
--   chaque message (`product_id`, `product_variant_id`, `selected_image`).
--
-- MESURES (dry-run en LECTURE SEULE sur la base, avant exécution) :
--   conversations                 : 12 → 5
--   messages                      : 449 → 449 (aucun message supprimé)
--   couples (acheteur, vendeur)   : 5, dont 4 avec PLUSIEURS chats (max 3)
--   conversations à fusionner     : 7
--   conversations avec product_id : 10
--
-- SAUVEGARDE OBLIGATOIRE AVANT EXÉCUTION :
--   pg_dump "$DATABASE_URL" --data-only \
--     --table=public.conversations --table=public.messages \
--     --table=public.chat_invoices \
--     > backup-chat-$(date +%Y%m%d-%H%M).sql
--   (ou Supabase → Database → Backups → Create backup)
--
-- IDEMPOTENT : le bloc de fusion ne travaille que sur les couples ayant encore
-- plusieurs conversations ; peut donc être relancé sans dégât.
-- =============================================================================

BEGIN;

-- ─── 135a. Le message peut porter le produit dont on parle ───────────────────
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.products (id) ON DELETE SET NULL;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS product_variant_id UUID REFERENCES public.product_variants (id) ON DELETE SET NULL;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS selected_image TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_product
  ON public.messages (product_id) WHERE product_id IS NOT NULL;

-- ─── 135b. L'ancien index unique incluait le produit ─────────────────────────
DROP INDEX IF EXISTS public.uq_conversations_active_scope;

-- ─── 135c. Fusion des fils existants par couple ──────────────────────────────
-- Conversation conservée : la plus récemment active (celle que l'utilisateur
-- voit en haut de sa liste), départagée par date de création puis par id.
DO $$
DECLARE
  pair RECORD;
  v_keep UUID;
BEGIN
  FOR pair IN
    SELECT buyer_id, seller_id
    FROM public.conversations
    GROUP BY buyer_id, seller_id
    HAVING count(*) > 1
  LOOP
    SELECT id INTO v_keep
    FROM public.conversations
    WHERE buyer_id = pair.buyer_id AND seller_id = pair.seller_id
    ORDER BY last_message_at DESC NULLS LAST, created_at DESC, id DESC
    LIMIT 1;

    -- 1) TOUS les messages rejoignent la conversation conservée.
    --    L'ordre chronologique est celui de `messages.created_at` : inchangé.
    UPDATE public.messages m
    SET conversation_id = v_keep
    WHERE m.conversation_id IN (
      SELECT c.id FROM public.conversations c
      WHERE c.buyer_id = pair.buyer_id
        AND c.seller_id = pair.seller_id
        AND c.id <> v_keep
    );

    -- 2) Devis/factures du chat : même conversation (si la colonne existe).
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'chat_invoices' AND column_name = 'conversation_id'
    ) THEN
      EXECUTE format(
        'UPDATE public.chat_invoices SET conversation_id = %L WHERE conversation_id IN ('
        'SELECT id FROM public.conversations WHERE buyer_id = %L AND seller_id = %L AND id <> %L)',
        v_keep, pair.buyer_id, pair.seller_id, v_keep
      );
    END IF;

    -- 3) États de lecture : on garde le PLUS AVANCÉ ; produit = dernier abordé.
    UPDATE public.conversations k
    SET buyer_last_read_at = (
          SELECT max(c.buyer_last_read_at) FROM public.conversations c
          WHERE c.buyer_id = pair.buyer_id AND c.seller_id = pair.seller_id),
        seller_last_read_at = (
          SELECT max(c.seller_last_read_at) FROM public.conversations c
          WHERE c.buyer_id = pair.buyer_id AND c.seller_id = pair.seller_id),
        product_id = COALESCE(k.product_id, (
          SELECT c.product_id FROM public.conversations c
          WHERE c.buyer_id = pair.buyer_id AND c.seller_id = pair.seller_id
            AND c.product_id IS NOT NULL
          ORDER BY c.last_message_at DESC NULLS LAST
          LIMIT 1))
    WHERE k.id = v_keep;

    -- 4) Suppression des ANCIENNES conversations VIDES uniquement.
    DELETE FROM public.conversations c
    WHERE c.buyer_id = pair.buyer_id
      AND c.seller_id = pair.seller_id
      AND c.id <> v_keep
      AND NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.conversation_id = c.id);
  END LOOP;
END $$;

-- ─── 135d. `last_message_at` recalculé depuis les messages (source unique) ───
UPDATE public.conversations c
SET last_message_at = COALESCE(
      (SELECT max(m.created_at) FROM public.messages m WHERE m.conversation_id = c.id),
      c.created_at)
WHERE c.last_message_at IS DISTINCT FROM COALESCE(
        (SELECT max(m.created_at) FROM public.messages m WHERE m.conversation_id = c.id),
        c.created_at);

-- ─── 135e. Un seul fil par couple : garantie STRUCTURELLE ────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_pair
  ON public.conversations (buyer_id, seller_id);

CREATE INDEX IF NOT EXISTS idx_conversations_pair_activity
  ON public.conversations (buyer_id, seller_id, last_message_at DESC);

-- ─── 135f. Contrôle final : on échoue plutôt que de laisser un état douteux ──
DO $$
DECLARE
  v_conv INT;
  v_msg INT;
  v_pairs INT;
  v_orphans INT;
  v_dups INT;
BEGIN
  SELECT count(*) INTO v_conv FROM public.conversations;
  SELECT count(*) INTO v_msg FROM public.messages;
  SELECT count(*) INTO v_pairs FROM (
    SELECT 1 FROM public.conversations GROUP BY buyer_id, seller_id) s;
  SELECT count(*) INTO v_orphans FROM public.messages m
    WHERE NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = m.conversation_id);
  SELECT count(*) INTO v_dups FROM (
    SELECT 1 FROM public.conversations GROUP BY buyer_id, seller_id HAVING count(*) > 1) d;

  RAISE NOTICE 'conversations=% messages=% couples=% orphelins=% doublons=%',
    v_conv, v_msg, v_pairs, v_orphans, v_dups;

  IF v_orphans > 0 THEN
    RAISE EXCEPTION 'ECHEC : % message(s) sans conversation.', v_orphans;
  END IF;
  IF v_dups > 0 OR v_conv <> v_pairs THEN
    RAISE EXCEPTION 'ECHEC : plusieurs conversations subsistent pour un meme couple.';
  END IF;
END $$;

COMMIT;
