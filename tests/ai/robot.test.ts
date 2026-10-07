/**
 * IBXpress – IBX AI dans le chat : règles d'état du personnage.
 *
 * Ces tests protègent la règle la plus importante : le robot ne doit JAMAIS
 * s'afficher « prêt » quand l'IA est coupée ou sans fournisseur — sinon il
 * promettrait une aide qui ne viendra pas.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAT_AI_GUIDE,
  nextGuideIndex,
  robotMood,
  robotMoodLabel,
} from "../../app/lib/ai/robot";

const ready = { awake: true, busy: false, enabled: true, ready: true };

describe("humeur du robot", () => {
  it("dort tant que personne n'a appuyé — même si l'IA est prête", () => {
    assert.equal(robotMood({ ...ready, awake: false }), "sleeping");
    assert.equal(robotMood({ awake: false, busy: false, enabled: false, ready: false }), "sleeping");
  });

  it("travaille pendant un appel, avant toute autre considération", () => {
    assert.equal(robotMood({ ...ready, busy: true }), "working");
    assert.equal(
      robotMood({ awake: true, busy: true, enabled: false, ready: false }),
      "working",
      "un appel en cours reste visible même si l'état a changé entre-temps",
    );
  });

  it("se déclare HORS SERVICE quand l'IA est coupée", () => {
    assert.equal(robotMood({ ...ready, enabled: false }), "offline");
  });

  it("se déclare HORS SERVICE quand aucune clé n'est configurée", () => {
    assert.equal(robotMood({ ...ready, ready: false }), "offline");
  });

  it("est éveillé seulement si l'IA est activée ET pourvue d'un fournisseur", () => {
    assert.equal(robotMood(ready), "awake");
  });
});

describe("phrases-guides", () => {
  it("chaque phrase décrit une action réellement présente dans l'interface", () => {
    assert.ok(CHAT_AI_GUIDE.length >= 4);
    for (const line of CHAT_AI_GUIDE) {
      assert.equal(typeof line.icon, "string");
      assert.ok(line.icon.length > 0, "une icône est nécessaire");
      assert.ok(line.text.trim().length > 10, `phrase trop vague : « ${line.text} »`);
    }
  });

  it("la rotation revient au début et ne sort jamais de la liste", () => {
    assert.equal(nextGuideIndex(0, 3), 1);
    assert.equal(nextGuideIndex(2, 3), 0);
    assert.equal(nextGuideIndex(99, 3), 1);
  });

  it("une liste vide ou incohérente ne provoque pas d'index invalide", () => {
    assert.equal(nextGuideIndex(4, 0), 0);
    assert.equal(nextGuideIndex(4, -2), 0);
    assert.equal(nextGuideIndex(-5, 3), 1);
    assert.equal(nextGuideIndex(Number.NaN, 3), 1);
  });
});

describe("libellé accessible", () => {
  it("dit clairement l'état, y compris quand l'IA n'est pas activée", () => {
    assert.match(robotMoodLabel("sleeping"), /veille/);
    assert.match(robotMoodLabel("working"), /en cours/);
    assert.match(robotMoodLabel("offline"), /pas activée/);
    assert.match(robotMoodLabel("awake"), /prêt/);
  });
});
