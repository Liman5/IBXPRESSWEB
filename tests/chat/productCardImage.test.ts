import assert from "node:assert/strict";
import { test } from "node:test";
import { postProductCard } from "../../app/lib/chat/service";
import type { ServiceClient } from "../../app/lib/delivery/missionService";

const images = Array.from({ length: 4 }, (_, index) => "https://r2.example.test/catalogue/" + index + ".jpg");
const product = { id: "product", name: "Téléphone", price: 12000, currency: "XOF", images };
const input = { productId: product.id, buyerId: "buyer", conversationId: "conversation" };

function database(lastCard: Record<string, unknown> | null = null) {
  const inserted: Record<string, unknown>[] = [];
  const supabase = {
    from(table: string) {
      const query = {
        select: () => query, eq: () => query, not: () => query, order: () => query, limit: () => query,
        async maybeSingle() { return { data: table === "products" ? product : lastCard }; },
        then(resolve: (value: unknown) => void) { resolve({ data: [], error: null }); },
        async insert(row: Record<string, unknown>) { inserted.push(row); return { error: null }; },
      };
      return query;
    },
  } as unknown as ServiceClient;
  return { supabase, inserted };
}

test("une autre image du même produit crée la carte de l’image effectivement choisie", async () => {
  const { supabase, inserted } = database({ product_id: product.id, product_variant_id: null, selected_image: images[0] });
  assert.equal(await postProductCard(supabase, { ...input, selectedImage: images[2] }), true);
  assert.equal(inserted[0]?.selected_image, images[2]);
});

test("une URL étrangère ne remplace pas l’image catalogue et une carte identique reste dédupliquée", async () => {
  const { supabase, inserted } = database();
  assert.equal(await postProductCard(supabase, { ...input, selectedImage: "https://external.example.test/fake.jpg" }), true);
  assert.equal(inserted[0]?.selected_image, images[0]);
  const duplicate = database({ product_id: product.id, product_variant_id: null, selected_image: images[3] });
  assert.equal(await postProductCard(duplicate.supabase, { ...input, selectedImage: images[3] }), false);
  assert.equal(duplicate.inserted.length, 0);
});
