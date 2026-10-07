/**
 * IBXpress – type de compte affiché à l'utilisateur.
 *
 * Le RÔLE ENREGISTRÉ (`public.profiles.role`) fait foi : un livreur IBXpress est
 * un livreur, pas un acheteur. Auparavant, l'interface ne regardait que la
 * candidature vendeur et affichait donc « Acheteur » à tout le monde — y compris
 * aux comptes `delivery_driver` et `admin`.
 *
 * Exception assumée : les comptes créés AVANT l'écriture du rôle à l'inscription
 * peuvent porter le rôle par défaut `buyer` alors que leur candidature vendeur a
 * été approuvée. Dans ce cas seulement, la candidature prime.
 */

export const ACCOUNT_TYPE_LABELS = {
  buyer: "Acheteur",
  seller: "Vendeur",
  delivery_driver: "Livreur IBXpress",
  admin: "Administration IBXpress",
} as const;

export interface AccountTypeInput {
  /** `public.profiles.role` — null si le rôle n'a pas pu être lu. */
  role: string | null;
  /** La candidature vendeur du compte est-elle approuvée (et non bannie) ? */
  sellerApproved?: boolean;
}

/** Libellé du type de compte, jamais vide. */
export function accountTypeLabel({ role, sellerApproved = false }: AccountTypeInput): string {
  if (role === "delivery_driver") return ACCOUNT_TYPE_LABELS.delivery_driver;
  if (role === "admin") return ACCOUNT_TYPE_LABELS.admin;
  if (role === "seller") return ACCOUNT_TYPE_LABELS.seller;
  if (role === "buyer") return sellerApproved ? ACCOUNT_TYPE_LABELS.seller : ACCOUNT_TYPE_LABELS.buyer;

  // Rôle absent (lecture impossible) : la candidature vendeur reste le seul
  // indice disponible — on n'invente pas un rôle, on n'affiche jamais « Livreur ».
  return sellerApproved ? ACCOUNT_TYPE_LABELS.seller : ACCOUNT_TYPE_LABELS.buyer;
}
