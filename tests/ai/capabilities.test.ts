/**
 * IBXpress – IBX AI Core : « ce que l'IA sait faire » (suggestions des écrans).
 *
 * Ces tests protègent deux promesses :
 *   1. chaque suggestion correspond à une fonction RÉELLEMENT livrée (aucune
 *      promesse en l'air, même dans un simple texte d'interface) ;
 *   2. l'état affiché est sans ambiguïté — notamment le cas demandé : interrupteur
 *      ACTIVÉ mais aucune clé API encore posée.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AI_CAPABILITY_STORIES,
  capabilityIntro,
  capabilityStoriesFor,
} from "../../app/lib/ai/capabilities";
import { AI_TASKS } from "../../app/lib/ai/constants";
import { getTaskRequirements } from "../../app/lib/ai/tasks";

describe("suggestions IA : ce qui est annoncé", () => {
  it("chaque fonction livrée a une suggestion complète", () => {
    for (const task of Object.values(AI_TASKS)) {
      const story = AI_CAPABILITY_STORIES[task];

      assert.ok(story, `${task} n'a pas de suggestion`);
      assert.ok(story.title.length > 3, `${task} : titre trop court`);
      assert.ok(story.detail.length > 20, `${task} : détail trop court`);
      assert.equal(story.task, task, "la suggestion doit désigner SA fonction");
    }
  });

  it("aucune suggestion ne promet une fonction non livrée", () => {
    for (const story of Object.values(AI_CAPABILITY_STORIES)) {
      assert.equal(
        getTaskRequirements(story.task)?.implemented,
        true,
        `${story.task} n'est pas livrée`,
      );
    }
  });

  it("chaque écran montre d'abord ce qui le concerne", () => {
    assert.equal(capabilityStoriesFor("product")[0]?.task, AI_TASKS.IMAGE_ENHANCE);
    assert.equal(capabilityStoriesFor("chat")[0]?.task, AI_TASKS.TRANSLATION);
    assert.equal(capabilityStoriesFor("search")[0]?.task, AI_TASKS.SEARCH);
    assert.ok(capabilityStoriesFor("admin").length >= 4);
  });

  it("l'interrupteur ACTIVÉ sans clé est expliqué clairement", () => {
    const waiting = capabilityIntro({ enabled: true, ready: false, providers: [] });

    assert.equal(waiting.tone, "waiting");
    assert.match(waiting.text, /ACTIV/i);
    assert.match(waiting.text, /API_KEY/);
  });

  it("l'état est toujours dit sans ambiguïté", () => {
    assert.equal(capabilityIntro(null).tone, "off");
    assert.equal(capabilityIntro({ enabled: false }).tone, "off");

    const ready = capabilityIntro({ enabled: true, ready: true, providers: ["gemini"] });
    assert.equal(ready.tone, "ready");
    assert.match(ready.text, /gemini/);
  });
});
