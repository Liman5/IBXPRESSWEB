/**
 * IBXpress – IBX AI : chaînage d'outils et état de départ de la boutique.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAIN_RESULT_MAX_CHARS,
  MAX_CHAIN_HOPS,
  chainFollowUpBlock,
  formatBriefing,
  shouldLoadBriefing,
  wantsChainedAction,
} from "../../app/lib/ibx-ai/agentChain";

describe("chaînage d'outils", () => {
  it("la borne est dure et petite", () => {
    assert.ok(MAX_CHAIN_HOPS >= 1 && MAX_CHAIN_HOPS <= 3);
  });

  it("reconnaît une demande d'action", () => {
    assert.equal(wantsChainedAction("Écris-lui salut comment ça va"), true);
    assert.equal(wantsChainedAction("réponds à Eric"), true);
    assert.equal(wantsChainedAction("prépare une facture pour la commande"), true);
    assert.equal(wantsChainedAction("Publie ce produit à 5000"), true);
  });

  it("ne déclenche pas pour une simple consultation", () => {
    assert.equal(wantsChainedAction("Montre-moi mes produits"), false);
    assert.equal(wantsChainedAction("Mes conversations récentes"), false);
    assert.equal(wantsChainedAction("Quel est mon stock ?"), false);
  });

  it("le résultat réinjecté est borné", () => {
    const block = chainFollowUpBlock("chat.context", "x".repeat(CHAIN_RESULT_MAX_CHARS * 3));
    assert.ok(block.length < CHAIN_RESULT_MAX_CHARS + 800);
    assert.ok(block.includes("chat.context"));
  });
});

describe("état de départ de la boutique", () => {
  it("se charge au début d'une conversation et sur une salutation", () => {
    assert.equal(shouldLoadBriefing("n'importe quoi", 0), true);
    assert.equal(shouldLoadBriefing("Bonjour", 4), true);
    assert.equal(shouldLoadBriefing("Quoi de neuf ?", 6), true);
    assert.equal(shouldLoadBriefing("Change le prix à 8500", 6), false);
  });

  it("résume sans rien inventer", () => {
    const text = formatBriefing({
      outOfStock: ["iPhone"],
      lowStock: ["Meuble Salon (5)"],
      openConversations: 3,
      conversationsWithOrder: 1,
      recentOrders: 2,
      ordersByStatus: { pending: 2 },
    });
    assert.ok(text.includes("En rupture : iPhone"));
    assert.ok(text.includes("Stock faible : Meuble Salon (5)"));
    assert.ok(text.includes("ouvertes : 3 dont 1"));
    assert.ok(text.includes("pending 2"));
  });

  it("reste vide quand il n'y a rien à signaler", () => {
    assert.equal(
      formatBriefing({
        outOfStock: [],
        lowStock: [],
        openConversations: 0,
        conversationsWithOrder: 0,
        recentOrders: 0,
        ordersByStatus: {},
      }),
      "",
    );
  });
});
