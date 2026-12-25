import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import {
  templates,
  preset,
  totals,
  remaining,
  positions,
  live,
  type Kind,
} from "../../app/lib/appearance/model";
import {
  parse,
  pack,
  unpack,
  verifyLines,
} from "../../app/lib/appearance/validation";
import { lettering } from "../../app/lib/appearance/art";
import { compress } from "../../app/lib/appearance/media";
import { GET, POST, DELETE } from "../../app/api/admin/appearance/route";
import {
  GET as publicFeed,
  POST as validate,
} from "../../app/api/appearance/route";
import { createClient } from "@supabase/supabase-js";
import { feed, selectOffers } from "../../app/lib/appearance/service";

const id = randomUUID(),
  actor = randomUUID();
for (const kind of Object.keys(templates) as Kind[]) {
  for (const name of Object.keys(templates[kind]))
    test(kind + " / " + name, async () => {
      const d = preset(kind, name);
      assert.deepEqual(parse(d), d);
      assert.deepEqual(unpack({ ...pack(d, actor), id, revision: 1 }), {
        ...d,
        id,
        revision: 1,
      });
      assert.match(lettering(d).xml, /linearGradient/);
      if (kind === "launch") {
        const m = await sharp(
          "docs/campaigns/posters/" + name + ".webp",
        ).metadata();
        assert.deepEqual([m.width, m.height], [1080, 2400]);
        assert.ok(
          readFileSync("public/campaigns/" + name + ".webp").length < 300000,
        );
      }
    });
}
test("contrat et plages de diffusion", () => {
  assert.deepEqual(
    Object.values(templates).map((g) => Object.keys(g).length),
    [10, 10, 5, 5],
  );
  const d = preset("popup");
  for (const invalid of [
    { title: "" },
    { duration: 0 },
    { speed: 4 },
    { color: "url(" },
    { starts: "2026-02-31T00:00:00.000Z" },
    { image: "https://cdn" },
    { min: 20, max: 5 },
    { ids: ["1"] },
    { enabled: true },
    { published: true },
    { pages: ["live"] },
    { mode: "manual" },
    { template: "constructor" },
    { destination: "javascript:alert(1)" },
    { finish: "<svg>" },
    { limit: 40 },
    { frequency: -1 },
  ]) {
    assert.throws(() => parse({ ...d, ...invalid }), JSON.stringify(invalid));
  }
  assert.doesNotMatch(lettering({ ...d, title: "<script>&" }).xml, /<script>/i);
  const interval = {
    starts: new Date(100).toISOString(),
    ends: new Date(200).toISOString(),
  };
  assert.deepEqual(
    [99, 100, 199, 200].map((t) => live(interval, t)),
    [false, true, true, false],
  );
  assert.equal(remaining(new Date(3601000).toISOString(), 0), "01:00:01");
  assert.equal(remaining(interval.ends, 201), "00:00:00");
  assert.equal(positions("widget", ["home"]).length, 8);
  assert.throws(() =>
    parse({ ...preset("widget"), pages: ["search"], slot: "middle" }),
  );
});
test("fréquence du pop-up : nouveaux réglages et conservation des campagnes existantes", () => {
  const fresh=preset("popup");
  assert.equal(fresh.maxViews,0);
  assert.equal(fresh.frequency,0);
  const {maxViews:_,...legacy}={...fresh,frequency:24};
  const old=unpack({...pack(legacy,actor),id,revision:3});
  assert.equal(old.maxViews,undefined);
  assert.equal(old.frequency,24);
  assert.deepEqual(parse({...fresh,maxViews:3}),{...fresh,maxViews:3});
  for(const maxViews of [-1,1.5,1001,"3",null]){
    assert.throws(()=>parse({...fresh,maxViews}));
  }
  assert.throws(()=>parse({...fresh,frequency:24,maxViews:3}));
  assert.throws(()=>parse({...preset("launch"),maxViews:3}));
});
const p = {
  id,
  name: "A",
  original: 100,
  price: 50,
  image: "https://example.invalid/a",
  choice: false,
  expires: null,
  stock: 2,
};
test("économie pondérée et validation sans remise implicite", () => {
  assert.deepEqual(totals([p, { ...p, original: 900, price: 810 }]), {
    price: 860,
    original: 1000,
    saved: 140,
    percent: 14,
  });
  assert.equal(totals([]).percent, 0);
  const line = { id, quantity: 2, price: 50, original: 100 };
  assert.equal(verifyLines([line], [p])[0].price, 50);
  for (const lines of [
    [],
    [line, line],
    [{ ...line, price: 1 }],
    [{ ...line, original: 500 }],
    [{ ...line, quantity: 3 }],
    [{ ...line, quantity: 0 }],
    [{ ...line, quantity: 1.5 }],
    [{ ...line, id: actor }],
  ])
    assert.throws(() => verifyLines(lines, [p]));
  assert.throws(() => verifyLines([line], [{ ...p, expires: 1 }]));
  assert.throws(() => verifyLines([line], [{ ...p, choice: true }]));
});
test("pop-up : plafond 24 articles, contrôle strict du panier et anciennes limites conservées", ()=>{
  const fresh=preset("popup");
  assert.equal(fresh.limit,12);
  assert.equal(parse({...fresh,limit:24}).limit,24);
  assert.equal(parse({...fresh,limit:6}).limit,6);
  assert.throws(()=>parse({...fresh,limit:25}));
  assert.throws(()=>parse({...preset("widget"),limit:24}));
  const offers=Array.from({length:24},()=>({...p,id:randomUUID()}));
  const lines=offers.map(x=>({id:x.id,quantity:1,price:x.price,original:x.original}));
  assert.equal(verifyLines(lines,offers,"popup").length,24);
  assert.throws(()=>verifyLines(lines,offers,"widget"));
  assert.throws(()=>verifyLines([...lines,{...lines[0],id:randomUUID()}],offers,"popup"));
  assert.throws(()=>verifyLines(lines.map((x,i)=>i?x:{...x,price:1}),offers,"popup"));
  assert.throws(()=>verifyLines(lines.map((x,i)=>i?x:{...x,quantity:1000}),offers,"popup"));
  assert.throws(()=>verifyLines(lines,offers.map((x,i)=>i?x:{...x,choice:true}),"popup"));
});
test("médias raster et SVG sans contenu actif", async () => {
  for (const type of ["png", "webp", "jpeg"] as const) {
    const bytes = await sharp({
      create: { width: 2000, height: 100, channels: 4, background: "#ff6800" },
    })
      .toFormat(type)
      .toBuffer();
    const r = await compress(
      new File([new Uint8Array(bytes)], "a." + type, { type: "image/" + type }),
    );
    assert.equal(r.width, 1600);
    assert.equal((await sharp(r.data).metadata()).format, "webp");
  }
  const svg = (body: string) =>
    new File(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80">' +
          body +
          "</svg>",
      ],
      "a.svg",
      { type: "image/svg+xml" },
    );
  assert.equal(
    (await compress(svg('<rect width="90" height="80"/>'))).height,
    80,
  );
  for (const payload of [
    "<script/>",
    "<image href='x'/>",
    "<rect onload='alert(1)'/>",
    "<style/>",
    "<!DOCTYPE svg>",
  ])
    await assert.rejects(compress(svg(payload)));
  await assert.rejects(
    compress(new File(["bad"], "a.png", { type: "image/png" })),
  );
  await assert.rejects(
    compress(
      new File([new Uint8Array(4000001)], "a.jpg", { type: "image/jpeg" }),
    ),
  );
});
test("aucune entrée admin sans authentification", async () => {
  for (const fn of [GET, POST, DELETE])
    assert.equal(
      (await fn(new Request("https://example.invalid"))).status,
      401,
    );
  assert.equal(
    (await publicFeed(new Request("https://example.invalid?page=live"))).status,
    400,
  );
  assert.equal(
    (
      await validate(
        new Request("https://example.invalid?page=home", {
          method: "POST",
          body: "{}",
        }),
      )
    ).status,
    400,
  );
});
test("requêtes PostgREST filtrées, priorité et projection publique", async () => {
  const urls: URL[] = [];
  const rows = ["search", "search", "middle", "promo"].map((slot, i) => ({
    ...pack(
      {
        ...preset("widget"),
        slot,
        priority: 10 - i,
        published: true,
        enabled: true,
        ends: "2099-01-01T00:00:00.000Z",
        sellers: [actor],
      },
      actor,
    ),
    id: randomUUID(),
    revision: 1,
  }));
  const db = createClient("https://example.invalid", "unit-test", {
    global: {
      fetch: async (input) => {
        const u = new URL(String(input));
        urls.push(u);
        return Response.json(
          u.pathname.endsWith("ibx_campaigns")
            ? rows
            : [{ ...p, public_stock: 2 }],
        );
      },
    },
  });
  const list = await feed(db, "home", false);
  assert.deepEqual(
    list.map((c) => c?.slot),
    ["search", "middle"],
  );
  for (const key of ["actor", "sellers", "enabled", "published", "discount"])
    assert.ok(!(key in list[0]!));
  assert.equal(urls[0].searchParams.get("enabled"), "eq.true");
  assert.equal(urls[0].searchParams.get("published"), "eq.true");
  assert.equal(urls[0].searchParams.getAll("or").length, 2);
  assert.equal(urls[0].searchParams.get("pages"), "cs.{home}");
  for (const mode of [
    "flash",
    "ending",
    "manual",
    "popular",
    "new",
    "cheap",
    "stock",
    "discount",
    "promo",
  ] as const) {
    await selectOffers(db, {
      ...preset("popup"),
      mode,
      ids: [id],
      sellers: [actor],
      min: 5,
      max: 80,
      stock: 2,
      discount: 10,
      category: "Tech",
    });
    const q = urls.at(-1)!.searchParams;
    assert.equal(q.get("category"), "eq.Tech");
    assert.deepEqual(q.getAll("price"), ["gte.5", "lte.80"]);
    assert.equal(q.get("public_stock"), "gte.2");
    if (mode === "manual") assert.equal(q.get("id"), "in.(" + id + ")");
    if (mode === "flash" || mode === "ending")
      assert.match(q.get("deadline")!, /^gt\./);
  }
});
