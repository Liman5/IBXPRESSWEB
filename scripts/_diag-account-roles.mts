/**
 * Diagnostic LECTURE SEULE : rôle choisi à l'inscription vs rôle enregistré.
 *
 * Le rôle demandé par l'utilisateur vit dans `auth.users.raw_user_meta_data.role`
 * (lisible seulement par l'API d'administration), le rôle appliqué dans
 * `public.profiles.role`. Un écart explique un compte « Acheteur » alors que la
 * personne s'est inscrite comme livreur ou vendeur.
 *
 * Usage : npx tsx scripts/_diag-account-roles.mts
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

const profilesRes = await db.from("profiles").select("id, email, role");
if (profilesRes.error) {
  console.error("profiles illisible :", profilesRes.error.message);
  process.exit(1);
}

const roleById = new Map<string, string>(
  (profilesRes.data ?? []).map((row) => [String(row.id), String(row.role)]),
);

const users = await db.auth.admin.listUsers({ perPage: 200 });
if (users.error) {
  console.error("auth.admin.listUsers :", users.error.message);
  process.exit(1);
}

console.log(`Comptes : ${users.data.users.length}\n`);

let mismatches = 0;
for (const user of users.data.users) {
  const wanted = (user.user_metadata as Record<string, unknown> | null)?.role;
  const wantedLabel = typeof wanted === "string" && wanted.length > 0 ? wanted : "(non précisé)";
  const applied = roleById.get(user.id) ?? "(aucun profil)";
  const differs = typeof wanted === "string" && wanted !== applied;

  if (differs) mismatches += 1;
  console.log(
    `${differs ? "✗" : "·"} ${String(user.email ?? user.id).padEnd(34)} ` +
      `demandé=${wantedLabel.padEnd(16)} enregistré=${applied}`,
  );
}

console.log(`\nÉcarts : ${mismatches}`);
