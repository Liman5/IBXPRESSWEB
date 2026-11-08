/** Verdict (jetable) : envoi réel puis accusé de remise Expo → FCM. */
import { readFileSync } from "node:fs";

const env: Record<string, string> = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const i = line.indexOf("=");
  if (i <= 0) continue;
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
for (const [k, v] of Object.entries(env)) process.env[k] ??= v;

const { createClient } = await import("@supabase/supabase-js");
const { notifyChatMessage } = await import("../app/lib/notifications/integrations");

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const { data: conv } = await supabase
  .from("conversations")
  .select("id, buyer_id, seller_last_read_at")
  .not("buyer_id", "is", null)
  .order("last_message_at", { ascending: false })
  .limit(1)
  .maybeSingle();

const row = conv as { id: string; buyer_id: string; seller_last_read_at: string | null } | null;
if (!row) {
  console.log("aucune conversation");
  process.exit(1);
}

console.log(`Lecture vendeur : ${row.seller_last_read_at ?? "jamais"}`);
const before = new Date().toISOString();

await notifyChatMessage(supabase, {
  conversationId: row.id,
  senderId: row.buyer_id,
  senderName: "Diagnostic",
});

await new Promise((resolve) => setTimeout(resolve, 6000));

const { data: rows } = await supabase
  .from("notifications")
  .select("created_at, status, provider_reference, failure_reason")
  .eq("channel", "push")
  .gte("created_at", before)
  .order("created_at", { ascending: false });

const latest = (rows ?? [])[0] as
  | { status: string; provider_reference: string | null; failure_reason: string | null }
  | undefined;

console.log(`Ligne push : ${latest?.status ?? "AUCUNE"} | ticket=${latest?.provider_reference ?? "-"}`);

if (!latest?.provider_reference || latest.provider_reference.startsWith("expo:")) {
  console.log("Ticket inexploitable (code serveur encore ancien ou envoi non effectué).");
  process.exit(0);
}

await new Promise((resolve) => setTimeout(resolve, 10000));

const response = await fetch("https://exp.host/--/api/v2/push/getReceipts", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ ids: [latest.provider_reference] }),
});

const body = (await response.json()) as unknown;
console.log("\nVERDICT EXPO/FCM :", JSON.stringify(body, null, 2));
