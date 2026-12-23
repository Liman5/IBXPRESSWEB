import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST, DELETE, GET } from "../../app/api/admin/appearance/route";
import { POST as cart } from "../../app/api/appearance/route";
import { preset } from "../../app/lib/appearance/model";

test("routes isolées avec transport Supabase simulé • habilitation, version, panier, arrêt général", async (t) => {
  const config = {
    NEXT_PUBLIC_SUPABASE_URL: "https://db.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "isolated",
    SUPABASE_SERVICE_ROLE_KEY: "isolated",
  };
  const previous = Object.keys(config).map((k) => [k, process.env[k]] as const);
  Object.assign(process.env, config);
  t.after(() => {
    for (const [k, v] of previous)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  });
  const actor = randomUUID(),
    product = randomUUID(),
    id = randomUUID();
  let level = "support",
    revision = 0,
    price = 200;
  let row: Record<string, unknown> = {};
  t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, init: RequestInit) => {
      const u = new URL(String(url));
      assert.equal(u.hostname, "db.invalid");
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (u.pathname === "/auth/v1/user") return Response.json({ id: actor });
      if (u.pathname.endsWith("admins")) {
        assert.equal(u.searchParams.get("is_active"), "eq.true");
        return Response.json([{ level, permissions: [] }]);
      }
      if (u.pathname.endsWith("ibx_campaigns")) {
        if (init.method === "POST" || init.method === "PATCH") {
          if (
            init.method === "PATCH" &&
            u.searchParams.has("revision") &&
            u.searchParams.get("revision") !== "eq." + revision
          )
            return Response.json([]);
          row = { ...row, ...body, id, revision: ++revision };
          if (init.method === "PATCH" && !u.searchParams.has("revision")) {
            assert.equal(u.searchParams.get("kind"), "eq.popup");
            assert.equal(u.searchParams.get("enabled"), "eq.true");
            return Response.json([{ id, revision }]);
          }
          return Response.json(row);
        }
        if (u.searchParams.has("enabled") && !row.enabled)
          return Response.json([]);
        return Response.json([row]);
      }
      if (u.pathname.endsWith("ibx_offers"))
        return Response.json([
          {
            id: product,
            name: "Test",
            original: 400,
            price,
            public_stock: 2,
            choice: false,
            image: "https://example.invalid/photo.webp",
          },
        ]);
      throw Error("Route non prévue");
    },
  );
  const req = (data: unknown) =>
    new Request("https://example.invalid?page=home", {
      method: "POST",
      headers: { authorization: "Bearer isolated" },
      body: JSON.stringify(data),
    });
  for (const route of [GET, POST, DELETE])
    assert.equal((await route(req({}))).status, 403);
  level = "admin";
  const campaign = {
    ...preset("popup"),
    enabled: true,
    published: true,
    ends: "2099-01-01T00:00:00.000Z",
  };
  const result = await POST(req({ campaign }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.revision, 1);
  assert.equal(row.actor, actor);
  assert.equal((await POST(req({ campaign, id, revision: 0 }))).status, 409);
  const line = { id: product, price: 200, original: 400, quantity: 2 };
  const add = () => cart(req({ id, revision: 1, lines: [line] }));
  assert.equal((await add()).status, 200);
  price = 210;
  assert.equal((await add()).status, 409);
  assert.equal((await POST(req({ pauseAll: "popup" }))).status, 200);
  assert.equal(row.enabled, false);
  assert.equal((await add()).status, 409);
});
