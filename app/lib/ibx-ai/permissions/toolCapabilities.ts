/**
 * IBXpress – IBX AI : quel OUTIL dépend de quelle AUTORISATION.
 *
 * Un seul endroit à modifier pour relier un nouvel outil à une capacité. Les
 * outils absents de cette carte sont soumis uniquement à l'autorisation
 * générale (`assistant_enabled`) : c'est le cas des questions/réponses.
 */

import type { IbxAiCapability } from "./catalog";

export const TOOL_CAPABILITY: Record<string, IbxAiCapability> = {
  /* Consultation marketplace */
  "benefits.prepare":"search_products",
  "campaigns.prepare":"search_products",
  "search.products": "search_products",
  "products.compare": "search_products",
  "products.get": "search_products",
  /* Parcours d'achat (lecture seule : aucun paiement, aucune commande par l'assistant) */
  "cart.prepare": "search_products",
  "reviews.product": "search_products",
  /* Boutiques & catégories (données publiques) */
  "sellers.search": "search_products",
  "categories.list": "search_products",
  /* Commandes */
  "orders.list": "read_orders",
  "orders.analyze": "read_orders",
  /* Données vendeur */
  "inventory.list": "read_stock",
  "products.list": "read_seller_data",
  "sales.stats": "read_stats",
  /* Messagerie (lecture) */
  "chat.context": "read_conversations",
  /* Variantes : préparation puis écriture soumise à confirmation. */
  "products.variantsDraft": "update_product",
  "products.variants": "update_product",
  /* Historique des actions de l'assistant */
  "actions.recent": "read_seller_data",
  /* Préparation */
  "products.draft": "draft_product",
  "chat.draftReply": "draft_message",
  "invoices.draft": "draft_invoice",
  /* Actions réelles */
  "products.publish": "publish_product",
  "products.update": "update_product",
  "chat.send": "send_message",
  "invoices.create": "create_invoice",
};

export function capabilityForTool(toolName: string): IbxAiCapability | null {
  return TOOL_CAPABILITY[toolName] ?? null;
}
