// In-memory API integration. Provider, Supabase and credit ledger are test doubles.
import { build } from "esbuild";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("dist", { recursive: true });
await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      'export {POST} from "./app/api/ibx-ai/chat/route";export {approveAndExecute} from "./app/lib/ibx-ai/actions/actionsService"',
  },
  platform: "node",
  packages: "external",
  bundle: true,
  outfile: "dist/agent-test.cjs",
  plugins: [
    {
      name: "isolated",
      setup(b) {
        const mocks = {
          session: "export const loadIbxAiSession=async()=>({...global.ctx})",
          flags: "export function assertIbxAiEnabled(){}",
          settings: "export async function assertIbxAiOperational(){}",
          notify: "export async function notifyIbxAi(){}",
          routing:
            "export const callText=async()=>({ok:true,text:JSON.stringify(global.decision)}),callVision=()=>{},textStreamingConfigured=()=>false",
          creditsService:
            "export const isMissingTable=()=>false,bumpDailyUsage=async()=>{},reserveCredits=async()=>{},releaseCredits=async()=>{},commitCredits=async(_,b)=>{global.spent+=b.credits}",
        };
        b.onResolve(
          {
            filter: /\/(creditsService|flags|routing|settings|session|notify)$/,
          },
          (a) => {
            if (
              a.importer.replaceAll("\\", "/").includes("ibx-ai/") &&
              (a.path.includes("ibx-ai/") ||
                a.path.startsWith("./routing") ||
                a.path.includes("creditsService"))
            )
              return { path: a.path.split("/").at(-1), namespace: "mock" };
          },
        );
        b.onLoad({ filter: /.*/, namespace: "mock" }, (a) => ({
          contents: mocks[a.path],
        }));
      },
    },
  ],
});
const { POST, approveAndExecute } = await import("../dist/agent-test.cjs");
const id = () => crypto.randomUUID(),
  owner = id(),
  thread = id(),
  seller = id(),
  target = id();
const records = {
  ibx_ai_messages: [],
  ibx_ai_actions: [],
  ibx_ai_action_events: [],
  ibx_ai_conversations: [{ id: thread, user_id: owner }],
  ibx_ai_preferences: [],
  profiles: [],
  messages: [],
  conversations: [
    { id: id(), seller_id: seller, status: "open" },
    { id: target, seller_id: seller, status: "open" },
    { id: id(), seller_id: id(), status: "open" },
  ],
};
const seen = new Set();
const db = {
  rpc: async (name, { p_key }) => {
    assert.equal(name, "consume_rate_limit");
    const ok = !seen.has(p_key) || p_key.startsWith("ibx-controls");
    seen.add(p_key);
    return { data: ok };
  },
  from(table) {
    const rows = records[table];
    assert(rows, table);
    let predicates = [],
      patch,
      insert,
      single = false,
      rev = false;
    return {
      select() {
        return this;
      },
      eq(k, v) {
        predicates.push((x) => x[k] === v);
        return this;
      },
      neq(k, v) {
        predicates.push((x) => x[k] !== v);
        return this;
      },
      in(k, v) {
        predicates.push((x) => v.includes(x[k]));
        return this;
      },
      gte() {
        return this;
      },
      order(k) {
        rev ||= k === "created_at";
        return this;
      },
      limit() {
        return this;
      },
      range() {
        return this;
      },
      update(v) {
        patch = v;
        return this;
      },
      insert(v) {
        insert = v;
        return this;
      },
      maybeSingle() {
        single = true;
        return this;
      },
      then(cb) {
        let data = rows.filter((x) => predicates.every((f) => f(x)));
        if (rev) data.reverse();
        if (patch) data.forEach((x) => Object.assign(x, patch));
        if (insert) {
          const x = {
            id: id(),
            created_at: new Date().toISOString(),
            ...insert,
          };
          rows.push(x);
          data = [x];
        }
        return cb({
          data: structuredClone(single ? data[0] || null : data),
          error: null,
        });
      },
    };
  },
};
global.spent = 0;
global.ctx = {
  userId: owner,
  role: "seller",
  sellerId: seller,
  supabase: db,
  access: { hasAccess: true },
  permissions: {
    assistantEnabled: true,
    grants: {
      read_conversations: true,
      draft_message: true,
      send_message: true,
    },
  },
  planOrder: new Map(),
  pricing: new Map(
    ["answer", "chat.context", "chat.send", "chat.draftReply"].map((name) => [
      name,
      { name, isEnabled: true, credits: 1 },
    ]),
  ),
};
async function send(message, extra = {}) {
  const r = await POST(
    new Request("https://local.test/api/ibx-ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: thread,
        message,
        requestKey: id(),
        ...extra,
      }),
    }),
  );
  if (r.status !== 200) return { status: r.status };
  return (await r.text())
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x))
    .at(-1);
}
global.decision = { tool: "chat.context", args: {} };
const start = await send("Affiche mes conversations");
assert.equal(start.payload?.items?.length, 2, JSON.stringify(start));
const first = global.spent;
assert.equal(
  (
    await send("Test", {
      selection: { kind: "contact", id: records.conversations[2].id },
    })
  ).status,
  409,
);
const choice = await send("Écrire", {
  selection: { kind: "contact", id: target },
});
assert.equal(choice.payload.conversationId, target);
assert.equal(global.spent, first);
global.ctx = { ...global.ctx };
global.decision = {
  tool: "chat.draftReply",
  args: { conversation_id: id(), body: "Bonjour, à demain." },
};
const requestKey = id();
const draft = await send("Bonjour, à demain.", { requestKey });
assert.equal(draft.action?.targetId, target, JSON.stringify(draft));
assert.equal(records.messages.length, 0);
const cost = global.spent;
assert.equal((await send("Bonjour, à demain.", { requestKey })).status, 409);
assert.equal(global.spent, cost);
const approve = (edit) =>
  approveAndExecute(
    global.ctx,
    draft.action.id,
    draft.action.payloadHash,
    [],
    edit,
  );
await assert.rejects(approve({ body: "MESSAGE", conversationId: id() }));
global.ctx.permissions.grants.send_message = false;
await assert.rejects(approve({ body: "MESSAGE" }));
global.ctx.permissions.grants.send_message = true;
const result = await Promise.allSettled([
  approve({ body: "Message corrigé" }),
  approve({ body: "Message corrigé" }),
]);
assert.equal(
  result.filter((x) => x.status === "fulfilled").length,
  1,
  String(result[0].reason),
);
assert.equal(records.messages.length, 1);
assert.equal(records.messages[0].conversation_id, target);
assert.equal(records.messages[0].body, "Message corrigé");
assert.equal(global.spent, cost + 1);
console.log(
  "OK mocked seller chat API, selection, new session, draft, revoked permissions, edit, replay, double confirmation and credits",
);
