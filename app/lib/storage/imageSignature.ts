/**
 * IBXpress – Images : vérification du CONTENU RÉEL (signature binaire).
 *
 * Le type MIME envoyé par un client n'est qu'une déclaration. Une URL présignée
 * peut recevoir n'importe quels octets avec `Content-Type: image/webp`. Avant
 * d'enregistrer un média, le serveur lit donc les premiers octets du fichier et
 * vérifie sa signature réelle :
 *   - WebP : "RIFF" .... "WEBP" ;
 *   - JPEG : FF D8 FF ;
 *   - PNG  : 89 50 4E 47 0D 0A 1A 0A ;
 *   - AVIF : "ftypavif" / "ftypavis".
 *
 * Aucune dépendance : quelques octets suffisent, et la règle est testable.
 */

export type ImageSignature = "webp" | "jpeg" | "png" | "avif";

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/** Signature réelle d'un début de fichier, ou `null` si ce n'est pas une image connue. */
export function detectImageSignature(bytes: Uint8Array | null | undefined): ImageSignature | null {
  if (!bytes || bytes.length < 12) return null;

  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";

  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  if (ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
  }

  return null;
}

/** Signature attendue pour un type MIME image, ou `null` si le type n'est pas géré. */
export function expectedSignatureForMime(mimeType: unknown): ImageSignature | null {
  const mime = String(mimeType ?? "").trim().toLowerCase();
  if (mime === "image/webp") return "webp";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpeg";
  if (mime === "image/png") return "png";
  if (mime === "image/avif") return "avif";
  return null;
}

/** Le contenu correspond-il au type déclaré ? */
export function matchesDeclaredImageType(
  bytes: Uint8Array | null | undefined,
  mimeType: unknown,
): boolean {
  const expected = expectedSignatureForMime(mimeType);
  if (!expected) return false;
  return detectImageSignature(bytes) === expected;
}
