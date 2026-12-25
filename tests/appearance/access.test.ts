import { S3Client } from "@aws-sdk/client-s3";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST, DELETE, GET } from "../../app/api/admin/appearance/route";
import { POST as cart } from "../../app/api/appearance/route";
import {
  GET as affiliate,
  POST as mutate,
} from "../../app/api/affiliation/route";
import { preset } from "../../app/lib/appearance/model";

test("routes isolées avec transport Supabase simulé • habilitation, version, panier, arrêt général", async (t) => {
  const config = {
    CLOUDFLARE_R2_ACCOUNT_ID: "test",
    CLOUDFLARE_R2_BUCKET_NAME: "test-public",
    CLOUDFLARE_R2_ACCESS_KEY_ID: "test",
    CLOUDFLARE_R2_SECRET_ACCESS_KEY: "test",
    CLOUDFLARE_R2_ENDPOINT: "https://r2.invalid",
    CLOUDFLARE_R2_PUBLIC_URL: "https://media.invalid",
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
  const uploads: string[] = [];
  const previousMedia = randomUUID();
  t.mock.method(
    S3Client.prototype,
    "send",
    async (command: { input: Record<string, unknown> }) => {
      const { Key, Bucket, IfNoneMatch, ContentType, Body } = command.input;
      assert.equal(Bucket, "test-public");
      assert.equal(IfNoneMatch, "*");
      assert.equal(ContentType, "image/webp");
      assert.equal(
        Buffer.from(Body as Uint8Array).toString("ascii", 8, 12),
        "WEBP",
      );
      uploads.push(String(Key));
      return {};
    },
  );
  const upload = (type = "image/webp", archive = false) => {
    const form = new FormData();
    form.set("previous", previousMedia);
    form.set("kind", "widget");
    if (archive) form.set("archive", "arbitrary");
    form.set(
      "file",
      new File(
        [new Uint8Array(readFileSync("public/campaigns/tech.webp"))],
        "test.webp",
        { type },
      ),
    );
    return POST(
      new Request("https://example.invalid", {
        method: "POST",
        headers: { authorization: "Bearer isolated" },
        body: form,
      }),
    );
  };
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
      if (u.pathname.endsWith("ibx_assets")) {
        assert.equal(body.previous_id, previousMedia);
        assert.equal(body.actor, actor);
        assert.equal(body.url, "https://media.invalid/" + uploads.at(-1));
        assert.equal(body.object_key, uploads.at(-1));
        return Response.json({ id: randomUUID() });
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
      if (u.pathname.endsWith("ibx_aff_members"))
        return Response.json([{ uid: actor }]);
      if (u.pathname.endsWith("wallet_withdrawals")) {
        assert.equal(level, "admin");
        return Response.json([{ amount: 1200 }]);
      }
      if (/ibx_aff_(rules|metrics)$/.test(u.pathname)) return Response.json({});
      if (/ibx_aff_(audit|results)$/.test(u.pathname)) return Response.json([]);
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
  assert.equal((await upload()).status, 403);
  const dashboard = () =>
    affiliate(
      new Request("https://example.invalid?admin=1", {
        headers: { authorization: "Bearer isolated" },
      }),
    );
  assert.equal((await dashboard()).status, 403);
  level = "operations";
  const restricted = (await (await dashboard()).json()).data;
  assert.equal(restricted.canPay, false);
  assert.equal(restricted.canConfigure, false);
  assert.deepEqual(restricted.withdrawals, []);
  for (const op of ["credit", "rules"])
    assert.equal((await mutate(req({ op, confirm: true }))).status, 403);
  level = "admin";
  assert.equal((await upload("image/jpeg")).status, 400);
  assert.equal((await upload("image/webp", true)).status, 400);
  assert.equal(uploads.length, 0);
  for (let i = 0; i < 2; i++) assert.equal((await upload()).status, 200);
  assert.equal(new Set(uploads).size, 2);
  assert.equal(
    (await (await dashboard()).json()).data.withdrawals[0].amount,
    1200,
  );
  assert.equal((await mutate(req({ op: "credit" }))).status, 400);
  const campaign = {
    ...preset("popup"),
    enabled: true,
    published: true,
    ends: "2099-01-01T00:00:00.000Z",
  };
  assert.equal((await POST(req({ campaign }))).status, 400);
  assert.equal((await POST(req({ pauseAll: "popup" }))).status, 400);
  assert.equal((await DELETE(req({}))).status, 400);
  const result = await POST(req({ campaign, confirm: true }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.revision, 1);
  assert.equal(row.actor, actor);
  assert.equal(
    (await POST(req({ campaign, id, revision: 0, confirm: true }))).status,
    409,
  );
  const line = { id: product, price: 200, original: 400, quantity: 2 };
  const add = () => cart(req({ id, revision: 1, lines: [line] }));
  assert.equal((await add()).status, 200);
  price = 210;
  assert.equal((await add()).status, 409);
  assert.equal(
    (await POST(req({ pauseAll: "popup", confirm: true }))).status,
    200,
  );
  assert.equal(row.enabled, false);
  assert.equal((await add()).status, 409);
});
