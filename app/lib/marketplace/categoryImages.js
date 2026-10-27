/**
 * IBXpress – Visuels des catégories : MODE TEST (maquette).
 *
 * POURQUOI CE FICHIER
 *   Les catégories n'avaient AUCUNE image : elles affichaient une icône
 *   `material-icons`. Pour juger de l'interface « grand marketplace » avant de
 *   figer un choix définitif, on affiche ici de VRAIES photos, servies par des
 *   services publics :
 *     * fakestoreapi.com — photos réelles de produits, gratuites, stables ;
 *     * picsum.photos    — photos de test stables, une par catégorie (seed).
 *
 * ⚠️ MODE TEST = À REMPLACER
 *   Ces adresses ne sont PAS nos images. La phase 2 stockera un `image_url`
 *   réel par catégorie en base (table `category_images` ou réglage), et
 *   `categoryImage()` préférera SYSTÉMATIQUEMENT cette valeur. Le jour où la
 *   base fournit l'image, ce fichier n'est plus qu'un repli.
 *
 *   Aucun écran ne casse si une image manque : le composant retombe sur l'icône
 *   `material-icons` de la catégorie (voir `CategoryTile`).
 */

const FAKE = "https://fakestoreapi.com/img/";
const PICSUM = "https://picsum.photos/seed/";

/** true = visuels de démonstration (aucune image définitive choisie). */
export const CATEGORY_IMAGES_ARE_MOCK = true;

/**
 * Visuels par `slug` de catégorie (le même que `/category/<slug>`).
 * `null` = pas d'image fournie : l'icône reste affichée.
 */
export const CATEGORY_IMAGES = {
  // ── Photos réelles de produits (fakestoreapi) : elles correspondent au rayon.
  electronics: `${FAKE}81QpkIctqPL._AC_SX679_.jpg`,
  phones: `${FAKE}71kWymZ+c+L._AC_SX679_.jpg`,
  fashion: `${FAKE}71li-ujtlUL._AC_UX679_.jpg`,
  accessories: `${FAKE}81fPKd-2AYL._AC_SL1500_.jpg`,
  cosmetics: `${FAKE}61pHAEJ4NML._AC_UX679_.jpg`,
  "beauty-health": `${FAKE}61sbMiUnoGL._AC_UL640_QL65_ML3_.jpg`,

  // ── Rayons sans photo réelle disponible : maquette neutre et stable.
  groceries: `${PICSUM}ibx-groceries/400/400`,
  food: `${PICSUM}ibx-food/400/400`,
  "home-furniture": `${PICSUM}ibx-furniture/400/400`,
  "home-garden": `${PICSUM}ibx-garden/400/400`,
  sports: `${PICSUM}ibx-sports/400/400`,
  "local-products": `${PICSUM}ibx-local/400/400`,

  // « Tous » reste volontairement sans image (une icône dit mieux « tout voir »).
  all: null,
};

/**
 * Image d'une catégorie.
 * Priorité : image ENREGISTRÉE par l'administration (base de données) → image
 * présente sur l'objet catégorie → maquette de test → aucune image (l'icône
 * `material-icons` reste alors affichée).
 *
 * @param {{slug?: string, imageUrl?: string|null}} category
 * @param {string|null} providedUrl visuel définitif transmis par l'API
 * @returns {string|null} null quand aucune image n'est disponible.
 */
export function categoryImage(category, providedUrl = null) {
  // 1. Le visuel définitif (table `category_media`) gagne toujours.
  if (typeof providedUrl === "string" && providedUrl.trim()) {
    return providedUrl.trim();
  }
  if (!category) return null;
  // 2. Une image portée par l'objet catégorie lui-même.
  if (typeof category.imageUrl === "string" && category.imageUrl.trim()) {
    return category.imageUrl.trim();
  }
  // 3. Sinon, la maquette de test.
  const slug = typeof category.slug === "string" ? category.slug : "";
  return CATEGORY_IMAGES[slug] ?? null;
}

export default categoryImage;
