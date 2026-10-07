/**
 * IBXpress — encodage : détecter et réparer les textes UTF-8 doublement encodés.
 *
 * LE PROBLÈME
 *   Un fichier UTF-8 relu en Windows-1252 (ce que fait un outil « ANSI » sous
 *   Windows) transforme chaque caractère accentué en deux ou trois caractères
 *   parasites : c'est ainsi qu'un « é » finit affiché sous forme de deux
 *   caractères, et le signe « ≤ » sous forme de trois.
 *
 * LA MÉTHODE (aucune table à maintenir)
 *   On repère les suites de caractères qui correspondent à des OCTETS
 *   Windows-1252 (0x80 à 0xFF), puis on essaie de les relire comme de l'UTF-8.
 *   Si le résultat est de l'UTF-8 valide, la suite était bien un double
 *   encodage : on la remplace. Un texte français ordinaire ne produit jamais
 *   une telle suite valide — il n'est donc jamais touché.
 *
 *   C'est ce qui manquait à la première version : une table de correspondances
 *   ne couvrait que les cas déjà rencontrés et laissait passer les autres.
 */

/** Octets 0x80-0x9F vus en Windows-1252 : ces caractères ne sont pas en latin-1. */
const OCTETS_CP1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

/** Suite de caractères pouvant être des octets non-ASCII. */
export const SUITE_SUSPECTE =
  /[\u0080-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2020\u2021\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]+/g;

const LECTEUR_UTF8 = new TextDecoder("utf-8", { fatal: true });

/** Caractère → octet Windows-1252, ou null s'il n'en est pas un. */
function versOctet(caractere) {
  const point = caractere.codePointAt(0);
  if (point >= 0x80 && point <= 0xff) return point;
  return OCTETS_CP1252.get(point) ?? null;
}

/** Relit une suite d'octets comme de l'UTF-8 ; null si ce n'est pas valide. */
function relireSuite(suite) {
  const octets = [];
  for (const caractere of suite) {
    const octet = versOctet(caractere);
    if (octet === null || octet < 0x80) return null;
    octets.push(octet);
  }
  try {
    const texte = LECTEUR_UTF8.decode(Uint8Array.from(octets));
    return texte === suite ? null : texte;
  } catch {
    return null;
  }
}

/**
 * Répare une suite en avançant caractère par caractère : un accent correct posé
 * au milieu d'un double encodage ne bloque donc pas la réparation du reste.
 */
function reparerSuite(suite) {
  let sortie = "";
  let position = 0;
  while (position < suite.length) {
    let trouve = null;
    for (let longueur = 4; longueur >= 2; longueur -= 1) {
      if (position + longueur > suite.length) continue;
      const texte = relireSuite(suite.slice(position, position + longueur));
      if (texte !== null) {
        trouve = { texte, longueur };
        break;
      }
    }
    if (trouve) {
      sortie += trouve.texte;
      position += trouve.longueur;
    } else {
      sortie += suite[position];
      position += 1;
    }
  }
  return sortie;
}

/** Rend le texte corrigé (identique si rien n'était abîmé). */
export function reparerEncodage(texte) {
  return texte.replace(SUITE_SUSPECTE, (suite) => reparerSuite(suite));
}

/** Numéros (1-based) des lignes qui changeraient. */
export function lignesAbimees(texte) {
  const lignes = [];
  texte.split(/\r?\n/).forEach((ligne, index) => {
    if (reparerEncodage(ligne) !== ligne) lignes.push(index + 1);
  });
  return lignes;
}
