import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveProductBadges,
  type BadgeSetting,
} from "../../app/lib/badges/resolve";
import { BADGE_PRESETS } from "../../app/lib/badges/catalog";
import {
  benefits,
  commercialCard,
  badgeKinds,
} from "../../app/lib/products/commercialCard";
import { campaigns, filterCampaign } from "../../app/lib/products/campaigns";
const item = {
  id: "p",
  name: "test",
  price: 90,
  stock: 4,
  freeShipping: true,
  image: "product.webp",
  sold: 3,
  category: "Phones",
  rating: 4,
  reviewCount: 2,
};
const end = Date.now() + 600000;
const setting = (presetId: string, enabled: boolean): BadgeSetting => ({
  presetId,
  enabled,
  scope: "all",
  productId: null,
  customText: "Offre du jour",
  animation: "pulse",
  emoji: null,
});
for (const preset of BADGE_PRESETS)
  test("Activation et retrait " + preset.id, () => {
    const get = (enabled: boolean) => {
      const badges = resolveProductBadges({
        product: item,
        promo: { discount: 10, endDate: new Date(end).toISOString() },
        settings: BADGE_PRESETS.map((p) =>
          setting(p.id, p.id === preset.id && enabled),
        ),
      });
      return benefits(
        { ...item, badges, flashDiscount: 10, flashEnd: end },
        "fr",
      );
    };
    assert.ok(badgeKinds[preset.id]);
    assert.equal(get(false).length, 0);
    const shown = get(true);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].text, "Offre du jour");
    assert.equal(shown[0].animation, "pulse");
  });
test("Priorité du ciblage et portée de la désactivation", () => {
  const settings: BadgeSetting[] = [
    setting("local_product", true),
    { ...setting("local_product", false), scope: "product", productId: "p" },
  ];
  const has = (id: string) =>
    resolveProductBadges({ product: { ...item, id }, settings }).some(
      (b) => b.presetId === "local_product",
    );
  assert.equal(has("p"), false);
  assert.equal(has("q"), true);
});
test("Aucune promesse sans donnée éligible", () => {
  assert.deepEqual(
    benefits(
      {
        ...item,
        freeShipping: false,
        badges: [
          { presetId: "free_delivery", text: "gratuit" },
          { presetId: "flash_sale", text: "flash" },
        ],
        flashDiscount: 10,
        flashEnd: 1,
      },
      "fr",
    ),
    [],
  );
  assert.equal(commercialCard(item).kind, null);
  assert.equal(
    commercialCard({ ...item, isSponsored: true, sponsoredUntil: "2020-01-01" })
      .sponsored,
    false,
  );
  assert.equal(commercialCard({ ...item, originalPrice: 100 }).kind, "promo");
});
test("Campagnes, ciblage, tri, filtres, rupture et période", () => {
  const items = [
    item,
    { ...item, id: "b", price: 20, category: "Home", sold: 5 },
    { ...item, id: "c", stock: 0 },
    { ...item, id: "d", isDemo: true },
  ];
  const config = { id: "test", title: "test", kind: "best" };
  const results = campaigns(items, [config])[0].products;
  assert.deepEqual(
    results.map((p) => [p.id, "rank" in p ? p.rank : undefined]),
    [
      ["b", 1],
      ["p", 2],
    ],
  );
  assert.equal(filterCampaign(results, "Phones", "price")[0].id, "p");
  assert.equal(filterCampaign(results, "", "price")[0].id, "b");
  assert.equal(
    campaigns(items, [{ ...config, manual: true, productIds: ["p"] }])[0]
      .products.length,
    1,
  );
  for (const change of [
    { enabled: false },
    { ends: "2020-01-01" },
    { starts: "2099-01-01" },
    { kind: "exclusive" },
    { kind: "flash" },
    { kind: "shock" },
  ])
    assert.equal(campaigns(items, [{ ...config, ...change }]).length, 0);
});
