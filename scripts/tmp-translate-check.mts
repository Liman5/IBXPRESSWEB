import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

import { translateText } from "../app/lib/ai/translations";
import { listProviderAvailability } from "../app/lib/ai/providers/registry";

const env = readFileSync(".env.local", "utf8");
const pick = (key: string) => {
  const line = env.split(/\r?\n/).find((row) => row.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^["']|["']$/g, "") : "";
};

for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
  process.env[key] = pick(key);
}
for (const line of env.split(/\r?\n/)) {
  if (/^[A-Z0-9_]+=/.test(line)) {
    const index = line.indexOf("=");
    const key = line.slice(0, index);
    if (!process.env[key]) process.env[key] = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
}

const supabase = createClient(pick("NEXT_PUBLIC_SUPABASE_URL"), pick("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  console.log("IBX_AI_ENABLED =", process.env.IBX_AI_ENABLED ?? "(absent)");
  console.log("fournisseurs disponibles :", listProviderAvailability());

  const settings = await supabase.from("ai_settings").select("*").limit(1).maybeSingle();
  console.log("ai_settings :", settings.error ? `ERREUR ${settings.error.message}` : JSON.stringify(settings.data));

  const result = await translateText({
    supabase,
    text: "Bonjour, est-ce que le sac est toujours disponible ?",
    target: "en",
    source: null,
    userId: "00000000-0000-0000-0000-000000000000",
    surface: "web",
  });
  console.log("résultat traduction :", JSON.stringify(result).slice(0, 500));
}

void main();
