/**
 * IBXpress – Stockage : convention de chemins (clés d'objet).
 *
 * Module PUR : les chemins sont construits par le SERVEUR à partir de
 * l'identité vérifiée. Un chemin fourni par le client n'est jamais accepté tel
 * quel (protection contre la traversée de dossier et l'écriture chez autrui).
 *
 * Bucket PUBLIC (`IBXpress Storage`) :
 *   products/{productId}/images/{fileId}.{ext}
 *   products/{productId}/videos/{fileId}.{ext}
 *   categories/{categorySlug}/{fileId}.{ext}
 *   sellers/{sellerId}/avatar/{fileId}.{ext}
 *   avatars/{userId}/{fileId}.{ext}
 *   shops/{sellerId}/banners/{fileId}.{ext}
 *   shops/{sellerId}/logos/{fileId}.{ext}
 *   shops/{sellerId}/gallery/{fileId}.{ext}
 *   banners/{userId}/{fileId}.{ext}
 *
 * Bucket PRIVÉ (`IBXpress Private`) :
 *   sellers/{sellerId}/documents/{fileId}.{ext}
 *   drivers/{driverId}/documents/{fileId}.{ext}
 *   orders/{orderId}/proofs/{fileId}.{ext}
 *   chat/{conversationId}/{fileId}.{ext}
 *   disputes/{caseId}/{fileId}.{ext}
 *   admin/{fileId}.{ext}
 */

import { randomUUID } from "node:crypto";

import { STORAGE_SCOPES, type StorageScope } from "./types";
import { SCOPE_POLICIES } from "./validation";

/** Extension canonique imposée par le serveur (jamais celle du client). */
export function extensionFor(scope: StorageScope, mimeType: string): string {
  return SCOPE_POLICIES[scope].extension(String(mimeType).trim().toLowerCase());
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** Identifiant de fichier : UUID sans tiret ni point → aucun chemin dangereux. */
export function newFileId(): string {
  return randomUUID().replace(/-/g, "");
}

export function isSafeUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function requireUuid(value: string, label: string): string {
  if (!isSafeUuid(value)) {
    throw new Error(`Identifiant ${label} invalide.`);
  }
  return value.toLowerCase();
}

function requireSlug(value: string, label: string): string {
  const slug = String(value).trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Identifiant ${label} invalide.`);
  }
  return slug;
}

/**
 * Rejette toute clé d'objet suspecte : chemin relatif imposé, pas de `..`, pas de
 * chemin absolu, pas de caractère de contrôle.
 */
export function isSafeObjectKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const key = value.trim();
  if (key.length === 0 || key.length > 400) return false;
  if (key.startsWith("/") || key.includes("\\")) return false;
  if (key.includes("..") || key.includes("//")) return false;
  if (/[\u0000-\u001f]/.test(key)) return false;
  return /^[A-Za-z0-9._/-]+$/.test(key);
}

export interface PathParts {
  scope: StorageScope;
  /** Identifiant de la ressource propriétaire (produit, vendeur, livreur…). */
  resourceId: string;
  /** Identifiant libre pour les catégories (slug) et les dossiers de litige. */
  slug?: string | null;
}

/**
 * Construit la clé d'objet pour un scope donné.
 * Le dossier vient de la politique serveur : il n'est jamais fourni par le client.
 */
export function buildObjectKey(parts: PathParts, fileId: string, mimeType: string): string {
  const ext = extensionFor(parts.scope, mimeType);
  const id = parts.resourceId;

  switch (parts.scope) {
    case STORAGE_SCOPES.PRODUCT_IMAGE:
      return `products/${requireUuid(id, "produit")}/images/${fileId}.${ext}`;
    case STORAGE_SCOPES.PRODUCT_VIDEO:
      return `products/${requireUuid(id, "produit")}/videos/${fileId}.${ext}`;
    case STORAGE_SCOPES.CATEGORY_IMAGE:
      return `categories/${requireSlug(parts.slug ?? id, "categorie")}/${fileId}.${ext}`;
    case STORAGE_SCOPES.SELLER_AVATAR:
      return `sellers/${requireUuid(id, "vendeur")}/avatar/${fileId}.${ext}`;
    case STORAGE_SCOPES.PROFILE_AVATAR:
      return `avatars/${requireUuid(id, "utilisateur")}/${fileId}.${ext}`;
    case STORAGE_SCOPES.SHOP_BANNER:
      return `shops/${requireUuid(id, "vendeur")}/banners/${fileId}.${ext}`;
    case STORAGE_SCOPES.SHOP_LOGO:
      return `shops/${requireUuid(id, "vendeur")}/logos/${fileId}.${ext}`;
    case STORAGE_SCOPES.SHOP_GALLERY:
      return `shops/${requireUuid(id, "vendeur")}/gallery/${fileId}.${ext}`;
    case STORAGE_SCOPES.SELLER_DOCUMENT:
      return `sellers/${requireUuid(id, "vendeur")}/documents/${fileId}.${ext}`;
    case STORAGE_SCOPES.DRIVER_DOCUMENT:
      return `drivers/${requireUuid(id, "livreur")}/documents/${fileId}.${ext}`;
    case STORAGE_SCOPES.ORDER_PROOF:
      return `orders/${requireUuid(id, "commande")}/proofs/${fileId}.${ext}`;
    case STORAGE_SCOPES.CHAT_ATTACHMENT:
      return `chat/${requireUuid(id, "conversation")}/${fileId}.${ext}`;
    case STORAGE_SCOPES.DISPUTE_FILE:
      return `disputes/${requireUuid(id, "dossier")}/${fileId}.${ext}`;
    case STORAGE_SCOPES.BANNER_IMAGE:
      /*
       * Visuel de campagne publicitaire : un dossier par AUTEUR (identifiant de
       * l'utilisateur connecté), donc aucun mélange entre comptes et aucune
       * écriture possible dans le dossier d'un autre.
       */
      return `banners/${requireUuid(id, "utilisateur")}/${fileId}.${ext}`;
    case STORAGE_SCOPES.ADMIN_FILE:
      return `admin/${fileId}.${ext}`;
    case STORAGE_SCOPES.BLOG_IMAGE:
      /* Visuel d'article : dossier `blog/` du bucket PUBLIC, un fichier par image. */
      return `blog/${fileId}.${ext}`;
    default:
      throw new Error("Type de fichier non géré.");
  }
}

/** Préfixe de dossier attendu pour une ressource (sert de seconde barrière). */
export function expectedPrefix(parts: {
  scope: StorageScope;
  resourceId: string;
  slug?: string | null;
}): string | null {
  const id = parts.resourceId.toLowerCase();
  const slug = String(parts.slug ?? parts.resourceId).toLowerCase();

  switch (parts.scope) {
    case STORAGE_SCOPES.PRODUCT_IMAGE:
      return `products/${id}/images/`;
    case STORAGE_SCOPES.PRODUCT_VIDEO:
      return `products/${id}/videos/`;
    case STORAGE_SCOPES.CATEGORY_IMAGE:
      return `categories/${slug}/`;
    case STORAGE_SCOPES.SELLER_AVATAR:
      return `sellers/${id}/avatar/`;
    case STORAGE_SCOPES.PROFILE_AVATAR:
      return `avatars/${id}/`;
    case STORAGE_SCOPES.SHOP_BANNER:
      return `shops/${id}/banners/`;
    case STORAGE_SCOPES.SHOP_LOGO:
      return `shops/${id}/logos/`;
    case STORAGE_SCOPES.SHOP_GALLERY:
      return `shops/${id}/gallery/`;
    case STORAGE_SCOPES.SELLER_DOCUMENT:
      return `sellers/${id}/documents/`;
    case STORAGE_SCOPES.DRIVER_DOCUMENT:
      return `drivers/${id}/documents/`;
    case STORAGE_SCOPES.ORDER_PROOF:
      return `orders/${id}/proofs/`;
    case STORAGE_SCOPES.CHAT_ATTACHMENT:
      return `chat/${id}/`;
    case STORAGE_SCOPES.DISPUTE_FILE:
      return `disputes/${id}/`;
    case STORAGE_SCOPES.BANNER_IMAGE:
      return `banners/${id}/`;
    case STORAGE_SCOPES.ADMIN_FILE:
      return "admin/";
    case STORAGE_SCOPES.BLOG_IMAGE:
      return "blog/";
    default:
      return null;
  }
}

/**
 * Vrai si la clé appartient bien à la ressource indiquée.
 * Un utilisateur ne peut pas faire enregistrer un fichier situé dans le dossier
 * d'un autre : c'est la seconde vérification, après l'authentification.
 */
export function objectKeyBelongsTo(
  objectKey: string,
  parts: { scope: StorageScope; resourceId: string; slug?: string | null },
): boolean {
  if (!isSafeObjectKey(objectKey)) return false;
  const prefix = expectedPrefix(parts);
  if (!prefix) return false;
  return objectKey.toLowerCase().startsWith(prefix);
}
