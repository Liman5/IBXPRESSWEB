/**
 * IBXpress – tests des règles du live shopping.
 *
 * Ces tests protègent les décisions qui ne doivent JAMAIS dépendre du
 * navigateur :
 *   - qui peut diffuser (vendeur vérifié propriétaire, live en cours) ;
 *   - ce qu'un message de chat peut contenir (longueur, mots interdits, spam) ;
 *   - la limite d'un message par seconde ;
 *   - la lecture tolérante des événements temps réel ;
 *   - la limitation de débit des routes publiques.
 *
 * Ils ne nécessitent ni Supabase, ni LiveKit, ni navigateur.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAT_MAX_LENGTH,
  canPostMessage,
  estimateDataUsageMb,
  findBannedWord,
  friendlyMediaError,
  identityForGuest,
  identityForUser,
  isIbxRoomName,
  normalizeLiveTitle,
  parseLiveEvent,
  resolveLiveAccess,
  roleCanPublish,
  roomNameForLive,
  sanitizeAuthorName,
  shouldFallbackToPolling,
  validateChatBody,
} from "../../app/lib/live/policy";
import { clientIpFromRequest, rateLimitKey } from "../../app/lib/live/rateLimit";

describe("live – titre", () => {
  it("normalise les espaces et accepte un titre valide", () => {
    const result = normalizeLiveTitle("  Robes   et   sacs  ");
    assert.equal(result.ok, true);
    assert.equal(result.value, "Robes et sacs");
  });

  it("refuse un titre trop court ou trop long", () => {
    assert.equal(normalizeLiveTitle("ab").ok, false);
    assert.equal(normalizeLiveTitle("x".repeat(121)).ok, false);
    assert.equal(normalizeLiveTitle(null).ok, false);
  });
});

describe("live – accès et rôles", () => {
  const base = {
    authenticated: true,
    isOwner: true,
    isVerifiedSeller: true,
    liveStatus: "live" as const,
  };

  it("donne le rôle diffuseur au vendeur vérifié propriétaire d'un live en cours", () => {
    assert.equal(resolveLiveAccess(base), "publisher");
    assert.equal(roleCanPublish("publisher"), true);
  });

  it("donne le rôle spectateur à un vendeur NON vérifié", () => {
    assert.equal(resolveLiveAccess({ ...base, isVerifiedSeller: false }), "viewer");
  });

  it("donne le rôle spectateur à une personne qui n'est pas le propriétaire", () => {
    assert.equal(resolveLiveAccess({ ...base, isOwner: false }), "viewer");
  });

  it("donne le rôle spectateur à une personne non connectée", () => {
    assert.equal(resolveLiveAccess({ ...base, authenticated: false }), "viewer");
    assert.equal(roleCanPublish("viewer"), false);
  });

  it("refuse l'entrée quand le live est terminé ou coupé", () => {
    assert.equal(resolveLiveAccess({ ...base, liveStatus: "ended" }), "blocked");
    assert.equal(resolveLiveAccess({ ...base, liveStatus: "blocked" }), "blocked");
  });

  it("refuse l'entrée à une personne bloquée par le vendeur", () => {
    assert.equal(resolveLiveAccess({ ...base, banned: true }), "blocked");
  });
});

describe("live – identités et salles", () => {
  it("préfixe les identités pour éviter l'usurpation", () => {
    assert.equal(identityForUser("abc"), "user:abc");
    assert.equal(identityForGuest("a-b c!"), "guest:abc");
  });

  it("dérive le nom de salle de l'identifiant du live", () => {
    const liveId = "123e4567-e89b-42d3-a456-426614174000";
    assert.equal(roomNameForLive(liveId), `ibx-live-${liveId}`);
    assert.equal(isIbxRoomName(roomNameForLive(liveId)), true);
    assert.equal(isIbxRoomName("salon-libre"), false);
  });
});

describe("live – chat", () => {
  it("accepte un message normal et ramène les sauts de ligne à une espace", () => {
    const result = validateChatBody("  Bonjour\n\nle prix ?  ");
    assert.equal(result.ok, true);
    assert.equal(result.value, "Bonjour le prix ?");
  });

  it("refuse un message vide ou trop long", () => {
    assert.equal(validateChatBody("   ").ok, false);
    assert.equal(validateChatBody("x".repeat(CHAT_MAX_LENGTH + 1)).ok, false);
  });

  it("refuse les caractères répétés (spam visuel)", () => {
    assert.equal(validateChatBody("aaaaaaaaaaaaaaaa").ok, false);
  });

  it("refuse un mot interdit, même avec des accents ou des majuscules", () => {
    assert.equal(validateChatBody("espèce de CONNARD").ok, false);
    assert.equal(findBannedWord("un enculé ici"), "enculé");
    assert.equal(findBannedWord("bonjour tout le monde"), null);
  });

  it("applique la limite d'un message par seconde", () => {
    assert.equal(canPostMessage(null, 1_000), true);
    assert.equal(canPostMessage(1_000, 1_500), false);
    assert.equal(canPostMessage(1_000, 2_000), true);
  });

  it("borne et nettoie le nom affiché", () => {
    assert.equal(sanitizeAuthorName("  Awa   Diallo  "), "Awa Diallo");
    assert.equal(sanitizeAuthorName(""), "Spectateur");
    assert.equal(sanitizeAuthorName("x".repeat(80)).length, 40);
  });

  it("ne laisse JAMAIS apparaître une adresse e-mail", () => {
    assert.equal(sanitizeAuthorName("awa.diallo@example.com"), "awa.diallo");
    assert.equal(sanitizeAuthorName("@example.com", "Spectateur"), "Spectateur");
  });
});

describe("live – événements temps réel", () => {
  it("accepte un changement de produit", () => {
    const event = parseLiveEvent(JSON.stringify({ type: "featured", productId: "p-1" }));
    assert.deepEqual(event, { type: "featured", productId: "p-1" });
  });

  it("accepte un message de chat bien formé", () => {
    const event = parseLiveEvent(
      JSON.stringify({
        type: "chat",
        message: {
          id: "m1",
          liveId: "l1",
          authorId: "u1",
          authorName: "Awa",
          isSeller: true,
          body: "Bienvenue !",
          createdAt: "2026-10-23T10:00:00.000Z",
        },
      }),
    );

    assert.equal(event?.type, "chat");
    assert.equal(event?.type === "chat" ? event.message.authorName : "", "Awa");
  });

  it("ignore un événement illisible ou inconnu sans lever d'erreur", () => {
    assert.equal(parseLiveEvent("pas du JSON"), null);
    assert.equal(parseLiveEvent(JSON.stringify({ type: "inconnu" })), null);
    assert.equal(parseLiveEvent(null), null);
  });
});

describe("live – estimation de la data", () => {
  it("estime une consommation plausible et jamais négative", () => {
    assert.equal(estimateDataUsageMb(10, 400), 30);
    assert.equal(estimateDataUsageMb(0, 400), 0);
    assert.equal(estimateDataUsageMb(-5, -100), 0);
  });
});

describe("live – limitation de débit (compteur partagé)", () => {
  it("normalise la clé de compteur", () => {
    assert.equal(rateLimitKey("live-token", " 1.2.3.4 "), "live-token:1.2.3.4");
    assert.equal(rateLimitKey("Product image!!", "abc"), "productimage:abc");
    assert.equal(rateLimitKey("", ""), "default:unknown");
    assert.equal(rateLimitKey("x".repeat(80), "y".repeat(200)).length <= 161, true);
  });

  it("lit l'adresse client derrière un proxy", () => {
    const request = new Request("https://ibxpress.test/api/live", {
      headers: { "x-forwarded-for": "41.0.0.1, 10.0.0.1" },
    });
    assert.equal(clientIpFromRequest(request), "41.0.0.1");
    assert.equal(clientIpFromRequest(new Request("https://ibxpress.test/")), "unknown");
  });
});

describe("live – repli HTTP", () => {
  it("ne sonde PAS quand le canal de données est sain", () => {
    assert.equal(shouldFallbackToPolling("connected", "excellent"), false);
    assert.equal(shouldFallbackToPolling("connected", "good"), false);
    assert.equal(shouldFallbackToPolling("connecting", "unknown"), false);
  });

  it("sonde quand la connexion ou la qualité se dégrade", () => {
    assert.equal(shouldFallbackToPolling("disconnected", "good"), true);
    assert.equal(shouldFallbackToPolling("reconnecting", "good"), true);
    assert.equal(shouldFallbackToPolling("connected", "poor"), true);
    assert.equal(shouldFallbackToPolling("connected", "lost"), true);
  });
});

describe("live – erreurs média", () => {
  it("traduit le refus de permission en message actionnable", () => {
    assert.match(friendlyMediaError({ name: "NotAllowedError" }), /refusé/i);
    assert.match(friendlyMediaError({ name: "NotFoundError" }), /Aucune caméra/i);
    assert.match(friendlyMediaError(new Error("boom")), /connexion vidéo/i);
  });
});

