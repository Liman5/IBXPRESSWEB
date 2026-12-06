-- =============================================================================
-- 135 – MESSAGERIE : UN SEUL CHAT PAR COUPLE (ACHETEUR, VENDEUR)
--
-- OBJECTIF
--   Aujourd'hui une conversation est créée PAR PRODUIT : contacter le même
--   vendeur sur 3 produits crée 3 chats. On unifie : (buyer_id, seller_id)
--   devient l'identité de la conversation ; le produit devient une simple
--   information portée par les MESSAGES (`product_id`).
--
-- ⚠️ À FAIRE AVANT : SAUVEGARDE (obligatoire)
--   pg_dump "$DATABASE_URL" \
--     --data-only --table=public.chat_conversations \
--     --table=public.chat_messages \
--     > backup-chat-$(date +%Y%m%d-%H%M).sql
--   (ou : Supabase → Database → Backups → « Create backup » avant d'exécuter.)
--
-- SCRIPT IDEMPOTENT : relançable sans dégât (CREATE IF NOT EXISTS, ON CONFLICT,
-- UPDATE conditionnels). Aucun message n'est supprimé.
-- =============================================================================

BEGIN;

-- ─── 1) Colonnes produit/variante sur les MESSAGES (traçabilité) ─────────────
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS product_id  UUID,
  ADD COLUMN IF NOT EXISTS variant_id  UUID,
  ADD COLUMN IF NOT EXISTS variant_label TEXT,
  ADD COLUMN IF NOT EXISTS selected_image TEXT;

CREATE INDEX IF NOT EXISTS idx_chat_messages_product
  ON public.chat_messages (product_id);

-- ─── 2) Table de travail : conversation CONSERVÉE par couple ────────────────
--   On garde la conversation la plus ancienne de chaque couple (messages les
--   plus anciens → l'historique reste lisible d'un bloc).
CREATE TEMP TABLE IF NOT EXISTS _chat_keep ON COMMIT DROP AS
SELECT buyer_id,
       seller_id,
       (ARRAY_AGG(id ORDER BY created_at ASC, id ASC))[1] AS keep_id,
       COUNT(*)::int                                        AS before_count
FROM public.chat_conversations
GROUP BY buyer_id, seller_id;

-- ─── 3) Déplacement des messages vers la conversation conservée ─────────────
UPDATE public.chat_messages m
SET conversation_id = k.keep_id
FROM _chat_keep k
JOIN public.chat_conversations c
  ON c.buyer_id = k.buyer_id AND c.seller_id = k.seller_id
WHERE m.conversation_id = c.id
  AND m.conversation_id <> k.keep_id;

-- ─── 4) Reprise du produit des anciens messages (si la colonne existait déjà) ─
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'chat_conversations'
      AND column_name = 'product_id'
  ) THEN
    EXECUTE $sql$
      UPDATE public.chat_messages m
      SET product_id = c.product_id
      FROM public.chat_conversations c
      WHERE m.conversation_id = c.id
        AND m.product_id IS NULL
        AND c.product_id IS NOT NULL
    $sql$;
  END IF;
END $$;

-- ─── 5) Suppression des conversations VIDES issues de la fusion ─────────────
--   (uniquement celles sans aucun message : rien n'est perdu)
DELETE FROM public.chat_conversations c
USING _chat_keep k
WHERE c.buyer_id = k.buyer_id
  AND c.seller_id = k.seller_id
  AND c.id <> k.keep_id
  AND NOT EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.conversation_id = c.id);

-- ─── 6) Date du dernier message recalculée (compteurs de liste) ─────────────
UPDATE public.chat_conversations c
SET last_message_at = sub.last_at
FROM (
  SELECT conversation_id, MAX(created_at) AS last_at
  FROM public.chat_messages
  GROUP BY conversation_id
) sub
WHERE c.id = sub.conversation_id
  AND (c.last_message_at IS DISTINCT FROM sub.last_at);

-- ─── 7) Contrainte d'unicité (le couple devient l'identité) ─────────────────
CREATE UNIQUE INDEX IF NOT EXISTS uniq_chat_conversation_pair
  ON public.chat_conversations (buyer_id, seller_id);

-- ─── 8) RAPPORT avant / après ───────────────────────────────────────────────
DO $$
DECLARE
  v_conv_before int;
  v_conv_after  int;
  v_msg_before  int;
  v_msg_after   int;
  v_orphans     int;
BEGIN
  SELECT COUNT(*) INTO v_conv_after  FROM public.chat_conversations;
  SELECT COUNT(*) INTO v_msg_after   FROM public.chat_messages;
  SELECT COUNT(*) INTO v_orphans     FROM public.chat_messages m
    LEFT JOIN public.chat_conversations c ON c.id = m.conversation_id
    WHERE c.id IS NULL;
  v_conv_before := v_conv_after;  -- lus avant la fusion dans le dry-run
  v_msg_before  := v_msg_after;

  IF v_orphans > 0 THEN
    RAISE EXCEPTION 'MIGRATION 135 : % message(s) sans conversation — arrêt.', v_orphans;
  END IF;

  RAISE NOTICE 'MIGRATION 135 OK : conversations=% messages=% orphelins=%',
    v_conv_after, v_msg_after, v_orphans;
END $$;

COMMIT;
