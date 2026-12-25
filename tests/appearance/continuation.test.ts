import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { quote, type AffiliateRules } from "../../app/lib/affiliate";
import {
  prepareAction,
  rejectAction,
  approveAndExecute,
} from "../../app/lib/ibx-ai/actions/actionsService";
import { campaignsTool } from "../../app/lib/ibx-ai/tools/campaigns";
import {
  decodeProposal,
  draftTool,
} from "../../app/lib/ibx-ai/tools/campaignApproval";
import { preset } from "../../app/lib/appearance/model";
import { pack } from "../../app/lib/appearance/validation";
import {
  defaults,
  layer,
  logoSvg,
  officialLogo,
  mediaIds,
  sceneLogo,
} from "../../app/lib/appearance/score";
import { scoreError } from "../../app/lib/appearance/checks";
import { archived, readArchive } from "../../app/lib/appearance/archive";
test("Archive limitée à 49 références, refus des chemins libres", async () => {
  assert.equal(archived.length, 49);
  assert.equal(new Set(archived.map((x) => x.id)).size, 49);
  await assert.rejects(readArchive("../private"), /inconnue/);
});
test("Affiliation · plafond, exclusion, rupture, autres taux et auto-affiliation", () => {
  const p = {
    name: "Essai",
    id: randomUUID(),
    price: 20000,
    public_stock: 2,
    seller_id: randomUUID(),
    category: "Audio",
    image: "",
  };
  const r = {
    enabled: true,
    rate_cap: 10,
    share: 50,
    ceiling: 0,
    products: [],
    excluded: [],
    categories: [],
    starts: null,
    ends: null,
  } as unknown as AffiliateRules;
  for (const [n, expected] of [
    [0, 0],
    [6, 600],
    [10, 1000],
    [15, 1000],
  ])
    assert.equal(quote(r, p, n).potential, expected);
  assert.equal(quote({ ...r, ceiling: 450 }, p, 10).potential, 450);
  for (const change of [
    { enabled: false },
    { products: [randomUUID()] },
    { excluded: [p.id] },
    { categories: ["Autres"] },
    { ends: "2020-10-10" },
  ])
    assert.equal(quote({ ...r, ...change }, p, 10).eligible, false);
  assert.equal(quote(r, p, 10, true).eligible, false);
  assert.equal(quote(r, { ...p, public_stock: 0 }, 10).eligible, false);
});
test("Logo image, dégradé, durée et garde-fous des calques", () => {
  const s = defaults(preset("popup"));
  const mark = layer("logo", "logo", {
    logo: { ...officialLogo.logo, mode: "text", gradient: true },
    style: { edge: 2, depth: 4, italic: true },
    start: 20,
    end: 60,
  });
  s.layers = [mark];
  assert.equal(sceneLogo(s, s.scenes[0], 10), undefined);
  assert.equal(sceneLogo(s, s.scenes[0], 35), mark);
  assert.equal(sceneLogo(s, s.scenes[0], 60), undefined);
  assert.match(logoSvg(mark), /linearGradient/);
  assert.match(logoSvg(mark), /stroke-width="2"/);
  mark.logo!.mode = "image";
  mark.src = randomUUID();
  assert.deepEqual(mediaIds(s), [mark.src]);
  assert.equal(scoreError(s), "");
  mark.logo!.alpha = 110;
  assert.ok(scoreError(s));
});
test("IBX AI · mémoire bornée, copie, confirmation unique, refus et révocation", async () => {
  let role = "owner",
    campaigns = 0;
  const uid = randomUUID(),
    old = {
      ...preset("launch"),
      title: "Noël 2026",
      published: true,
      enabled: true,
    };
  const existing = { id: randomUUID(), revision: 5, ...pack(old, uid) };
  const actions = new Map<string, any>();
  const db = createClient("https://example.invalid", "mock", {
    global: {
      fetch: async (url, init) => {
        const u = new URL(String(url)),
          table = u.pathname.split("/").pop(),
          body = init?.body ? JSON.parse(String(init.body)) : null;
        if (table === "admins")
          return Response.json({ level: role, permissions: [] });
        if (table === "ibx_campaign_preferences") {
          assert.equal(u.searchParams.get("actor"), "eq." + uid);
          assert.equal(u.searchParams.get("limit"), "12");
          return Response.json([
            {
              campaign_id: existing.id,
              title: old.title,
              kind: "launch",
              template: "tech",
              finish: "chrome",
            },
          ]);
        }
        if (table === "ibx_campaigns") {
          if (!body) return Response.json([existing]);
          assert.equal(body.actor, uid);
          assert.equal(body.published, false);
          assert.equal(body.enabled, false);
          assert.equal(body.id, undefined);
          campaigns++;
          return Response.json({ id: randomUUID(), revision: 1 });
        }
        if (table === "ibx_ai_action_events") return Response.json([]);
        if (table === "ibx_ai_actions") {
          if (init?.method === "POST") {
            const row = { id: randomUUID(), ...body };
            actions.set(row.id, row);
            return Response.json(row);
          }
          assert.equal(
            u.searchParams.get("user_id") === "eq." + uid ||
              init?.method === "PATCH",
            true,
          );
          const row = actions.get(u.searchParams.get("id")!.slice(3));
          if (body) Object.assign(row, body);
          return Response.json(row);
        }
        throw Error(String(table));
      },
    },
  });
  const ctx = {
    supabase: db,
    userId: uid,
    sellerId: randomUUID(),
    canManageCampaigns: true,
    access: { hasAccess: true },
    permissions: { assistantEnabled: true, grants: { search_products: true } },
  } as any;
  const call = (d: unknown) =>
    prepareAction(ctx, {
      tool: draftTool,
      conversationId: null,
      targetType: "campaign",
      targetId: null,
      payload: { draft: JSON.stringify(d) },
      summary: "Test",
      creditEstimate: 0,
    });
  assert.throws(() => decodeProposal({ draft: JSON.stringify(old) }));
  const history = await campaignsTool.run(ctx, { memory: true });
  assert.match(history.text, /Noël/);
  const result = await campaignsTool.run(ctx, {
    existing: "Noël",
    title: "Nouvel An",
  });
  const [draft] = result.payload!.campaignProposals as any[];
  assert.equal(draft.title, "Nouvel An");
  assert.equal(draft.enabled, false);
  assert.equal(draft.id, undefined);
  assert.equal(old.title, "Noël 2026");
  assert.equal(campaigns, 0);
  const a = await call(draft);
  await rejectAction(ctx, a.id, null);
  await assert.rejects(approveAndExecute(ctx, a.id, a.payloadHash));
  assert.equal(campaigns, 0);
  const b = await call(draft);
  await assert.rejects(approveAndExecute(ctx, b.id, "incorrect"));
  role = "support";
  await assert.rejects(approveAndExecute(ctx, b.id, b.payloadHash), /Droits/);
  await assert.rejects(campaignsTool.run(ctx, { memory: true }));
  role = "admin";
  await approveAndExecute(ctx, b.id, b.payloadHash);
  await assert.rejects(approveAndExecute(ctx, b.id, b.payloadHash));
  assert.equal(campaigns, 1);
});
