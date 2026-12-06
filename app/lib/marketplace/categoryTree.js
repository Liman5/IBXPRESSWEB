/**
 * IBXpress – ARBRE DE CATÉGORIES (miroir web, GÉNÉRÉ).
 *
 * ⚠️ FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Source : IBXpressMobile/src/data/categoryTree.ts
 * Commande : node scripts/sync-category-tree.mjs
 *
 * Mêmes ids et mêmes libellés que le mobile : le web et l'application
 * filtrent donc EXACTEMENT les mêmes sous-catégories.
 */
/** Minuscules, sans accents : l'id reste stable même si le libellé change de casse. */
function slugify(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Données brutes : [id, libellé, "sous-catégorie|sous-catégorie|…"].
 * Format compact VOLONTAIRE : 20 catégories lisibles d'un coup d'œil, et les ids
 * sont calculés (donc jamais dupliqués par copier-coller).
 */
const RAW = [
  ["phones", "Téléphones", "Smartphones|Téléphones simples|Coques et étuis|Chargeurs|Câbles|Écouteurs|Batteries externes|Supports et fixation|Pièces détachées"],
  ["electronics", "Électronique", "Télévisions|Audio et enceintes|Appareils photo|Consoles et jeux|Montres connectées|Drones|Connectique"],
  ["computers", "Informatique", "Ordinateurs portables|Ordinateurs de bureau|Tablettes|Écrans|Imprimantes|Stockage|Réseau|Accessoires"],
  ["womens-fashion", "Mode femmes", "Robes|Hauts et t-shirts|Pantalons et jeans|Jupes|Manteaux|Lingerie|Maillots de bain|Grandes tailles"],
  ["mens-fashion", "Mode hommes", "Chemises|T-shirts et polos|Pantalons et jeans|Costumes|Vestes et manteaux|Sous-vêtements|Tenues de sport"],
  ["shoes", "Chaussures", "Baskets|Talons|Chaussures plates|Bottes et bottines|Sandales|Chaussures enfants|Chaussons"],
  ["bags", "Sacs et bagages", "Sacs à main|Sacs à dos|Valises|Portefeuilles|Sacs de voyage|Sacs enfants"],
  ["beauty", "Beauté et cosmétiques", "Soins du visage|Soins du corps|Cheveux|Maquillage|Parfums|Ongles|Accessoires beauté"],
  ["health", "Santé", "Compléments|Appareils de santé|Hygiène et soins|Optique|Mobilité"],
  ["food", "Alimentation", "Épicerie sèche|Boissons|Snacks|Produits locaux|Alimentation bébé|Produits diététiques"],
  ["home", "Maison et meubles", "Salon|Chambre|Salle à manger|Décoration|Rangement|Luminaires|Textiles|Jardin"],
  ["kitchen", "Cuisine", "Ustensiles|Vaisselle|Rangement cuisine|Petit électroménager|Accessoires de cuisson"],
  ["appliances", "Électroménager", "Réfrigérateurs|Machines à laver|Climatisation|Ventilation|Aspirateurs|Fours et plaques"],
  ["baby", "Bébés et enfants", "Poussettes|Sièges auto|Vêtements bébé|Couches et soins|Jouets éveil|Mobilier enfant"],
  ["sports", "Sports et loisirs", "Fitness|Football|Course|Vélos|Natation|Camping|Pêche|Arts martiaux"],
  ["auto", "Automobile", "Pièces détachées|Accessoires auto|Pneus et jantes|Huiles et entretien|Audio auto|Outils auto"],
  ["tools", "Outils et bricolage", "Outillage à main|Électroportatif|Peinture|Plomberie|Électricité|Quincaillerie"],
  ["jewelry", "Bijoux et montres", "Colliers|Bagues|Bracelets|Boucles d'oreilles|Montres homme|Montres femme"],
  ["office", "Papeterie et bureau", "Cahiers et carnets|Stylos et écriture|Mobilier de bureau|Organisation|Fournitures scolaires"],
  ["pets", "Animaux", "Alimentation chien|Alimentation chat|Accessoires|Hygiène|Aquariophilie"],
];

/** Arbre prêt à l'emploi : ids calculés, aucune répétition possible. */
export const CATEGORY_TREE = RAW.map(([id, name, subcategories]) => ({
  id,
  name,
  image: null,
  subcategories: subcategories.split("|").map((label) => ({
    id: `${id}-${slugify(label)}`,
    name: label.trim(),
    image: null,
  })),
}));

/** Catégorie par id (null si inconnue). */
export function categoryById(id) {
  if (!id) return null;
  return CATEGORY_TREE.find((category) => category.id === id) ?? null;
}

/**
 * Sous-catégorie par id, avec sa catégorie parente.
 * Sert à filtrer l'écran de résultats sur un IDENTIFIANT (pas sur du texte).
 */
export function subcategoryById(id) {
  if (!id) return null;
  for (const category of CATEGORY_TREE) {
    const subcategory = category.subcategories.find((entry) => entry.id === id);
    if (subcategory) return { category, subcategory };
  }
  return null;
}

/**
 * CONTRÔLE D'INTÉGRITÉ : ids et noms uniques (catégories ET sous-catégories).
 * Retourne la liste des problèmes — vide quand tout va bien.
 */
export function categoryTreeProblems() {
  const problems = [];
  const categoryIds = new Set();
  const categoryNames = new Set();
  const subIds = new Set();
  const subNames = new Map();

  for (const category of CATEGORY_TREE) {
    if (categoryIds.has(category.id)) problems.push(`Catégorie en double : ${category.id}`);
    categoryIds.add(category.id);

    const name = category.name.toLowerCase();
    if (categoryNames.has(name)) problems.push(`Nom de catégorie en double : ${category.name}`);
    categoryNames.add(name);

    if (category.subcategories.length < 4) {
      problems.push(`Catégorie trop pauvre (moins de 4 sous-catégories) : ${category.name}`);
    }

    for (const sub of category.subcategories) {
      if (subIds.has(sub.id)) problems.push(`Sous-catégorie en double : ${sub.id}`);
      subIds.add(sub.id);

      const subName = sub.name.toLowerCase();
      const owner = subNames.get(subName);
      if (owner && owner !== category.id) {
        problems.push(`« ${sub.name} » apparaît dans ${owner} ET ${category.id}`);
      }
      subNames.set(subName, category.id);
    }
  }

  return problems;
}

/*
 * AVERTISSEMENT EN DÉVELOPPEMENT : un arbre incohérent (doublon d'id ou de nom)
 * est signalé immédiatement dans la console, sans bloquer l'application.
 */
if (process.env.NODE_ENV !== "production") {
  const problems = categoryTreeProblems();
  if (problems.length > 0) {
    console.warn(`[categoryTree] ${problems.length} problème(s) :\n- ${problems.join("\n- ")}`);
  }
}
