// Opt-in, one owner per run. Dry run by default. No deletion in Supabase.
import { createClient } from "@supabase/supabase-js";
import {
  cloud,
  segment,
  compress,
  enrolled,
} from "../app/lib/ibx-ai/continuity.ts";
const env = process.env,
  owner = env.IBX_IMPORT_USER;
if (!/^[a-f0-9-]{36}$/i.test(owner || ""))
  throw Error("IBX_IMPORT_USER requis");
const db = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);
const write = process.argv.includes("--sync"),
  verify = process.argv.includes("--verify");
if ((write || verify) && !enrolled(owner)) throw Error("Compte hors pilote");
async function read(q) {
  const { data, error } = await q;
  if (error) throw Error(error.code);
  return data;
}
async function consent() {
  if (
    !(
      await read(
        db
          .from("ibx_ai_preferences")
          .select("enabled")
          .eq("user_id", owner)
          .single(),
      )
    ).enabled
  )
    throw Error("Consentement absent");
}
let threads = 0,
  source = 0,
  synced = 0,
  archived = 0;
await consent();
let cursor = env.IBX_IMPORT_AFTER || "";
while (true) {
  let req = db
    .from("ibx_ai_conversations")
    .select("id")
    .eq("user_id", owner)
    .order("id")
    .limit(20);
  if (cursor) req = req.gt("id", cursor);
  const list = await read(req);
  if (!list.length) break;
  for (const { id: thread } of list) {
    await consent();
    let after = "",
      num = 0;
    while (true) {
      let q = db
        .from("ibx_ai_messages")
        .select(
          "id,role,content,created_at,tool,payload,user_id,conversation_id",
        )
        .eq("conversation_id", thread)
        .eq("user_id", owner)
        .order("id")
        .limit(30);
      if (after) q = q.gt("id", after);
      const data = await read(q);
      if (!data.length) break;
      if (data.some((x) => x.user_id !== owner || x.conversation_id !== thread))
        throw Error("Propriétaire incohérent");
      source += data.length;
      const messages = data.map((x) => ({ ...x, createdAt: x.created_at }));
      const rows = segment(messages);
      num += rows.length;
      if (write && rows.length)
        await cloud(owner, {
          op: "sync",
          thread,
          rows,
          summary: compress(messages),
        });
      if (verify && rows.length) {
        const result = await cloud(owner, { op: "verify", thread, rows });
        if (result.verified !== rows.length)
          throw Error(
            "Messages absents ou différents. Relancer après archivage.",
          );
        archived += result.verified;
      }
      after = data.at(-1).id;
    }
    threads++;
    synced += num;
    cursor = thread;
    console.log({
      threads,
      source,
      eligible: synced,
      archived,
      checkpoint: cursor,
    });
  }
}
console.log({ write, verify, threads, source, eligible: synced, archived });
