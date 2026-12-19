import assert from "node:assert/strict";
import test from "node:test";

import {
  nextPollDelayMs,
  startPolling,
} from "../../app/lib/client/polling";

/**
 * IBXpress – Sondage sobre : garde-fous de CONSOMMATION.
 *
 * Ces tests protègent la règle qui évite d'épuiser un plan Supabase gratuit :
 *   * jamais d'appel plus rapproché que la cadence demandée ;
 *   * jamais de dépassement de la borne de ralentissement ;
 *   * reprise immédiate au retour sur l'onglet (une seule fois) ;
 *   * `stop()` arrête réellement les appels.
 */

test("nextPollDelayMs – cadence nominale respectée", () => {
  assert.equal(nextPollDelayMs(15_000, 0), 15_000);
  assert.equal(nextPollDelayMs(60_000, 0), 60_000);
});

test("nextPollDelayMs – ralentissement progressif puis plafonné", () => {
  assert.equal(nextPollDelayMs(1_000, 0), 1_000);
  assert.equal(nextPollDelayMs(1_000, 1), 2_000);
  assert.equal(nextPollDelayMs(1_000, 2), 3_000);
  assert.equal(nextPollDelayMs(1_000, 3), 4_000);
  // Au-delà, la borne par défaut (×4) empêche d'attendre indéfiniment.
  assert.equal(nextPollDelayMs(1_000, 10), 4_000);
  // Borne personnalisable.
  assert.equal(nextPollDelayMs(1_000, 10, 2), 2_000);
});

test("nextPollDelayMs – valeurs absurdes neutralisées", () => {
  // Pas de 0 ms : ce serait une boucle infinie de requêtes.
  assert.equal(nextPollDelayMs(0, 0), 60_000);
  assert.equal(nextPollDelayMs(-5, 0), 60_000);
  assert.equal(nextPollDelayMs(Number.NaN, 0), 60_000);
  // Nombre d'échecs incohérent (négatif) : traité comme 0.
  assert.equal(nextPollDelayMs(1_000, -3), 1_000);
});

test("startPolling – exécute immédiatement, puis à la cadence, puis s'arrête", async () => {
  let calls = 0;
  const handle = startPolling(() => {
    calls += 1;
  }, { intervalMs: 10 });

  await sleep(5);
  assert.equal(calls, 1, "la première exécution doit être immédiate");

  await sleep(45);
  assert.ok(calls >= 2, "le sondage doit se répéter");

  handle.stop();
  const afterStop = calls;
  await sleep(40);
  assert.equal(calls, afterStop, "stop() doit arrêter définitivement le sondage");
});

test("startPolling – runImmediately=false n'appelle pas tout de suite", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const handle = startPolling(() => {
    calls += 1;
  }, { intervalMs: 30, runImmediately: false });

  try {
    t.mock.timers.tick(29);
    assert.equal(calls, 0);
    t.mock.timers.tick(1);
    assert.equal(calls, 1);
    // Laisser le callback asynchrone programmer le prochain appel.
    await Promise.resolve();
    t.mock.timers.tick(29);
    assert.equal(calls, 1);
    t.mock.timers.tick(1);
    assert.equal(calls, 2);
  } finally {
    handle.stop();
  }
});

test("startPolling – jamais deux appels simultanés", async () => {
  let running = 0;
  let maxRunning = 0;
  const handle = startPolling(
    async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await sleep(25);
      running -= 1;
    },
    { intervalMs: 1 },
  );

  await sleep(90);
  handle.stop();

  assert.equal(maxRunning, 1, "une seule requête en vol à la fois");
});

test("startPolling – un échec n'arrête pas le sondage", async () => {
  let calls = 0;
  const handle = startPolling(
    () => {
      calls += 1;
      throw new Error("route en panne");
    },
    { intervalMs: 5 },
  );

  await sleep(40);
  handle.stop();
  assert.ok(calls >= 2, "après un échec, le sondage continue (ralenti)");
});

test("startPolling – runNow force un appel immédiat", async () => {
  let calls = 0;
  const handle = startPolling(() => {
    calls += 1;
  }, { intervalMs: 60_000, runImmediately: false });

  assert.equal(calls, 0);
  await handle.runNow();
  assert.equal(calls, 1);
  handle.stop();
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
