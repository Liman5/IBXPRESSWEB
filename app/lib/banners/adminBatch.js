/**
 * IBXpress – Régie : PUBLICATION EN LOT (réservée à l'administration).
 *
 * L'administration peut importer PLUSIEURS photos d'un coup. Chaque photo
 * devient SA PROPRE bannière : c'est ainsi que la rotation de la régie les fait
 * défiler l'une après l'autre sur le même emplacement.
 *
 * Pourquoi une bannière par photo, et non plusieurs images dans une bannière :
 *   * la rotation existe déjà entre les campagnes d'un emplacement — donc rien
 *     de nouveau à afficher, ni sur le web, ni sur mobile ;
 *   * chaque bannière garde ses propres statistiques (impressions, clics) ;
 *   * l'administration peut en désactiver une seule sans toucher aux autres.
 *
 * Le vendeur, lui, n'importe toujours qu'UNE photo : ce module n'est utilisé que
 * par l'écran d'administration.
 */

/** Nombre maximal de photos publiées en une fois (une requête par photo). */
export const MAX_BANNER_IMAGES = 8;

/**
 * Photos à publier, normalisées :
 *   * la LISTE (`images`) est prioritaire ; à défaut, la photo unique
 *     (`imageUrl`) est utilisée — c'est le cas d'un vendeur ;
 *   * les adresses vides sont écartées (jamais de bannière sans visuel) ;
 *   * un même visuel n'est publié qu'une fois (pas de doublon involontaire) ;
 *   * la liste est bornée à `MAX_BANNER_IMAGES`.
 */
export function bannerImages(form) {
  const list = Array.isArray(form?.images) ? form.images : [];
  const single = form?.imageUrl ? [{ imageUrl: form.imageUrl, imageKey: form.imageKey ?? "" }] : [];
  const candidates = list.length > 0 ? list : single;

  const seen = new Set();
  const kept = [];
  for (const image of candidates) {
    const imageUrl = typeof image?.imageUrl === "string" ? image.imageUrl.trim() : "";
    if (!imageUrl || seen.has(imageUrl)) continue;
    seen.add(imageUrl);
    kept.push({ imageUrl, imageKey: image?.imageKey ?? "" });
    if (kept.length >= MAX_BANNER_IMAGES) break;
  }
  return kept;
}

/**
 * Exemples de bannière : un exemplaire PAR image. Toutes les autres valeurs
 * (emplacement, dates, titre, bouton) sont identiques : seule la photo change.
 */
export function bannerPayloads(form) {
  const images = bannerImages(form);
  return images.map((image, index) => ({
    ...form,
    images: undefined,
    imageUrl: image.imageUrl,
    imageKey: image.imageKey,
    // Index transmis pour un diagnostic clair (« la 2e photo a échoué »).
    _index: index,
  }));
}
