/**
 * IBXpress – E9 : politique de rétention (missions, gains, GPS, codes).
 *
 * Ces tests fixent les règles qui protègent les preuves et l'argent : on ne
 * supprime pas une trace utile, on ne libère pas un gain dans le doute.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CODE_PURGE_GRACE_DAYS,
  DEFAULT_HOLD_HOURS,
  DEFAULT_LOCATION_RETENTION_DAYS,
  MISSION_EXPIRY_HOURS,
  canAutoReleaseEarning,
  cutoffIso,
  shouldExpireMission,
  shouldPurgeCode,
  shouldPurgeLocation,
} from "../../app/lib/ops/retentionPolicy";

const NOW = Date.parse("2026-03-10T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

test("E9 · une mission jamais confirmée est annulée après 72 h", () => {
  assert.equal(MISSION_EXPIRY_HOURS, 72);

  assert.equal(
    shouldExpireMission({ status: "created", createdAt: hoursAgo(73) }, { nowMs: NOW }),
    true,
  );
  /* Trop récente : le vendeur a encore le temps de confirmer. */
  assert.equal(
    shouldExpireMission({ status: "created", createdAt: hoursAgo(10) }, { nowMs: NOW }),
    false,
  );
  /* Une mission déjà publiée n'est jamais annulée par ce mécanisme. */
  assert.equal(
    shouldExpireMission({ status: "waiting_for_driver", createdAt: hoursAgo(200) }, { nowMs: NOW }),
    false,
  );
  /* Date illisible : on ne décide rien. */
  assert.equal(shouldExpireMission({ status: "created", createdAt: null }, { nowMs: NOW }), false);
});

test("E9 · un gain est libéré seulement après le délai de sécurité", () => {
  assert.equal(DEFAULT_HOLD_HOURS, 24);

  const base = { payoutStatus: "pending", missionStatus: "delivered" };

  assert.equal(canAutoReleaseEarning({ ...base, deliveredAt: hoursAgo(25) }, { nowMs: NOW }), true);
  assert.equal(canAutoReleaseEarning({ ...base, deliveredAt: hoursAgo(2) }, { nowMs: NOW }), false);
  assert.equal(
    canAutoReleaseEarning(
      { ...base, deliveredAt: hoursAgo(48), openCases: 1 },
      { nowMs: NOW },
    ),
    false,
  );
  /* Livraison non terminée, gain déjà libéré, date inconnue → refus. */
  assert.equal(
    canAutoReleaseEarning(
      { payoutStatus: "pending", missionStatus: "in_transit", deliveredAt: hoursAgo(48) },
      { nowMs: NOW },
    ),
    false,
  );
  assert.equal(
    canAutoReleaseEarning(
      { payoutStatus: "available", missionStatus: "delivered", deliveredAt: hoursAgo(48) },
      { nowMs: NOW },
    ),
    false,
  );
  assert.equal(canAutoReleaseEarning({ ...base, deliveredAt: null }, { nowMs: NOW }), false);
});

test("E9 · les positions GPS ne sont purgées qu'après rétention et sans dossier ouvert", () => {
  assert.equal(DEFAULT_LOCATION_RETENTION_DAYS, 90);

  const old = new Date(NOW - 100 * 86_400_000).toISOString();
  const recent = new Date(NOW - 10 * 86_400_000).toISOString();

  assert.equal(
    shouldPurgeLocation({ recordedAt: old, missionStatus: "delivered" }, { nowMs: NOW }),
    true,
  );
  /* Mission encore active : le suivi en direct doit continuer. */
  assert.equal(
    shouldPurgeLocation({ recordedAt: old, missionStatus: "in_transit" }, { nowMs: NOW }),
    false,
  );
  /* Dossier ouvert : la position est une preuve, on la garde. */
  assert.equal(
    shouldPurgeLocation({ recordedAt: old, missionStatus: "delivered", openCases: 1 }, { nowMs: NOW }),
    false,
  );
  /* Trop récente. */
  assert.equal(
    shouldPurgeLocation({ recordedAt: recent, missionStatus: "delivered" }, { nowMs: NOW }),
    false,
  );
});

test("E9 · un code consommé n'est JAMAIS supprimé (preuve de remise)", () => {
  const longAgo = hoursAgo(24 * 30);
  assert.equal(
    shouldPurgeCode({ expiresAt: longAgo, consumedAt: longAgo }, { nowMs: NOW }),
    false,
  );
});

test("E9 · un code expiré est purgé après la grâce de 7 jours", () => {
  assert.equal(CODE_PURGE_GRACE_DAYS, 7);

  assert.equal(
    shouldPurgeCode({ expiresAt: hoursAgo(24 * 8), consumedAt: null }, { nowMs: NOW }),
    true,
  );
  /* Expiré mais dans la grâce : on le laisse (réclamation possible). */
  assert.equal(
    shouldPurgeCode({ expiresAt: hoursAgo(24 * 2), consumedAt: null }, { nowMs: NOW }),
    false,
  );
  /* Pas encore expiré. */
  assert.equal(
    shouldPurgeCode({ expiresAt: new Date(NOW + 3_600_000).toISOString(), consumedAt: null }, { nowMs: NOW }),
    false,
  );
});

test("E9 · la borne ISO de requête correspond exactement à la fenêtre demandée", () => {
  assert.equal(cutoffIso(NOW, 24), "2026-03-09T12:00:00.000Z");
  assert.equal(cutoffIso(NOW, 72), "2026-03-07T12:00:00.000Z");
});
