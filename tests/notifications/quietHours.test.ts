import test from "node:test";
import assert from "node:assert/strict";

import { planNotifications } from "../../app/lib/notifications/dispatchPlan";
import {
  DEFAULT_QUIET_HOURS,
  applyQuietHours,
  describeQuietHours,
  isQuietHours,
  parseQuietHoursSettings,
  quietHoursResumeAt,
} from "../../app/lib/notifications/quietHours";
import { toQuietHoursSettings } from "../../app/lib/notifications/preferences";

/**
 * NOTIFICATIONS – « Ne pas déranger » (P8).
 * Tests PURS : aucun réseau, aucune base.
 */

const BUYER = { userId: "11111111-1111-1111-1111-111111111111", audience: "buyer" as const };

/** 23 h UTC : plage par défaut (21 h → 8 h) active. */
const NIGHT = new Date("2026-03-10T23:00:00.000Z");
/** 12 h UTC : hors plage. */
const NOON = new Date("2026-03-10T12:00:00.000Z");

test("silence : la plage 21 h – 8 h traverse minuit", () => {
  assert.equal(isQuietHours(new Date("2026-03-10T20:59:00.000Z"), DEFAULT_QUIET_HOURS), false);
  assert.equal(isQuietHours(new Date("2026-03-10T21:00:00.000Z"), DEFAULT_QUIET_HOURS), true);
  assert.equal(isQuietHours(NIGHT, DEFAULT_QUIET_HOURS), true);
  assert.equal(isQuietHours(new Date("2026-03-11T03:00:00.000Z"), DEFAULT_QUIET_HOURS), true);
  /* Fin de plage exclue : 8 h du matin, la push repart. */
  assert.equal(isQuietHours(new Date("2026-03-11T08:00:00.000Z"), DEFAULT_QUIET_HOURS), false);
  assert.equal(isQuietHours(NOON, DEFAULT_QUIET_HOURS), false);
});

test("silence : désactivé, plage vide ou plage de journée", () => {
  assert.equal(isQuietHours(NIGHT, { ...DEFAULT_QUIET_HOURS, enabled: false }), false);
  assert.equal(isQuietHours(NIGHT, null), false);
  assert.equal(
    isQuietHours(NIGHT, { ...DEFAULT_QUIET_HOURS, startHour: 22, endHour: 22 }),
    false,
    "start = end ⇒ aucune plage",
  );

  const afternoon = { enabled: true, startHour: 13, endHour: 15, offsetMinutes: 0 };
  assert.equal(isQuietHours(new Date("2026-03-10T14:00:00.000Z"), afternoon), true);
  assert.equal(isQuietHours(new Date("2026-03-10T16:00:00.000Z"), afternoon), false);
});

test("silence : la plage suit l'heure LOCALE de l'utilisateur", () => {
  /* 22 h UTC = 23 h à UTC+1 ⇒ dans la plage ; 06 h UTC = 07 h ⇒ dedans ; 08 h UTC = 09 h ⇒ dehors. */
  const utcPlus1 = { ...DEFAULT_QUIET_HOURS, offsetMinutes: 60 };
  assert.equal(isQuietHours(new Date("2026-03-10T22:00:00.000Z"), utcPlus1), true);
  assert.equal(isQuietHours(new Date("2026-03-11T06:00:00.000Z"), utcPlus1), true);
  assert.equal(isQuietHours(new Date("2026-03-11T08:00:00.000Z"), utcPlus1), false);
});

test("silence : reprise de la push à la fin de la plage", () => {
  assert.equal(quietHoursResumeAt(NOON, DEFAULT_QUIET_HOURS), null);

  assert.equal(
    quietHoursResumeAt(NIGHT, DEFAULT_QUIET_HOURS)?.toISOString(),
    "2026-03-11T08:00:00.000Z",
    "à 23 h, la plage se termine le lendemain à 8 h",
  );
  assert.equal(
    quietHoursResumeAt(new Date("2026-03-11T05:00:00.000Z"), DEFAULT_QUIET_HOURS)?.toISOString(),
    "2026-03-11T08:00:00.000Z",
    "à 5 h, la plage se termine le même jour",
  );
  assert.equal(
    quietHoursResumeAt(NIGHT, { ...DEFAULT_QUIET_HOURS, offsetMinutes: 60 })?.toISOString(),
    "2026-03-11T07:00:00.000Z",
    "UTC+1 : 8 h locales = 7 h UTC",
  );
});

test("silence : le CRITIQUE n'est jamais mis en silence", () => {
  const critical = applyQuietHours({
    channels: ["in_app", "push"],
    level: "critical",
    settings: DEFAULT_QUIET_HOURS,
    now: NIGHT,
  });
  assert.deepEqual(critical.channels, ["in_app", "push"]);
  assert.equal(critical.pushDeferred, false);

  const transactional = applyQuietHours({
    channels: ["in_app", "push"],
    level: "marketing",
    settings: DEFAULT_QUIET_HOURS,
    now: NIGHT,
  });
  assert.deepEqual(transactional.channels, ["in_app"], "la cloche reste, la push attend");
  assert.equal(transactional.pushDeferred, true);
  assert.equal(transactional.resumeAt, "2026-03-11T08:00:00.000Z");

  /* Transactionnel (commandes, livraisons) et chat : JAMAIS mis en silence. */
  const business = applyQuietHours({
    channels: ["in_app", "push"],
    level: "transactional",
    settings: DEFAULT_QUIET_HOURS,
    now: NIGHT,
  });
  assert.deepEqual(business.channels, ["in_app", "push"], "une commande la nuit doit alerter");
  assert.equal(business.pushDeferred, false);

  const daytime = applyQuietHours({
    channels: ["in_app", "push"],
    level: "marketing",
    settings: DEFAULT_QUIET_HOURS,
    now: NOON,
  });
  assert.deepEqual(daytime.channels, ["in_app", "push"]);
  assert.equal(daytime.pushDeferred, false);
});

test("silence : validation stricte du réglage envoyé par l'utilisateur", () => {
  const good = parseQuietHoursSettings({ enabled: true, startHour: 22, endHour: 7, offsetMinutes: 120 });
  assert.equal(good.ok, true);
  assert.deepEqual(good.value, { enabled: true, startHour: 22, endHour: 7, offsetMinutes: 120 });

  assert.equal(parseQuietHoursSettings({ startHour: 24, endHour: 7 }).ok, false);
  assert.equal(parseQuietHoursSettings({ startHour: -1, endHour: 7 }).ok, false);
  assert.equal(parseQuietHoursSettings({ startHour: 21, endHour: 21 }).ok, false);
  assert.equal(parseQuietHoursSettings({ startHour: "nuit", endHour: 7 }).ok, false);
  assert.equal(parseQuietHoursSettings(null).ok, false);
  assert.equal(parseQuietHoursSettings("21-8").ok, false);

  /* Un décalage aberrant est borné, jamais refusé (il ne casse rien). */
  assert.equal(parseQuietHoursSettings({ startHour: 21, endHour: 8, offsetMinutes: 99999 }).value.offsetMinutes, 840);
});

test("silence : lecture d'une ligne en base (ou de son absence)", () => {
  assert.deepEqual(toQuietHoursSettings(null), DEFAULT_QUIET_HOURS);
  assert.deepEqual(
    toQuietHoursSettings({ enabled: false, start_hour: 23, end_hour: 6, offset_minutes: -120 }),
    { enabled: false, startHour: 23, endHour: 6, offsetMinutes: -120 },
  );
  assert.equal(describeQuietHours(DEFAULT_QUIET_HOURS), "Silence de 21 h à 8 h");
  assert.equal(describeQuietHours({ ...DEFAULT_QUIET_HOURS, enabled: false }), "Aucune plage de silence");
});

test("plan : la nuit, une promo garde la cloche et attend (push reportée)", () => {
  const plan = planNotifications({
    eventKey: "promo.started",
    recipients: [{ ...BUYER, quietHours: DEFAULT_QUIET_HOURS }],
    now: NIGHT,
  });

  assert.equal(plan.jobs.length, 1);
  assert.deepEqual(plan.jobs[0].channels, ["in_app"]);
  assert.equal(plan.quietDeferred.length, 1);
  assert.equal(plan.quietDeferred[0].resumeAt, "2026-03-11T08:00:00.000Z");
  assert.equal(plan.deferred.length, 0, "la cloche n'est pas différée");
});

test("plan : un message de chat ou une commande la nuit ALERTE quand même", () => {
  const chat = planNotifications({
    eventKey: "chat.order_message",
    recipients: [{ ...BUYER, quietHours: DEFAULT_QUIET_HOURS }],
    now: NIGHT,
  });
  assert.ok(chat.jobs[0]?.channels.includes("push"), "le chat ne doit jamais être mis en silence");
  assert.equal(chat.quietDeferred.length, 0);

  const order = planNotifications({
    eventKey: "order.shipped",
    recipients: [{ ...BUYER, quietHours: DEFAULT_QUIET_HOURS }],
    now: NIGHT,
  });
  assert.ok(order.jobs[0]?.channels.includes("push"), "une commande la nuit doit alerter");
  assert.equal(order.quietDeferred.length, 0);
});

test("plan : un paiement la nuit part quand même en push", () => {
  const plan = planNotifications({
    eventKey: "payment.completed",
    recipients: [{ ...BUYER, quietHours: DEFAULT_QUIET_HOURS }],
    now: NIGHT,
  });

  assert.equal(plan.jobs.length, 1);
  assert.ok(plan.jobs[0].channels.includes("in_app"));
  assert.ok(plan.jobs[0].channels.includes("push"), "le critique ignore la plage de silence");
  assert.equal(plan.quietDeferred.length, 0);
});


test("plan : sans aucun canal restant, l'envoi est REPORTÉ (jamais perdu)", () => {
  const plan = planNotifications({
    eventKey: "promo.started",
    recipients: [
      { ...BUYER, quietHours: DEFAULT_QUIET_HOURS, preferences: { in_app: false, push: true } },
    ],
    now: NIGHT,
  });

  assert.equal(plan.jobs.length, 0, "pas de cloche : l'utilisateur l'a coupée");
  assert.equal(plan.deferred[0]?.reason, "quiet");
});

test("plan : en journée, la plage de silence ne change rien", () => {
  const plan = planNotifications({
    eventKey: "order.shipped",
    recipients: [{ ...BUYER, quietHours: DEFAULT_QUIET_HOURS }],
    now: NOON,
  });

  assert.deepEqual(plan.jobs[0].channels, ["in_app", "push"]);
  assert.equal(plan.quietDeferred.length, 0);
});
