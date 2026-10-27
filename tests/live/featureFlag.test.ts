/**
 * IBXpress – tests du feature flag LIVE_ENABLED et des plafonds LiveKit.
 *
 * Le live doit rester FERMÉ par défaut : une variable absente, vide ou
 * ambiguë ne doit jamais l'ouvrir. Ces tests protègent cette position.
 */

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  DEFAULT_MAX_PARTICIPANTS,
  assertLiveEnabled,
  isLiveEnabled,
  readLiveKitConfig,
} from "../../app/lib/live/config";

const ORIGINAL_FLAG = process.env.LIVE_ENABLED;
const ORIGINAL_URL = process.env.LIVEKIT_URL;
const ORIGINAL_KEY = process.env.LIVEKIT_API_KEY;
const ORIGINAL_SECRET = process.env.LIVEKIT_API_SECRET;
const ORIGINAL_MAX = process.env.LIVEKIT_MAX_PARTICIPANTS;
const ORIGINAL_ANON = process.env.LIVE_ANONYMOUS_VIEWER_LIMIT;

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  restore("LIVE_ENABLED", ORIGINAL_FLAG);
  restore("LIVEKIT_URL", ORIGINAL_URL);
  restore("LIVEKIT_API_KEY", ORIGINAL_KEY);
  restore("LIVEKIT_API_SECRET", ORIGINAL_SECRET);
  restore("LIVEKIT_MAX_PARTICIPANTS", ORIGINAL_MAX);
  restore("LIVE_ANONYMOUS_VIEWER_LIMIT", ORIGINAL_ANON);
});

describe("LIVE_ENABLED", () => {
  it("est DÉSACTIVÉ par défaut", () => {
    delete process.env.LIVE_ENABLED;
    assert.equal(isLiveEnabled(), false);
    assert.throws(() => assertLiveEnabled(), /désactivé/i);
  });

  it("s'active uniquement sur une valeur explicite", () => {
    for (const value of ["1", "true", "TRUE", "yes", "on"]) {
      process.env.LIVE_ENABLED = value;
      assert.equal(isLiveEnabled(), true, `attendu actif pour ${value}`);
      assert.doesNotThrow(() => assertLiveEnabled());
    }
  });

  it("reste fermé pour une valeur ambiguë ou vide", () => {
    for (const value of ["0", "", "peut-être", "off", "false"]) {
      process.env.LIVE_ENABLED = value;
      assert.equal(isLiveEnabled(), false, `attendu fermé pour « ${value} »`);
    }
  });
});

describe("plafonds LiveKit", () => {
  it("applique un plafond de participants par défaut", () => {
    process.env.LIVEKIT_URL = "wss://live.example.test";
    process.env.LIVEKIT_API_KEY = "key";
    process.env.LIVEKIT_API_SECRET = "secret";
    delete process.env.LIVEKIT_MAX_PARTICIPANTS;
    delete process.env.LIVE_ANONYMOUS_VIEWER_LIMIT;

    const config = readLiveKitConfig();
    assert.ok(config);
    assert.equal(config.maxParticipants, DEFAULT_MAX_PARTICIPANTS);
    assert.equal(config.anonymousViewerLimit, 30);
  });

  it("borne les valeurs absurdes", () => {
    process.env.LIVEKIT_URL = "wss://live.example.test";
    process.env.LIVEKIT_API_KEY = "key";
    process.env.LIVEKIT_API_SECRET = "secret";
    process.env.LIVEKIT_MAX_PARTICIPANTS = "999999";
    process.env.LIVE_ANONYMOUS_VIEWER_LIMIT = "-5";

    const config = readLiveKitConfig();
    assert.ok(config);
    assert.equal(config.maxParticipants, 5000);
    assert.equal(config.anonymousViewerLimit, 0);
  });
});
