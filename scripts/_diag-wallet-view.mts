/**
 * IBXpress – DIAGNOSTIC (lecture seule) : ce que le portefeuille AFFICHE.
 *
 * On reproduit exactement le calcul de `GET /api/wallet` et de la liste
 * « Commandes à régler », pour comprendre :
 *   1. quel solde disponible chaque portefeuille renvoie (client/vendeur/livreur) ;
 *   2. quelles commandes le client voit comme « à régler », avec leur statut réel.
 *
 * Aucune écriture : ce script ne modifie rien.
 *
 * Usage : npx tsx scripts/_diag-wallet-view.mts [email-ou-partial]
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
const supabase = createServiceClient();

async function main() {
  const hint = process.argv[2] ?? "";

  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .ilike("email", `%${hint}%`)
    .limit(5);

  if (error) {
    console.error("profiles :", error.message);
    process.exit(1);
  }

  if (!profiles || profiles.length === 0) {
    console.log("Aucun compte trouvé. Passer un fragment d'e-mail en argument.");
    return;
  }

  for (const profile of profiles) {
    console.log(`\n══════ ${profile.email} (${profile.id}) ══════`);

    // ── Les portefeuilles, tels que le registre les voit ─────────────────────
    const { data: wallets } = await supabase
      .from("wallets")
      .select("*")
      .eq("owner_id", profile.id);

    for (const wallet of wallets ?? []) {
      const { data: summary } = await supabase.rpc("wallet_summary", { p_wallet_id: wallet.id });
      const row = (Array.isArray(summary) ? summary[0] : summary) as Record<string, unknown> | null;
      console.log(
        `  • wallet ${wallet.wallet_type} (${String(wallet.id).slice(0, 8)})`
        + ` → disponible=${row?.available ?? "?"}`
        + ` en attente=${row?.pending ?? "?"}`
        + ` bloqué=${row?.held ?? "?"}`
        + ` litige=${row?.disputed ?? "?"}`,
      );
    }

    // ── La boutique et le profil livreur : c'est ce qui ouvre les autres onglets
    const { data: seller } = await supabase
      .from("seller_profiles")
      .select("id, application_status, is_banned")
      .eq("user_id", profile.id)
      .maybeSingle();

    const { data: driver } = await supabase
      .from("delivery_drivers")
      .select("id, status, suspended_at")
      .eq("profile_id", profile.id)
      .maybeSingle();

    console.log(
      `  • boutique : ${seller ? `${seller.application_status}${seller.is_banned ? " (bannie)" : ""}` : "aucune"}`
      + ` · livreur : ${driver ? `${driver.status}${driver.suspended_at ? " (suspendu)" : ""}` : "aucun"}`,
    );

    // ── Les commandes vues comme « à régler » ───────────────────────────────
    const { data: orders } = await supabase
      .from("orders")
      .select("id, total_amount, currency, status, payment_status, payment_method, created_at")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false });

    const unpaid = (orders ?? []).filter((row) => row.payment_status !== "paid");
    console.log(`  • commandes : ${(orders ?? []).length} au total · ${unpaid.length} NON payées`);
    for (const row of unpaid) {
      const age = row.created_at
        ? Math.round((Date.now() - new Date(String(row.created_at)).getTime()) / 86_400_000)
        : null;
      console.log(
        `      ${String(row.id).slice(0, 8)} · ${row.total_amount} ${row.currency}`
        + ` · statut=${row.status} · paiement=${row.payment_status ?? "—"}/${row.payment_method ?? "—"}`
        + `${age === null ? "" : ` · il y a ${age} j`}`,
      );
    }
  }
}

void main();
