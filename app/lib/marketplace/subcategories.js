/**
 * IBXpress – SOUS-CATÉGORIES par rayon (web).
 *
 * Miroir de `IBXpressMobile/src/data/subcategories.ts` : les deux plateformes
 * affichent les mêmes sous-rayons. Liste de départ, extensible sans toucher aux
 * pages : envoyer les vraies listes = remplacer cet objet.
 */

export const SUBCATEGORIES = {
  Electronics: [
    { label: "Téléphones", keyword: "phone" },
    { label: "Tablettes", keyword: "tablet" },
    { label: "Ordinateurs", keyword: "pc" },
    { label: "Accessoires", keyword: "accessoire" },
    { label: "Audio", keyword: "audio" },
    { label: "Montres connectées", keyword: "montre" },
  ],
  "Phones & Accessories": [
    { label: "Smartphones", keyword: "phone" },
    { label: "Chargeurs", keyword: "charg" },
    { label: "Coques", keyword: "coque" },
    { label: "Écouteurs", keyword: "ecouteur" },
    { label: "Câbles", keyword: "cable" },
    { label: "Montres", keyword: "montre" },
  ],
  "Home & Furniture": [
    { label: "Salon", keyword: "salon" },
    { label: "Chambre", keyword: "chambre" },
    { label: "Cuisine", keyword: "cuisine" },
    { label: "Décoration", keyword: "deco" },
    { label: "Rangement", keyword: "rangement" },
    { label: "Luminaires", keyword: "lampe" },
  ],
  Fashion: [
    { label: "Homme", keyword: "homme" },
    { label: "Femme", keyword: "femme" },
    { label: "Chaussures", keyword: "chaussure" },
    { label: "Sacs", keyword: "sac" },
    { label: "Montres", keyword: "montre" },
    { label: "Accessoires", keyword: "accessoire" },
  ],
  "Beauty & Health": [
    { label: "Soins visage", keyword: "visage" },
    { label: "Soins corps", keyword: "corps" },
    { label: "Parfums", keyword: "parfum" },
    { label: "Maquillage", keyword: "maquillage" },
    { label: "Cheveux", keyword: "cheveux" },
    { label: "Hygiène", keyword: "hygiene" },
  ],
  Cosmetics: [
    { label: "Soins visage", keyword: "visage" },
    { label: "Parfums", keyword: "parfum" },
    { label: "Maquillage", keyword: "maquillage" },
    { label: "Cheveux", keyword: "cheveux" },
    { label: "Ongles", keyword: "ongle" },
    { label: "Coffrets", keyword: "coffret" },
  ],
  Sports: [
    { label: "Fitness", keyword: "fitness" },
    { label: "Football", keyword: "football" },
    { label: "Course", keyword: "course" },
    { label: "Vélos", keyword: "velo" },
    { label: "Natation", keyword: "natation" },
    { label: "Plein air", keyword: "camping" },
  ],
  Accessories: [
    { label: "Montres", keyword: "montre" },
    { label: "Sacs", keyword: "sac" },
    { label: "Bijoux", keyword: "bijou" },
    { label: "Lunettes", keyword: "lunette" },
    { label: "Ceintures", keyword: "ceinture" },
    { label: "Portefeuilles", keyword: "portefeuille" },
  ],
};

/** Sous-catégories d'un rayon (tableau vide si le rayon n'est pas décrit). */
export function subcategoriesOf(value) {
  if (!value) return [];
  return SUBCATEGORIES[value] ?? [];
}

export default SUBCATEGORIES;
