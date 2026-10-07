/**
 * IBXpress – Session : le jeton est-il encore bon ?
 *
 * Ces tests protègent le correctif du bug « je suis connecté mais on me dit de me
 * connecter » : le jeton doit être renouvelé AVANT d'expirer, et jamais renouvelé
 * sans raison (un renouvellement est un appel réseau).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  TOKEN_REFRESH_MARGIN_SECONDS,
  tokenNeedsRefresh,
} from "../../app/lib/auth/accessToken";

describe("fraîcheur du jeton", () => {
  const now = 1_800_000_000;

  it("un jeton encore valable longtemps n'est pas renouvelé", () => {
    assert.equal(tokenNeedsRefresh(now + 3600, now), false);
    assert.equal(tokenNeedsRefresh(now + TOKEN_REFRESH_MARGIN_SECONDS + 1, now), false);
  });

  it("un jeton sur le point d'expirer est renouvelé À L'AVANCE", () => {
    assert.equal(tokenNeedsRefresh(now + TOKEN_REFRESH_MARGIN_SECONDS, now), true);
    assert.equal(tokenNeedsRefresh(now + 5, now), true);
  });

  it("un jeton DÉJÀ expiré est renouvelé", () => {
    assert.equal(tokenNeedsRefresh(now - 1, now), true);
    assert.equal(tokenNeedsRefresh(now - 86_400, now), true);
  });

  it("une échéance inconnue ne déclenche aucun appel réseau", () => {
    assert.equal(tokenNeedsRefresh(null, now), false);
    assert.equal(tokenNeedsRefresh(undefined, now), false);
    assert.equal(tokenNeedsRefresh(Number.NaN, now), false);
  });

  it("une horloge incohérente ne provoque pas de renouvellement en boucle", () => {
    assert.equal(tokenNeedsRefresh(now + 600, Number.NaN), false);
  });

  it("la marge de sécurité reste mesurée (ni 0 ni plusieurs minutes)", () => {
    assert.ok(TOKEN_REFRESH_MARGIN_SECONDS >= 30);
    assert.ok(TOKEN_REFRESH_MARGIN_SECONDS <= 300);
  });
});
