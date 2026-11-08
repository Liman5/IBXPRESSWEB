import test from "node:test";
import assert from "node:assert/strict";

import { pickChatRecipients } from "../../app/lib/notifications/integrations";

/**
 * CHAT — choix du destinataire d'une alerte (fonction PURE).
 *
 * Le bug corrigé : `conversations.seller_id` est un `seller_profiles.id`, alors
 * que `notifications.user_id` référence `profiles.id`. L'insertion échouait en
 * clé étrangère, donc AUCUNE push n'était créée (échec silencieux).
 */

const BUYER = "11111111-1111-1111-1111-111111111111";
const SELLER_PROFILE = "22222222-2222-2222-2222-222222222222";
const SELLER_USER = "33333333-3333-3333-3333-333333333333";

test("chat : l'acheteur écrit → le vendeur PROPRIÉTAIRE est notifié", () => {
  const recipients = pickChatRecipients({
    buyerId: BUYER,
    sellerId: SELLER_PROFILE,
    sellerUserId: SELLER_USER,
    senderId: BUYER,
  });

  assert.deepEqual(recipients, [SELLER_USER], "l'id de profil vendeur ne doit jamais être écrit");
});

test("chat : le vendeur écrit → seul l'acheteur est notifié", () => {
  const recipients = pickChatRecipients({
    buyerId: BUYER,
    sellerId: SELLER_PROFILE,
    sellerUserId: SELLER_USER,
    senderId: SELLER_USER,
  });

  assert.deepEqual(recipients, [BUYER]);
});

test("chat : sans conversion vendeur, on retombe sur l'id fourni (jamais vide par erreur)", () => {
  const recipients = pickChatRecipients({
    buyerId: BUYER,
    sellerId: SELLER_PROFILE,
    sellerUserId: null,
    senderId: BUYER,
  });

  assert.deepEqual(recipients, [SELLER_PROFILE]);
});

test("chat : aucun doublon et jamais l'expéditeur", () => {
  /* Cas pathologique : acheteur et vendeur sont la même personne. */
  assert.deepEqual(
    pickChatRecipients({
      buyerId: BUYER,
      sellerId: SELLER_PROFILE,
      sellerUserId: BUYER,
      senderId: SELLER_USER,
    }),
    [BUYER],
  );

  /* L'expéditeur est le seul participant connu : aucune alerte. */
  assert.deepEqual(
    pickChatRecipients({ buyerId: BUYER, sellerId: null, sellerUserId: null, senderId: BUYER }),
    [],
  );

  /* Conversation vide : aucune alerte, aucune erreur. */
  assert.deepEqual(
    pickChatRecipients({ buyerId: null, sellerId: null, sellerUserId: null, senderId: BUYER }),
    [],
  );
});
