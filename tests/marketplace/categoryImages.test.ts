import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { loadCategoryTree } from "../../app/lib/marketplace/categoryTreeDb.js";
import {
  imageFolder,
  optimizeIcon,
  attachIcon,
} from "../../app/lib/marketplace/categoryStorage";

test("Dossiers limités au catalogue public", () => {
  assert.equal(imageFolder("phones"), "categories/phones/cover/");
  assert.equal(
    imageFolder("phones", "phones-cables"),
    "categories/phones/phones-cables/",
  );
  for (const key of ["", "../private", "a/b", "a?b"])
    assert.throws(() => imageFolder(key));
});
test("WebP au bon format sans déformation", async () => {
  const source = await sharp({
    create: { width: 300, height: 150, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const optimized = await optimizeIcon(source);
  const meta = await sharp(optimized).metadata();
  assert.deepEqual(
    [meta.format, meta.width, meta.height, meta.hasAlpha],
    ["webp", 256, 256, true],
  );
  const alpha = await sharp(optimized).extractChannel("alpha").raw().toBuffer();
  assert.equal(alpha.filter((x) => x > 127).length, 256 * 128);
  assert.deepEqual(await optimizeIcon(optimized), optimized);
  await assert.rejects(optimizeIcon(Buffer.from("pas une image")));
});
test("Ne pas réactiver les lignes désactivées et conserver le dernier catalogue hors ligne", async () => {
  const db = {
    from: (t: string) => ({
      select: () => ({
        order: async () => ({
          data:
            t === "categories"
              ? [{ id: "p", name: "P" }]
              : [{ id: "s", category_id: "p", name: "S", is_active: false }],
        }),
      }),
    }),
  };
  const tree = await loadCategoryTree(db);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].image, null);
  assert.deepEqual(tree[0].subcategories, []);
  assert.equal(await loadCategoryTree(null, tree), tree);
});
test("Remplacement, restauration et protection des modifications concurrentes", async () => {
  let image: string | null = null;
  const db = {
    from: () => ({
      update: ({ image_url }: { image_url: string }) => {
        let match = true;
        const builder = {
          eq: (key: string, value: string | null) => {
            if (key === "image_url") match = image === value;
            return builder;
          },
          is: (key: string, value: null) => builder.eq(key, value),
          select: () => {
            if (match) image = image_url;
            return { data: match ? [{}] : [] };
          },
        };
        return builder;
      },
    }),
  };
  const change = (previous: string | null, url: string) =>
    attachIcon(db as never, "categories", "phones", previous, url);
  assert.equal(await change(null, "generated"), true);
  assert.equal(await change("generated", "manual"), true);
  assert.equal(await change(null, "automatic"), false);
  assert.equal(await change("generated", "stale"), false);
  assert.equal(image, "manual");
  assert.equal(await change("manual", "generated"), true);
  assert.equal(image, "generated");
});
