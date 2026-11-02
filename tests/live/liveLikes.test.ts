import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addLike, getLikes, LIKE_MAX_TOTAL, LIKE_MIN_INTERVAL_MS } from "../../app/lib/live/likes";

describe("compteur de « j'aime »", () => {
  it("démarre à zéro et compte un like", () => {
    const liveId = "live-likes-test-1";
    assert.equal(getLikes(liveId), 0);
    assert.deepEqual(addLike(liveId, "user:a", 1_000), { ok: true, total: 1 });
    assert.equal(getLikes(liveId), 1);
  });

  it("refuse un second like de la même personne (un seul par live)", () => {
    const liveId = "live-likes-test-2";
    addLike(liveId, "user:a", 1_000);
    const refused = addLike(liveId, "user:a", 10_000);
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, "already");
    assert.equal(refused.total, 1);
  });

  it("accepte un like d'une autre personne", () => {
    const liveId = "live-likes-test-3";
    addLike(liveId, "user:a", 1_000);
    assert.deepEqual(addLike(liveId, "guest:b", 1_000), { ok: true, total: 2 });
  });

  it("ne dépasse jamais le plafond défensif", () => {
    assert.ok(LIKE_MAX_TOTAL >= 1_000);
    assert.ok(LIKE_MIN_INTERVAL_MS >= 500);
  });
});
