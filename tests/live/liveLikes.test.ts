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

  it("s'accumule : le même visiteur peut aimer plusieurs fois (avec cadence)", () => {
    const liveId = "live-likes-test-2";
    assert.deepEqual(addLike(liveId, "user:a", 1_000), { ok: true, total: 1 });
    assert.deepEqual(addLike(liveId, "user:a", 1_000 + LIKE_MIN_INTERVAL_MS), {
      ok: true,
      total: 2,
    });
    assert.deepEqual(addLike(liveId, "user:a", 1_000 + LIKE_MIN_INTERVAL_MS * 2), {
      ok: true,
      total: 3,
    });
    assert.equal(getLikes(liveId), 3);
  });

  it("refuse un appui trop rapide (anti-martèlement)", () => {
    const liveId = "live-likes-test-rate";
    addLike(liveId, "user:a", 1_000);
    const refused = addLike(liveId, "user:a", 1_000 + LIKE_MIN_INTERVAL_MS - 1);
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, "rate");
    assert.equal(refused.total, 1);
  });

  it("compte aussi les visiteurs non connectés (invité / IP)", () => {
    const liveId = "live-likes-test-guest";
    assert.deepEqual(addLike(liveId, "guest:abc", 1_000), { ok: true, total: 1 });
    assert.deepEqual(addLike(liveId, "ip:1.2.3.4", 1_000), { ok: true, total: 2 });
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
