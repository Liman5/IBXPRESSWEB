/**
 * IBXpress – IBX AI : AUTORISATIONS ACCORDÉES PAR L'UTILISATEUR (catalogue).
 *
 * Ce fichier décrit ce que l'utilisateur peut autoriser. Il est partagé par
 * l'API et le registre d'outils ; l'interface ne code rien en dur.
 *
 * RÈGLE DE SÉCURITÉ : les défauts sont fermés pour tout ce qui ÉCRIT. Une
 * permission n'est accordée que si l'utilisateur l'a explicitement activée.
 */

export const IBX_AI_CAPABILITIES = [
  /* Consultation */
  "search_products",
  "read_orders",
  "read_seller_data",
  "read_stock",
  "read_stats",
  "read_conversations",
  /* Préparation (aucun effet de bord) */
  "draft_product",
  "draft_message",
  "draft_invoice",
  /* Actions réelles (toujours confirmées en plus) */
  "publish_product",
  "update_product",
  "send_message",
  "create_invoice",
] as const;

export type IbxAiCapability = (typeof IBX_AI_CAPABILITIES)[number];

/** Défauts SÉCURISÉS : lecture oui, écriture non. */
export const DEFAULT_CAPABILITIES: Record<IbxAiCapability, boolean> = {
  search_products: true,
  read_orders: true,
  read_seller_data: true,
  read_stock: true,
  read_stats: true,
  read_conversations: true,
  draft_product: true,
  draft_message: true,
  draft_invoice: true,
  publish_product: false,
  update_product: false,
  send_message: false,
  create_invoice: false,
};

export interface IbxAiCapabilityGroup {
  id: string;
  label: string;
  description: string;
  roles: ("buyer" | "seller")[];
  items: { key: IbxAiCapability; label: string; hint: string }[];
}

/** Groupes présentés à l'utilisateur (acheteur ou vendeur). */
export const CAPABILITY_GROUPS: IbxAiCapabilityGroup[] = [
  {
    id: "read",
    label: "Recherche et consultation",
    description: "IBX AI peut lire ce que vous voyez déjà dans votre compte.",
    roles: ["buyer", "seller"],
    items: [
      { key: "search_products", label: "Rechercher des produits", hint: "Catalogue IBXpress" },
      { key: "read_orders", label: "Consulter mes commandes", hint: "Vos achats et leur statut" },
      { key: "read_conversations", label: "Lire mes conversations", hint: "Fils de messagerie" },
    ],
  },
  {
    id: "seller_read",
    label: "Données vendeur",
    description: "Réservé aux comptes vendeur.",
    roles: ["seller"],
    items: [
      { key: "read_seller_data", label: "Consulter mes produits", hint: "Votre catalogue" },
      { key: "read_stock", label: "Consulter mon stock", hint: "Ruptures et stocks faibles" },
      { key: "read_stats", label: "Consulter mes ventes", hint: "Chiffre d'affaires, commandes" },
    ],
  },
  {
    id: "draft",
    label: "Préparation",
    description:
      "IBX AI prépare, vous validez. Aucun effet tant que vous n'avez pas confirmé.",
    roles: ["seller"],
    items: [
      { key: "draft_product", label: "Préparer une fiche produit", hint: "Titre, description, catégorie" },
      { key: "draft_message", label: "Préparer une réponse client", hint: "Texte proposé, jamais envoyé seul" },
      { key: "draft_invoice", label: "Préparer une facture", hint: "Depuis une commande réelle" },
    ],
  },
  {
    id: "write",
    label: "Actions sur mon compte",
    description:
      "Chaque action affiche un aperçu et demande votre confirmation, même lorsque vous l'autorisez.",
    roles: ["seller"],
    items: [
      { key: "publish_product", label: "Publier un produit", hint: "Après votre confirmation" },
      { key: "update_product", label: "Modifier mes produits", hint: "Prix, stock, description" },
      { key: "send_message", label: "Envoyer un message client", hint: "Après votre confirmation" },
      { key: "create_invoice", label: "Créer une facture", hint: "Après votre confirmation" },
    ],
  },
];

/**
 * Libellés lisibles des capacités — mêmes textes que les réglages de l'app.
 * Sert aux messages d'erreur : l'utilisateur doit savoir QUOI activer.
 */
const CAPABILITY_LABELS: Record<string, string> = Object.fromEntries(
  CAPABILITY_GROUPS.flatMap((group) => group.items.map((item) => [item.key, item.label])),
);

export function capabilityLabel(key: string): string {
  return CAPABILITY_LABELS[String(key ?? "")] ?? String(key ?? "");
}

export interface IbxAiPermissions {
  assistantEnabled: boolean;
  grants: Record<IbxAiCapability, boolean>;
  updatedAt: string | null;
}

/** Groupes visibles pour un rôle donné. */
export function groupsForRole(role: "buyer" | "seller"): IbxAiCapabilityGroup[] {
  return CAPABILITY_GROUPS.filter((group) => group.roles.includes(role));
}

/** Normalise un JSONB en droits booléens (une clé absente garde son défaut). */
export function normalizeCapabilities(raw: unknown): Record<IbxAiCapability, boolean> {
  const source = (raw ?? {}) as Record<string, unknown>;
  const result = { ...DEFAULT_CAPABILITIES };
  for (const key of IBX_AI_CAPABILITIES) {
    if (typeof source[key] === "boolean") result[key] = source[key] as boolean;
  }
  return result;
}
