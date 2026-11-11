/**
 * IBXpress – RÉPONSE CITÉE : construction de l'aperçu (module PUR).
 *
 * Utilisé par les DEUX côtés :
 *   * le serveur (`validation.ts`) pour accepter/borner la citation ;
 *   * le navigateur (`ChatWorkspace`) pour construire la citation au moment
 *     où l'on répond.
 *
 * Raison d'être : répondre à un VOCAL, une PHOTO ou une VIDÉO donne un corps
 * vide. L'ancien code exigeait un aperçu non vide et jetait donc la citation
 * (constaté en base : `metadata.replyTo` absent). On retombe désormais sur un
 * libellé de type.
 */

/** Longueur maximale de l'aperçu d'un message cité en réponse. */
export const REPLY_PREVIEW_MAX = 120;

export const REPLY_KIND_LABELS: Record<string, string> = {
  audio: "🎤 Message vocal",
  image: "📷 Photo",
  video: "🎬 Vidéo",
  pdf: "📄 Fichier",
  document: "📄 Fichier",
  invoice: "🧾 Facture",
  order_reference: "📦 Commande",
};

/** Aperçu exploitable : texte élagué, sinon libellé du média. */
export function replyPreviewOf(kind: string | null | undefined, text: string | null | undefined): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length > 0) return clean.slice(0, REPLY_PREVIEW_MAX);
  const label = REPLY_KIND_LABELS[String(kind ?? "").toLowerCase()] ?? "";
  return label.length > 0 ? label : "Message";
}

export interface ReplySource {
  id: string;
  type?: string | null;
  body?: string | null;
  metadata?: {
    attachments?: Array<{ mimeType?: string | null }> | null;
    invoice?: unknown;
  } | null;
}

/** Type d'aperçu déduit du message (texte, vocal, photo, vidéo, fichier…). */
export function replyKindOf(source: ReplySource): string {
  const type = String(source.type ?? "").toLowerCase();
  if (type === "audio" || type === "video" || type === "invoice" || type === "order_reference") return type;

  const first = source.metadata?.attachments?.[0]?.mimeType ?? "";
  const mime = String(first).toLowerCase();
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return "text";
}

/** Citation prête à être envoyée au serveur (identifiant + auteur + aperçu). */
export function replyReferenceFor(
  source: ReplySource,
  author: string | null,
): { id: string; author: string | null; preview: string; kind: string } {
  const kind = replyKindOf(source);
  return {
    id: source.id,
    author: author && author.trim().length > 0 ? author.trim().slice(0, 60) : null,
    preview: replyPreviewOf(kind, source.body),
    kind,
  };
}
