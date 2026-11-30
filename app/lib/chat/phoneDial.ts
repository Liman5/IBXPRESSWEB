/**
 * IBXpress – appel direct depuis la messagerie (web et mobile : même règle).
 *
 * On ne compose JAMAIS un numéro inventé : on part de celui enregistré sur le
 * compte (ou la fiche boutique) et on ajoute l'INDICATIF du pays quand le numéro
 * est national. Le lien `tel:` laisse le téléphone / l'ordinateur composer.
 */

/** Indicatifs des pays servis par IBXpress (code ISO-2 → indicatif). */
const DIAL_CODES: Record<string, string> = {
  TG: "+228",
  BJ: "+229",
  CI: "+225",
  SN: "+221",
  ML: "+223",
  BF: "+226",
  NE: "+227",
  GN: "+224",
  MR: "+222",
  TD: "+235",
  CF: "+236",
  GH: "+233",
  NG: "+234",
  CM: "+237",
  GA: "+241",
  CG: "+242",
  CD: "+243",
  MA: "+212",
  DZ: "+213",
  TN: "+216",
  FR: "+33",
  BE: "+32",
  CH: "+41",
  CA: "+1",
  US: "+1",
};

/** Pays utilisé quand la fiche ne précise rien (marché historique d'IBXpress). */
export const DEFAULT_COUNTRY = "TG";

export function dialCodeFor(country?: string | null): string {
  const key = String(country ?? "").trim().toUpperCase();
  return DIAL_CODES[key] ?? DIAL_CODES[DEFAULT_COUNTRY];
}

/**
 * Numéro prêt à appeler, avec indicatif :
 *  1. déjà international (« +228… », « 00228… ») → conservé ;
 *  2. national (« 90 12 34 56 ») → zéros de tête retirés + indicatif du pays ;
 *  3. absent ou trop court → `null` (aucun appel proposé).
 */
export function toDialablePhone(
  raw?: string | null,
  country?: string | null,
): { dialable: string; display: string } | null {
  const cleaned = String(raw ?? "").replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 6) return null;

  if (cleaned.startsWith("+")) return { dialable: `+${digits}`, display: `+${digits}` };
  if (digits.startsWith("00")) {
    const international = `+${digits.slice(2)}`;
    return { dialable: international, display: international };
  }

  /**
   * INDICATIF DÉJÀ SAISI : un numéro enregistré « 228 98 85 74 68 » (indicatif
   * du pays sans « + ») ne doit PAS être préfixé une seconde fois.
   */
  const code = dialCodeFor(country).replace("+", "");
  if (digits.startsWith(code) && digits.length >= code.length + 6) {
    return { dialable: `+${digits}`, display: `+${code} ${digits.slice(code.length)}` };
  }

  const national = digits.replace(/^0+/, "");
  return { dialable: `+${code}${national}`, display: `+${code} ${national}` };
}
