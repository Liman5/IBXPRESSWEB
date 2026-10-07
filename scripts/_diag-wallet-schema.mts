/**
 * Diagnostic LECTURE SEULE : installation du PORTEFEUILLE IBX en base.
 *
 * POURQUOI : payer une commande avec le solde peut renvoyer « Erreur base de
 * données (orders). » quand une migration n'est pas encore exécutée (colonnes
 * ajoutées par les fichiers 58, 62, 67…). Ce script dit exactement ce qui
 * manque, et quel fichier exécuter — il ne modifie RIEN.
 *
 * Usage : npx tsx scripts/_diag-wallet-schema.mts
 */

import { readFileSync } from "node:fs";

for (const rawLine of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) continue;
  const at = line.indexOf("=");
  if (at <= 0) continue;
  if (!process.env[line.slice(0, at)]) process.env[line.slice(0, at)] = line.slice(at + 1);
}

const { createServiceClient } = await import("../app/lib/supabaseServer");
const db = createServiceClient();

/**
 * Traduire une erreur en diagnostic : on réutilise le module applicatif, qui
 * distingue un VRAI manque de schéma d'une panne réseau (`fetch failed` ne veut
 * pas dire « colonne absente »).
 */
const { describeSchemaError } = await import("../app/lib/wallet/schemaErrors");

/** Ce que le paiement par le solde attend, avec la migration qui l'apporte. */
const COLUMN_CHECKS: { migration: string; table: string; columns: string[] }[] = [
  {
    migration: "prisma/sql/58_delivery_architecture_gaps.sql",
    table: "orders",
    columns: ["payment_status", "checkout_group_id", "delivery_method"],
  },
  {
    migration: "prisma/sql/62_delivery_fee_cod.sql",
    table: "orders",
    columns: ["cod_expected_amount", "cod_amount"],
  },
  {
    migration: "prisma/sql/66_wallet_payment_method.sql (enum wallet)",
    table: "orders",
    columns: ["payment_method"],
  },
  {
    migration: "prisma/sql/67_wallet_sandbox.sql",
    table: "orders",
    columns: ["wallet_transaction_id", "paid_at"],
  },
  {
    migration: "prisma/sql/69_wallet_settings.sql",
    table: "wallet_settings",
    columns: ["sandbox_enabled", "sandbox_max_deposit"],
  },
];

/** Tables du registre (migration 65) : sans elles, aucun solde n'existe. */
const TABLE_CHECKS: { migration: string; table: string }[] = [
  { migration: "prisma/sql/65_wallet_ledger.sql", table: "wallets" },
  { migration: "prisma/sql/65_wallet_ledger.sql", table: "wallet_accounts" },
  { migration: "prisma/sql/65_wallet_ledger.sql", table: "ledger_transactions" },
  { migration: "prisma/sql/65_wallet_ledger.sql", table: "payment_intents" },
];

/** Requête de lecture minimale : limite 0 → aucune ligne, mais le plan est vérifié. */
async function probe(table: string, columns: string): Promise<string | null> {
  const { error } = await db.from(table).select(columns).limit(0);
  return error ? String(error.message ?? error) : null;
}

let problems = 0;

console.log("── Portefeuille IBX : schéma attendu ──────────────────────────────\n");

for (const check of TABLE_CHECKS) {
  const error = await probe(check.table, "*");
  if (!error) {
    console.log(`✓ table « ${check.table} »`);
    continue;
  }

  const schemaMessage = describeSchemaError({ message: error }, check.table);
  if (schemaMessage) {
    problems += 1;
    console.log(`✗ table « ${check.table} » : ${error}`);
    console.log(`  → ${schemaMessage}\n`);
  } else {
    // Panne réseau / droits : ce n'est pas un manque de schéma.
    console.log(`? table « ${check.table} » : vérification impossible (${error})`);
  }
}

console.log("");

for (const check of COLUMN_CHECKS) {
  const error = await probe(check.table, check.columns.join(","));
  if (!error) {
    console.log(`✓ ${check.table} : ${check.columns.join(", ")}`);
    continue;
  }

  const schemaMessage = describeSchemaError({ message: error }, check.table);
  if (schemaMessage) {
    problems += 1;
    console.log(`✗ ${check.table}.${check.columns.join(", ")} : ${error}`);
    console.log(`  → ${schemaMessage}\n`);
  } else {
    console.log(`? ${check.table}.${check.columns.join(", ")} : vérification impossible (${error})`);
  }
}

console.log("");

/** Fonction du registre : c'est elle qui débite réellement le solde. */
const rpc = await db.rpc("wallet_summary", { p_wallet_id: "00000000-0000-0000-0000-000000000000" });
const functionMissing = /could not find the function|does not exist/i.test(
  String(rpc.error?.message ?? ""),
);
if (functionMissing) {
  problems += 1;
  console.log("✗ fonction wallet_summary() absente → exécutez prisma/sql/65_wallet_ledger.sql");
} else {
  console.log("✓ fonctions du registre (wallet_summary)");
}

/**
 * PONT GAINS ⇄ PORTEFEUILLE LIVREUR (migration 72) : sans lui, les rémunérations
 * de livraison ne sont jamais créditées dans le portefeuille du livreur, et son
 * solde « disponible » reste à zéro.
 */
const bridge = await db.rpc("wallet_credit_courier_earning", {
  p_driver_id: "00000000-0000-0000-0000-000000000000",
  p_delivery_id: "00000000-0000-0000-0000-000000000000",
  p_amount: 0,
  p_currency: "XOF",
});
const bridgeMissing = /could not find the function|does not exist/i.test(
  String(bridge.error?.message ?? ""),
);
if (bridgeMissing) {
  problems += 1;
  console.log(
    "✗ pont gains ⇄ portefeuille livreur absent → exécutez prisma/sql/72_courier_wallet_bridge.sql",
  );
} else {
  console.log("✓ pont gains de livraison ⇄ portefeuille livreur (migration 72)");
}

/**
 * Code PIN du portefeuille (migration 74) : sans lui, la protection volontaire
 * demandée par l'utilisateur n'existe pas — l'API répondrait toujours
 * « aucun code PIN ».
 */
const pin = await db.rpc("wallet_pin_state", {
  p_user_id: "00000000-0000-0000-0000-000000000000",
});
const pinMissing = /could not find the function|does not exist/i.test(
  String(pin.error?.message ?? ""),
);
if (pinMissing) {
  problems += 1;
  console.log("✗ code PIN du portefeuille absent → exécutez prisma/sql/74_wallet_pin.sql");
} else {
  console.log("✓ code PIN du portefeuille (migration 74)");
}

/**
 * Lecture rapide du portefeuille (migration 75) : sans elle, chaque portefeuille
 * affiché demande deux allers-retours au lieu d'un (le repli existe, mais l'écran
 * est plus lent).
 */
const fast = await db.rpc("wallet_overview", {
  p_owner_id: "00000000-0000-0000-0000-000000000000",
  p_wallet_type: "customer",
  p_currency: "XOF",
});
const fastMissing = /could not find the function|does not exist/i.test(
  String(fast.error?.message ?? ""),
);
if (fastMissing) {
  problems += 1;
  console.log(
    "✗ lecture rapide du portefeuille absente → exécutez prisma/sql/75_wallet_overview_and_pin_email.sql",
  );
} else {
  console.log("✓ lecture rapide du portefeuille + code PIN par e-mail (migration 75)");
}

/**
 * Clôture des commandes impayées (migration 76) : sans elle, l'administration ne
 * peut pas arrêter de proposer au client des commandes livrées et jamais réglées
 * — elles resteraient indéfiniment dans « Commandes à régler ».
 *
 * Appel INOFFENSIF : la liste est vide (identifiant inexistant), donc 0 ligne.
 */
const writeOff = await db.rpc("admin_write_off_orders", {
  p_order_ids: ["00000000-0000-0000-0000-0000000000fe"],
  p_reason: "diagnostic de schéma (aucune commande visée)",
  p_actor: "00000000-0000-0000-0000-000000000000",
});
if (/could not find the function|does not exist/i.test(String(writeOff.error?.message ?? ""))) {
  problems += 1;
  console.log(
    "✗ clôture des commandes impayées absente → exécutez prisma/sql/76_order_payment_write_off.sql",
  );
} else {
  console.log("✓ clôture des commandes impayées (migration 76)");
}

/**
 * Résolution du vendeur → compte (migration 70). Sans elle, le paiement par le
 * solde échoue sur la clé étrangère `wallets.owner_id_fkey`, car un vendeur de
 * commande est une BOUTIQUE (`seller_profiles.id`) et non un COMPTE (`profiles.id`).
 */
const owner = await db.rpc("seller_wallet_owner", { p_id: "00000000-0000-0000-0000-0000000000ff" });
if (/could not find the function|does not exist/i.test(String(owner.error?.message ?? ""))) {
  problems += 1;
  console.log(
    "✗ fonction seller_wallet_owner() absente → exécutez prisma/sql/70_fix_seller_wallet_owner.sql",
  );
} else {
  console.log("✓ résolution vendeur → compte (seller_wallet_owner)");
}

console.log("");

if (problems === 0) {
  console.log("Tout est en place : le paiement par le solde peut fonctionner.");
} else {
  console.log(`${problems} élément(s) manquant(s) : exécutez les fichiers indiqués (dans l'ordre croissant) puis relancez ce script.`);
}
