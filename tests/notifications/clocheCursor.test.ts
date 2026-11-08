import test from "node:test";
import assert from "node:assert/strict";

import {
  cursorFilterExpression,
  decodeCursor,
  encodeCursor,
} from "../../app/lib/notifications/cloche";

/**
 * CLOCH — curseur STABLE `(created_at, id)`.
 *
 * Deux notifications écrites dans la même milliseconde ne doivent être ni
 * sautées ni dupliquées entre deux pages.
 */

const ID_A = "3e1b3c1e-1111-4a2b-9c3d-1a2b3c4d5e6f";
const ID_B = "3e1b3c1e-2222-4a2b-9c3d-1a2b3c4d5e6f";
const AT = "2026-03-10T12:00:00.000Z";

test("curseur : aller-retour complet (timestamp identique, ids différents)", () => {
  const cursorA = decodeCursor(encodeCursor(AT, ID_A));
  const cursorB = decodeCursor(encodeCursor(AT, ID_B));

  assert.deepEqual(cursorA, { createdAt: AT, id: ID_A });
  assert.deepEqual(cursorB, { createdAt: AT, id: ID_B });

  /* Même horodatage : les deux curseurs restent DIFFÉRENTS (donc stables). */
  assert.notEqual(
    cursorFilterExpression(cursorA!),
    cursorFilterExpression(cursorB!),
    "deux lignes au même instant produisent deux filtres distincts",
  );
});

test("curseur : l'expression reproduit l'ordre created_at DESC, id DESC", () => {
  assert.equal(
    cursorFilterExpression({ createdAt: AT, id: ID_A }),
    `created_at.lt.${AT},and(created_at.eq.${AT},id.lt.${ID_A})`,
  );
});

test("curseur : toute valeur non sûre est refusée (jamais d'injection PostgREST)", () => {
  assert.equal(cursorFilterExpression({ createdAt: "pas une date", id: ID_A }), null);
  assert.equal(cursorFilterExpression({ createdAt: AT, id: "abc" }), null, "id trop court");
  assert.equal(cursorFilterExpression({ createdAt: AT, id: `${ID_A})or(id.neq.` }), null);
  assert.equal(
    cursorFilterExpression({ createdAt: `${AT},id.gt.${ID_B}`, id: ID_A }),
    null,
    "virgule dans la date",
  );
  assert.equal(cursorFilterExpression({ createdAt: "", id: "" }), null);
});

test("curseur : un curseur invalide ne produit aucune expression", () => {
  assert.equal(decodeCursor("invalide"), null);
  assert.equal(decodeCursor(`${AT}|`), null);
  assert.equal(decodeCursor(`|${ID_A}`), null);
  assert.equal(decodeCursor(null), null);
});
