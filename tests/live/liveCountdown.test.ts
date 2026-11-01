import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isExpired, remainingLabel } from "../../app/lib/live/countdown";

describe("compte à rebours du coupon", () => {
  it("n'affiche rien sans échéance", () => {
    assert.equal(remainingLabel(null), null);
    assert.equal(remainingLabel(undefined), null);
    assert.equal(remainingLabel(""), null);
  });

  it("formate en mm:ss", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    assert.equal(remainingLabel("2026-01-01T12:09:58.000Z", now), "9:58");
    assert.equal(remainingLabel("2026-01-01T12:00:05.000Z", now), "0:05");
    assert.equal(remainingLabel("2026-01-01T12:30:00.000Z", now), "30:00");
  });

  it("signale l'expiration", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    assert.equal(remainingLabel("2026-01-01T11:59:00.000Z", now), "expiré");
    assert.equal(isExpired("2026-01-01T11:59:00.000Z", now), true);
    assert.equal(isExpired("2026-01-01T12:01:00.000Z", now), false);
    assert.equal(isExpired(null, now), false);
  });
});
