import type { StoredMessage } from "./conversations";
import { HttpError } from "../http";
import { recentConversationMemory } from "./conversationMemory";

const secret =
  /(?:mot de passe|password|passcode|code (?:de |du )?(?:paiement|validation|confirmation|sécurité|connexion)|api[_ -]?key|cl[ée] (?:api|privée)|token|bearer|secret|otp|pin\b|cvv|sk-[\w-]{10,}|eyJ[\w-]+\.[\w.-]+|(?:\d[ -]?){13,19}\b)/i;
export const safeText = (s: string) =>
  secret.test(s) ? "[contenu confidentiel masqué]" : s;
export const simple = (q: string) =>
  /^(bonjour|bonsoir|salut|hello|merci|ok|coucou|hi)[! .?]*$/i.test(q.trim());
// Explicit instructions only. A question or an unrelated request must not mutate memory.
export function memoryCommand(text: string) {
  if (text.includes("?") || safeText(text) !== text) return null;
  const key = (s:string) => s.trim().toLowerCase().replace(/^(?:mon|ma|mes|le|la|les)\s+/u,"").replace(/\s+/g," ");
  const save = /^(?:retiens|mémorise|(?:corrige|mets à jour) (?:le souvenir|ma préférence)\s*:?)(?: que)?\s+([^:=\n]{1,80}?)\s*(?:[:=]|\s+est\b(?: désormais| maintenant)?)\s*(.{1,512})$/iu.exec(text);
  if (save && key(save[1]) && save[2].trim().replace(/\.$/,"")) return {op:"save",slot:key(save[1]),value:save[2].trim().replace(/\.$/,"")};
  const forget = /^oublie\s+(?:le souvenir\s*:\s*)?((?:mon |ma |mes )?[^.!?\n]{1,80})[.!]?$/iu.exec(text);
  if (forget && key(forget[1])) return {op:"forget",slot:key(forget[1])};
  return null;
}
export function expand(q: string) {
  const s = q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const terms =
    s
      .match(/[a-z0-9]{4,}/g)
      ?.filter(
        (x) =>
          ![
            "avec",
            "dans",
            "avais",
            "avait",
            "notre",
            "pour",
            "plus",
            "cela",
            "concernant",
            "cette",
            "discussion",
            "ancienne",
            "hier",
          ].includes(x),
      ) || [];
  for (const group of [
    ["chine", "chinois", "asie", "asiatique"],
    ["colis", "marchandise", "paquet", "expedition"],
    ["livraison", "transport", "livreur"],
    ["tarif", "prix", "cout"],
  ])
    if (group.some((k) => s.includes(k))) terms.push(...group);
  return [...new Set(terms)].slice(-12);
}
export function compress(rows: StoredMessage[], prior = "") {
  const candidates = rows
    .filter(
      (x) =>
        x.role === "user" &&
        !x.payload?.temporary && !x.payload?.memoryControl &&
        !simple(x.content) &&
        x.content.length > 10,
    )
    .map((x) => safeText(x.content).replace(/\s+/g, " ").slice(0, 180));
  const lines = [
    ...new Set([...prior.split("\n"), ...candidates].filter(Boolean).reverse()),
  ];
  return lines
    .sort(
      (a, b) =>
        Number(/préfère|toujours|jamais|important|uniquement|décidé/i.test(b)) -
        Number(/préfère|toujours|jamais|important|uniquement|décidé/i.test(a)),
    )
    .slice(0, 9)
    .reverse()
    .join("\n")
    .slice(-1450);
}
export function contactChoice(
  rows: StoredMessage[],
  q: string,
  action: unknown,
) {
  const last = rows.filter((x) => x.role === "assistant").at(-1);
  const items =
    last?.payload?.kind === "conversations"
      ? recentConversationMemory([last]).items
      : [];
  const pick = action as { kind?: string; id?: string };
  const n =
    /^(?:(?:le|la) )?(premier|première|deuxième|second|troisième|quatrième|cinquième|sixième|[1-6])[.! ]*$/i
      .exec(q.trim())?.[1]
      ?.toLowerCase();
  const pos = n
    ? (
        {
          premier: 1,
          première: 1,
          deuxième: 2,
          second: 2,
          troisième: 3,
          quatrième: 4,
          cinquième: 5,
          sixième: 6,
        } as Record<string, number>
      )[n] || Number(n)
    : 0;
  if (action != null) {
    const item = items.find((x) => x.id === pick.id);
    if (pick.kind !== "contact" || !item)
      throw new HttpError(
        409,
        "Cette sélection a expiré. Actualisez la conversation.",
      );
    return item;
  }
  return items[pos - 1] || null;
}
export const configured = () =>
  Boolean(process.env.IBX_MEMORY_URL && process.env.IBX_MEMORY_KEY);
export const enrolled = (owner: string) =>
  configured() &&
  Boolean(
    owner &&
    owner !== "*" &&
    process.env.IBX_MEMORY_USERS?.split(",").includes(owner),
  );
export async function cloud(owner: string, body: Record<string, unknown>) {
  const url = process.env.IBX_MEMORY_URL || "";
  if (!configured() || !url.startsWith("https://"))
    throw new HttpError(503, "Mémoire distante non configurée.");
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + process.env.IBX_MEMORY_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...body, owner }),
    signal: AbortSignal.timeout(4200),
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok)
    throw new HttpError(503, "Mémoire distante indisponible. Réessayez.");
  return res.json();
}
export type RecallContext = { facts: string; history: string; direct: string | null };

export function personalAnswer(question: string, facts: {slot:string;value:string}[]) {
  const normalize = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
  const match = /^(?:(?:quel|quelle|quels|quelles) (?:est|sont|etait|etaient)|c['’](?:est|etait) quoi|rappelle[- ]moi) (ma|mon|mes) ([\p{L} -]+?)[?.! ]*$/u.exec(normalize(question));
  if (!match) return null;
  const key = (s:string) => normalize(s).replace(/^(?:ma|mon|mes) /,"").replace(/^teinte\b/,"couleur");
  const found = facts.filter(f => key(f.slot) === key(match[2]));
  if (found.length !== 1) return null;
  const raw = found[0].value.trim();
  const value = /^couleur\b/.test(key(found[0].slot)) ? raw.toLocaleLowerCase("fr") : raw;
  if (!/^[\p{L}\p{N} '’.-]{1,80}$/u.test(value) || safeText(value)!==value) return null;
  const subject = found[0].slot.replace(/^(?:ma|mon|mes) /i,"");
  if (!/^[\p{L} -]{1,60}$/u.test(subject)) return null;
  if (!/^(?:couleur|teinte|surnom|prenom|nom|langue|taille|ville|devise|parfum|style|fruit|plat|sport|animal|musique)(?: (?:prefere[e]?|favori(?:te)?|test))?$/.test(normalize(subject))) return null;
  return match[1]==="mes" ? `Vos ${subject} sont ${value}.` : `Votre ${subject} est ${value}.`;
}

export async function recall(
  db: any,
  owner: string,
  thread: string,
  q: string,
) {
  if (simple(q) || safeText(q) !== q) return null;
  const semantic =
    /hier|souvi|mémoire|rappell|discussion|parlait|derni[eè]re|avai[st]|ancien|repren|préf|choisi|retenu|mémoris/i.test(
      q,
    );
  const terms=semantic?expand(q).map(x=>x.slice(0,40)):[]
  const remote=enrolled(owner)?await cloud(owner,{op:"recall",query:terms.join(" "),semanticQuery:q,semantic}).catch(()=>null):null
  const saved:{slot:string;value:string}[]=remote?.facts||[];
  const facts=JSON.stringify(saved.map(({slot,value})=>({slot,value})));
  const direct=personalAnswer(q,saved);
  const notes:string[]=[];
  const matches=(remote?.hits||[]).filter((x:any)=>x.thread!==thread)
  if(!direct&&!matches.length&&terms.length){
    const {data}=await db.from("ibx_ai_messages").select("id,conversation_id,content,created_at,role,payload,tool")
      .eq("user_id",owner).neq("conversation_id",thread).eq("role","user")
      .or(terms.map(t=>"content.ilike.*"+t+"*").join(",")).order("created_at",{ascending:false}).limit(24)
    for(const row of (data||[]).filter((r:any)=>!r.payload?.temporary&&!r.payload?.memoryControl&&r.tool!=="campaigns.prepare").slice(0,4)){
      matches.push({thread:row.conversation_id,stamp:Date.parse(row.created_at),body:safeText(row.content)})
    }
  }
  if (matches.length) {
    const { data } = await db
      .from("ibx_ai_conversations")
      .select("id")
      .eq("user_id", owner)
      .in(
        "id",
        matches.map((x: any) => x.thread),
      );
    for (const h of matches)
      if (data?.some((x: any) => x.id === h.thread))
        notes.push(
          new Date(h.stamp).toISOString().slice(0, 10) +
            " " +
            h.body.slice(0, 450),
        );
  }
  return { facts:saved.length?facts:"",history:notes.join("\n").slice(0, 2600),direct };
}
export function segment(rows: StoredMessage[]) {
  return rows
    .filter(
      (x) =>
        x.createdAt && x.tool !== "campaigns.prepare" && !x.payload?.temporary && !x.payload?.memoryControl,
    )
    .map((x) => ({
      id: x.id,
      stamp: Date.parse(x.createdAt!),
      body: x.role + " · " + safeText(x.content),
    }));
}
