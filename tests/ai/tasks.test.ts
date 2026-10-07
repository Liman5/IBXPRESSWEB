/**
 * IBXpress – IBX AI Core : catalogue des fonctions IA.
 *
 * Le point cle : une fonction marquee `implemented: false` n'est JAMAIS servie.
 * On ne promet pas un agent qui n'existe pas.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AI_CAPABILITIES, AI_TASKS } from "../../app/lib/ai/constants";
import {
  AI_TASK_CATALOG,
  cacheableTasks,
  getTaskRequirements,
  isImplementedTask,
  taskLabel,
  tasksRequiring,
} from "../../app/lib/ai/tasks";

describe("catalogue des fonctions", () => {
  it("la traduction est la fonction livree, et elle est mise en cache", () => {
    const requirements = getTaskRequirements(AI_TASKS.TRANSLATION);

    assert.ok(requirements);
    assert.equal(requirements?.implemented, true);
    assert.equal(requirements?.cacheable, true);
    assert.equal(requirements?.capability, AI_CAPABILITIES.TEXT);
    assert.equal(requirements?.unit, "request");
  });

  it("les fonctions livrées sont disponibles, et la seule exception est annoncée", () => {
    for (const task of [
      AI_TASKS.SEARCH,
      AI_TASKS.SEARCH_PHOTO,
      AI_TASKS.LISTING,
      AI_TASKS.CHAT,
      AI_TASKS.SELLER_ASSISTANT,
      AI_TASKS.IMAGE_GENERATE,
      AI_TASKS.IMAGE_ENHANCE,
    ]) {
      assert.equal(isImplementedTask(task), true, `${task} doit être servi`);
      assert.equal(getTaskRequirements(task)?.implemented, true);
    }

    // La retouche d'une photo réelle est branchée AVEC une limite explicite :
    // elle produit une PROPOSITION et n'écrase jamais la photo d'origine.
    assert.match(
      getTaskRequirements(AI_TASKS.IMAGE_ENHANCE)?.description ?? "",
      /PROPOSITION/,
    );
  });

  it("les fonctions d'image sont facturees a l'image, pas a la requete", () => {
    assert.equal(getTaskRequirements(AI_TASKS.IMAGE_GENERATE)?.unit, "image");
    assert.equal(getTaskRequirements(AI_TASKS.IMAGE_ENHANCE)?.unit, "image");
    assert.equal(getTaskRequirements(AI_TASKS.SEARCH_PHOTO)?.capability, AI_CAPABILITIES.VISION);
  });

  it("une fonction inconnue ne devient pas une fonction valide par accident", () => {
    assert.equal(getTaskRequirements("nawak"), null);
    assert.equal(getTaskRequirements(""), null);
    assert.equal(isImplementedTask("nawak"), false);
    assert.equal(taskLabel("nawak"), "nawak", "le libellé de repli reste le nom technique");
  });

  it("chaque fonction publie un libelle et une description lisibles", () => {
    for (const entry of Object.values(AI_TASK_CATALOG)) {
      assert.ok(entry.label.length > 0, `${entry.task} sans libellé`);
      assert.ok(entry.description.length > 10, `${entry.task} sans description utile`);
    }
  });

  it("tasksRequiring et cacheableTasks restent coherents", () => {
    const imageTasks = tasksRequiring(AI_CAPABILITIES.IMAGE);
    assert.equal(imageTasks.length, 2);

    const cached = cacheableTasks().map((entry) => entry.task);
    assert.ok(cached.includes(AI_TASKS.TRANSLATION));
    assert.equal(cached.includes(AI_TASKS.CHAT), false, "le chat ne doit pas être mis en cache");
  });
});
