/**
 * IBXpress – Chat marketplace : types du domaine.
 *
 * Le chat relie un ACHETEUR et un VENDEUR à propos d'un produit (et, plus tard,
 * d'une commande). Ces types sont la référence partagée par les routes serveur,
 * l'interface web et l'application mobile — le mobile interroge les mêmes API.
 */

/** Nature d'un message. `invoice`, `system` et `order_reference` sont préparés. */
export type ChatMessageType = "text" | "image" | "audio" | "video" | "invoice" | "system" | "order_reference";

/** Côté du fil : déterminé par le SERVEUR, jamais par le client. */
export type ChatSenderRole = "buyer" | "seller" | "system";

/** Canal d'échange : `internal` aujourd'hui, externe plus tard (WhatsApp…). */
export type ChatChannel = "internal" | "whatsapp" | "email" | "sms" | "other";

export type ConversationStatus = "open" | "archived" | "closed";

/**
 * Pièce jointe d'un message.
 *
 * `objectKey` est la clé d'objet dans le stockage R2 (bucket privé). Elle est
 * toujours vérifiée côté serveur avant enregistrement, puis convertie en URL
 * signée à l'affichage : aucun lien public n'est stocké.
 */
export interface ChatAttachment {
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  name?: string | null;
  width?: number | null;
  height?: number | null;
  /** Durée d'un audio ou d'une vidéo, en secondes (null pour une image/PDF). */
  durationSeconds?: number | null;
  waveform?: number[];
}

/**
 * Cycle de vie d'une facture.
 *
 *   sent      → le vendeur a envoyé la facture au client ;
 *   declared  → le client a ANNONCÉ son paiement (moyen + référence éventuelle) ;
 *   paid      → le vendeur a CONFIRMÉ la réception : la commande réelle existe ;
 *   cancelled → annulée par l'un des deux avant confirmation ;
 *   expired   → échéance dépassée sans annonce de paiement.
 *
 * Aucun prestataire de paiement n'intervient : le passage à `paid` est une
 * confirmation humaine, jamais un encaissement automatique.
 */
export type ChatInvoiceStatus = "sent" | "declared" | "paid" | "cancelled" | "expired";

/** Moyens de paiement acceptés (identiques à `public.payment_method_enum`). */
export type ChatPaymentMethod = "mobile_money" | "card" | "cash_on_delivery" | "bank_transfer";

export const CHAT_PAYMENT_METHODS: readonly ChatPaymentMethod[] = [
  "mobile_money",
  "card",
  "cash_on_delivery",
  "bank_transfer",
] as const;

/** Libellés affichables des moyens de paiement. */
export const CHAT_PAYMENT_LABELS: Record<ChatPaymentMethod, string> = {
  mobile_money: "Mobile Money",
  card: "Carte bancaire",
  /**
   * « Espèces à la livraison » = les FRAIS DE LIVRAISON remis au livreur à la
   * remise (le produit se règle sur IBXpress). Le libellé le dit, pour éviter le
   * malentendu « je paie tout à la livraison ».
   */
  cash_on_delivery: "Espèces à la livraison (frais de livraison)",
  bank_transfer: "Virement bancaire",
};

/** Une ligne facturée : le prix unitaire est FIGÉ au moment de la facture. */
export interface ChatInvoiceItem {
  variant_id?: string | null;
  product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
}

/**
 * Facture telle qu'affichée dans le fil (message `invoice`).
 *
 * Les montants sont calculés par le SERVEUR à partir du catalogue : le vendeur
 * choisit des produits et des quantités, jamais un prix libre.
 */
export interface ChatInvoice {
  invoice_id: string | null;
  product_amount: number;
  delivery_fee: number;
  discount: number;
  additional_fee: number;
  total_amount: number;
  currency: string;
  description: string | null;
  status: ChatInvoiceStatus;
  expires_at: string | null;
  items?: ChatInvoiceItem[];
  payment_method?: ChatPaymentMethod | null;
  payment_note?: string | null;
  /**
   * Montant ANNONCÉ par le client, dans SA devise d'affichage.
   *
   * La facture reste libellée dans `currency` (FCFA : la devise des montants
   * enregistrés) ; ces trois champs servent à RECONNAÎTRE que ce que le client a
   * payé est bien l'équivalent du total demandé, arrondi de conversion compris.
   * `declared_matches` = le serveur a-t-il reconnu l'équivalence (`null` = aucun
   * montant annoncé, ou migration 68 pas encore exécutée).
   */
  declared_amount?: number | null;
  declared_currency?: string | null;
  declared_matches?: boolean | null;
  declared_at?: string | null;
  paid_at?: string | null;
  order_id?: string | null;
  order_reference?: string | null;
  /** Adresse de livraison EXIGÉE avant le paiement (instantané lisible). */
  delivery_address?: DeliveryAddressSnapshot | null;
}

/** Adresse de livraison figée sur la facture (et reprise par la commande). */
export interface DeliveryAddressSnapshot {
  id: string | null;
  street: string | null;
  city: string | null;
  country: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  formatted_address?: string | null;
  lat?: number | null;
  lng?: number | null;
  at?: string | null;
}

/** Facture complète, lue depuis `chat_invoices` (état courant, jamais figé). */
export interface ChatInvoiceView extends ChatInvoice {
  payment_verified?: boolean;
  order_status?: string | null;
  invoice_id: string;
  conversation_id: string;
  buyer_id: string;
  seller_id: string;
  created_at: string;
}

/** Référence de commande (message `order_reference`). */
export interface ChatOrderReference {
  order_id: string | null;
  reference: string | null;
  /** Montant total de la commande (devise de la plateforme). */
  total_amount?: number;
  currency?: string;
  /** Lignes figées : image choisie, variante, quantité, montant. */
  items?: ChatOrderReferenceItem[];
}

export interface ChatOrderReferenceItem {
  productId: string;
  name: string;
  quantity: number;
  totalPrice: number;
  variantLabel: string | null;
  image: string | null;
}

/** Contenu structuré d'un message — jamais du texte libre. */
export interface ChatMessageMetadata {
  attachments?: ChatAttachment[];
  invoice?: ChatInvoice;
  order?: ChatOrderReference;
  /**
   * Réponse à un message (façon messagerie) : on conserve l'auteur et un
   * aperçu BORNÉ du texte cité. Aucun contenu intégral n'est dupliqué.
   */
  replyTo?: ChatReplyReference;
  /**
   * CARTE PRODUIT : ajoutée automatiquement quand l'acheteur aborde un produit
   * depuis sa fiche. C'est le lien visuel entre le fil unique et le produit.
   */
  productCard?: ChatProductCard;
}

/** Produit présenté dans le fil (photo, nom, prix, variante choisie). */
export interface ChatProductCard {
  productId: string;
  name: string;
  price: number;
  currency: string;
  image: string | null;
  variantLabel: string | null;
}

/** Référence d'une réponse citée. */
export interface ChatReplyReference {
  id: string;
  author: string | null;
  preview: string;
}

export interface ChatMessage {
  listenedAt?:string|null;voiceNonce?:string|null;
  deliveredAt?: string | null;
  readAt?: string | null;
  id: string;
  conversationId: string;
  senderId: string | null;
  senderRole: ChatSenderRole;
  type: ChatMessageType;
  body: string | null;
  metadata: ChatMessageMetadata;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

/** Dernier message d'un fil, tel qu'affiché dans la liste. */
export interface ConversationPreview {
  type: ChatMessageType;
  body: string | null;
  at: string;
  /** true si le dernier message vient de la personne qui consulte. */
  mine: boolean;
}

/** Une conversation telle que listée (aperçu + compteur de non lus). */
export interface ConversationSummary {
  id: string;
  buyerId: string;
  sellerId: string;
  /** Côté de la personne qui consulte. */
  side: ChatSenderRole;
  /** Nom affiché de l'interlocuteur (boutique côté acheteur, client côté vendeur). */
  counterpartName: string;
  counterpartUserId?: string | null;
  /**
   * Avatar de l'interlocuteur (logo de la boutique / photo du client).
   * `null` ou absent → les initiales sont affichées.
   */
  counterpartAvatarUrl?: string | null;
  /**
   * Dernière lecture de l'INTERLOCUTEUR (ISO). Présence (« En ligne » / « Vu il
   * y a X ») et accusés de réception (✓ / ✓✓).
   */
  counterpartLastReadAt?: string | null;
  /**
   * Téléphone de l'INTERLOCUTEUR (appel direct) et pays de la boutique en ISO-2
   * (`TG`, `BJ`…) : le téléphone sert à composer l'indicatif international.
   * `null` quand le numéro n'est pas renseigné — aucun numéro n'est inventé.
   */
  counterpartPhone?: string | null;
  counterpartCountry?: string | null;
  productId: string | null;
  productName: string | null;
  productImageUrl: string | null;
  orderId: string | null;
  channel: ChatChannel;
  status: ConversationStatus;
  lastMessageAt: string;
  lastMessage: ConversationPreview | null;
  unreadCount: number;
  createdAt: string;
}

/** Conversation détaillée (panneau d'informations). */
export interface ConversationDetail extends ConversationSummary {
  buyerName: string | null;
  sellerName: string | null;
  sellerUserId: string | null;
  /**
   * Photos de profil des deux côtés (le chat affiche l'avatar de
   * l'interlocuteur, vendeur comme client). `null` → initiales affichées.
   */
  buyerAvatarUrl: string | null;
  sellerAvatarUrl: string | null;
  /** Avatar de l'interlocuteur, déjà choisi selon le côté de l'appelant. */
  counterpartAvatarUrl: string | null;
  /**
   * Dernière lecture de l'interlocuteur (ISO). Sert aux accusés de réception :
   * une coche = message parti, deux coches = message lu.
   */
  counterpartLastReadAt: string | null;
}
