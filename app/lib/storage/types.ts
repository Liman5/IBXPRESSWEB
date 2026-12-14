/**
 * IBXpress – Stockage : types partagés (importables côté serveur comme client).
 */

import type { StorageBucketId } from "./config";

/** Espaces de nommage (dossiers racine) autorisés dans les buckets. */
export const STORAGE_SCOPES = {
  PRODUCT_IMAGE: "product_image",
  PRODUCT_VIDEO: "product_video",
  CATEGORY_IMAGE: "category_image",
  SHOP_BANNER: "shop_banner",
  SHOP_LOGO: "shop_logo",
  SHOP_GALLERY: "shop_gallery",
  SELLER_AVATAR: "seller_avatar",
  /** Photo de profil de n'importe quel utilisateur (acheteur, vendeur, livreur). */
  PROFILE_AVATAR: "profile_avatar",
  SELLER_DOCUMENT: "seller_document",
  DRIVER_DOCUMENT: "driver_document",
  ORDER_PROOF: "order_proof",
  DISPUTE_FILE: "dispute_file",
  ADMIN_FILE: "admin_file",
  /**
   * Visuel d'une campagne publicitaire (régie IBXpress). Bucket PUBLIC : l'image
   * s'affiche dans la vitrine. Déposée par le vendeur (ou l'administration) dans
   * son propre dossier, AVANT le paiement de la campagne.
   */
  BANNER_IMAGE: "banner_image",
  /**
   * Photo envoyée dans une conversation (acheteur ↔ vendeur).
   * Bucket PRIVÉ : seuls les participants du fil peuvent la lire, via une URL
   * signée demandée au serveur — jamais un lien public devinable.
   */
  CHAT_ATTACHMENT: "chat_attachment",
  /**
   * Visuel d'un ARTICLE du blog IBXpress. Bucket PUBLIC : l'image s'affiche dans
   * la page publique `/blog`. Dossier `blog/` — un fichier par visuel, déposé par
   * l'administration seule (le blog n'est pas ouvert aux vendeurs).
   */
  BLOG_IMAGE: "blog_image",
} as const;

export type StorageScope = (typeof STORAGE_SCOPES)[keyof typeof STORAGE_SCOPES];

/** Description d'un fichier stocké, telle qu'enregistrée en base. */
export interface StoredFile {
  /** Bucket logique : `public` ou `private`. */
  bucket: StorageBucketId;
  /** Clé d'objet (chemin complet dans le bucket). */
  objectKey: string;
  /** URL publique — `null` pour un fichier privé ou si le domaine n'est pas configuré. */
  publicUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  /** Nom d'origine, conservé pour l'affichage (jamais utilisé comme nom de fichier). */
  originalName: string | null;
}

/** Autorisation d'upload renvoyée au client (§12 : upload direct sécurisé). */
export interface UploadTicket {
  alreadyUploaded?: boolean;
  bucket: StorageBucketId;
  objectKey: string;
  /** URL présignée PUT vers R2 — valable quelques minutes. */
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresInSeconds: number;
  /** URL publique à utiliser après l'upload (fichiers publics uniquement). */
  publicUrl: string | null;
  maxSizeBytes: number;
}

export interface SignedFileUrl {
  url: string;
  expiresInSeconds: number;
}

export type StorageScopeKind = "image" | "video" | "document";
