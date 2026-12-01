/**
 * IBX AI – autorisations accordées par l'utilisateur.
 *
 * Ces tests verrouillent la règle la plus sensible du produit : une permission
 * d'ÉCRITURE n'est jamais accordée par défaut, et un refus doit expliquer à
 * l'utilisateur QUOI activer et OÙ. Aucun accès base n'est nécessaire.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_CAPABILITIES,
  IBX_AI_CAPABILITIES,
  capabilityLabel,
  groupsForRole,
  normalizeCapabilities,
  type IbxAiCapability,
} from "../../app/lib/ibx-ai/permissions/catalog";
import { assertCapability } from "../../app/lib/ibx-ai/permissions/permissionsService";
import { capabilityForTool } from "../../app/lib/ibx-ai/permissions/toolCapabilities";
import type { IbxAiPermissions } from "../../app/lib/ibx-ai/permissions/catalog";

/** Droits complets (assistant activé + tout accordé) pour les cas positifs. */
function fullPermissions(grants: Partial<Record<IbxAiCapability, boolean>> = {}): IbxAiPermissions {
  const all = Object.fromEntries(
    IBX_AI_CAPABILITIES.map((key) => [key, true]),
  ) as Record<IbxAiCapability, boolean>;
  return { assistantEnabled: true, grants: { ...all, ...grants }, updatedAt: null };
}

test("les écritures ne sont JAMAIS autorisées par défaut", () => {
  const writes: IbxAiCapability[] = [
    "publish_product",
    "update_product",
    "send_message",
    "create_invoice",
  ];
  for (const key of writes) {
    assert.equal(DEFAULT_CAPABILITIES[key], false, `${key} doit être fermé par défaut`);
  }
});

test("les consultations utiles sont ouvertes par défaut", () => {
  assert.equal(DEFAULT_CAPABILITIES.search_products, true);
  assert.equal(DEFAULT_CAPABILITIES.read_orders, true);
  assert.equal(DEFAULT_CAPABILITIES.read_stock, true);
});

test("une valeur inconnue ou non booléenne ne modifie pas les défauts", () => {
  const grants = normalizeCapabilities({ publish_product: "yes", made_up: true, read_orders: false });
  assert.equal(grants.publish_product, false, "chaîne non booléenne ignorée");
  assert.equal(grants.read_orders, false, "booléen valide pris en compte");
  assert.equal(Object.prototype.hasOwnProperty.call(grants, "made_up"), false);
});

test("toutes les capacités du catalogue ont un libellé lisible", () => {
  for (const key of IBX_AI_CAPABILITIES) {
    const label = capabilityLabel(key);
    assert.ok(label.length > 3, `libellé manquant pour ${key}`);
    assert.notEqual(label, key, `le libellé de ${key} ne doit pas être la clé brute`);
  }
});

test("un acheteur ne voit aucune permission de gestion vendeur", () => {
  const groups = groupsForRole("buyer");
  const keys = groups.flatMap((group) => group.items.map((item) => item.key));
  assert.equal(keys.includes("publish_product"), false);
  assert.equal(keys.includes("read_stock"), false);
  assert.equal(keys.includes("send_message"), false);
  assert.equal(keys.includes("search_products"), true);
});

test("chaque outil du registre est relié à une capacité existante", () => {
  const tools = [
    "search.products",
    "products.compare",
    "products.get",
    "orders.list",
    "orders.analyze",
    "inventory.list",
    "products.list",
    "sales.stats",
    "chat.context",
    "products.draft",
    "chat.draftReply",
    "invoices.draft",
    "products.publish",
    "products.update",
    "chat.send",
    "invoices.create",
  ];
  for (const tool of tools) {
    const capability = capabilityForTool(tool);
    assert.ok(capability, `${tool} doit être relié à une capacité`);
    assert.ok(
      (IBX_AI_CAPABILITIES as readonly string[]).includes(String(capability)),
      `${tool} pointe sur une capacité inconnue : ${capability}`,
    );
  }
});

test("une capacité refusée bloque réellement l'outil, côté serveur", () => {
  const permissions = fullPermissions({ publish_product: false });
  assert.throws(
    () => assertCapability(permissions, "publish_product", "write"),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /Publication de produits|publier un produit/i);
      assert.match(message, /Paramètres/);
      return true;
    },
  );
});

test("une capacité accordée laisse passer l'outil", () => {
  const permissions = fullPermissions();
  assert.doesNotThrow(() => assertCapability(permissions, "publish_product", "write"));
  assert.doesNotThrow(() => assertCapability(permissions, "search_products", "read"));
});

test("assistant désactivé bloque même la lecture", () => {
  const permissions: IbxAiPermissions = {
    assistantEnabled: false,
    grants: { ...DEFAULT_CAPABILITIES, search_products: true },
    updatedAt: null,
  };
  assert.throws(
    () => assertCapability(permissions, "search_products", "read"),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /Autoriser IBX AI à utiliser mon compte/);
      return true;
    },
  );
});
