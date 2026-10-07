/**
 * IBXpress – Diagnostic de SCHÉMA : tests.
 *
 * Ces messages sont ce que VOIT le client quand une brique n'est pas encore
 * installée côté serveur. Règle tenue ici : **aucun jargon** — pas de nom de
 * fichier `.sql`, pas de « migration », pas de « table ». Un client n'a rien à en
 * faire, et cela donnait l'impression d'une panne grave.
 *
 * La référence technique, elle, part dans les LOGS du serveur (voir
 * `logSchemaHint`), pas dans la réponse.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { describeSchemaError, describeWalletFailure } from "../../app/lib/wallet/schemaErrors";

/** Aucun message destiné au client ne doit contenir de vocabulaire d'exploitant. */
function assertNoJargon(message: string): void {
  assert.doesNotMatch(message, /\.sql/i, "aucun nom de fichier SQL");
  assert.doesNotMatch(message, /migration/i, "pas de mot « migration »");
  assert.doesNotMatch(message, /\btable\b/i, "pas de mot « table »");
  assert.doesNotMatch(message, /\bcolumn|colonne\b/i, "pas de mot « colonne »");
  assert.match(message, /réessayez|disponible|support/i, "le message doit être actionnable");
}

test("une colonne de paiement manquante donne un message compréhensible", () => {
  const message = describeSchemaError(
    { code: "42703", message: 'column "wallet_transaction_id" does not exist' },
    "orders",
  );

  assert.ok(message);
  assertNoJargon(message);
});

test("un statut de règlement manquant donne un message compréhensible", () => {
  const message = describeSchemaError(
    { code: "42703", message: 'column "payment_status" does not exist' },
    "orders",
  );

  assert.ok(message);
  assertNoJargon(message);
});

test("une table du portefeuille absente donne un message compréhensible", () => {
  const message = describeSchemaError(
    { code: "42P01", message: 'relation "public.wallets" does not exist' },
    "wallets",
  );

  assert.ok(message);
  assertNoJargon(message);
});

test("un échec de clé étrangère sur le portefeuille vendeur reste compréhensible", () => {
  const message = describeWalletFailure(
    'insert or update on table "wallets" violates foreign key constraint "wallets_owner_id_fkey"',
  );

  assertNoJargon(message);
});

test("un solde insuffisant du registre est traduit avec le montant qui manque", () => {
  const message = describeWalletFailure("Solde insuffisant : disponible 9000, demande 12000");

  assert.match(message, /il manque 3\s?000/);
  assert.match(message, /disponible 9\s?000/);
});

test("un message inconnu n'est pas perdu : il est transmis", () => {
  const message = describeWalletFailure("panic: something unexpected");

  assert.match(message, /something unexpected/);
});

test("une erreur qui n'est PAS un problème de schéma remonte telle quelle", () => {
  // Rien ne doit être masqué : une panne réelle n'est pas un diagnostic.
  assert.equal(
    describeSchemaError({ code: "23505", message: "duplicate key value" }, "orders"),
    null,
  );
  assert.equal(describeSchemaError(null, "orders"), null);
});
