"use client";

/**
 * VISUEL DÉMONSTRATIF DES TYPES DE SECTION.
 *
 * Personne ne peut deviner, à partir d'un simple nom, à quoi ressemblera une
 * section. On montre donc une MAQUETTE (mini plan) de chaque type : la disposition
 * réelle des blocs, telle qu'elle apparaît dans la page.
 *
 * Ce ne sont pas des images : les blocs sont dessinés en HTML/CSS, donc le
 * visuel ne peut pas se périmer ni ajouter une requête réseau.
 */

const BOX = "rounded bg-gray-300";
const SOFT = "rounded bg-orange-200";
const TITLE = "h-1.5 w-1/3 rounded bg-gray-400";

/** Miniature du rendu d'un type de section. */
export function SectionSketch({ kind }) {
  switch (kind) {
    /* 1 grande (carrousel) + 1 moyenne + 2 petites — la composition vedette. */
    case "hero":
      return (
        <div className="grid grid-cols-3 grid-rows-2 gap-1 h-16">
          <div className={`col-span-2 row-span-2 ${SOFT}`} />
          <div className={BOX} />
          <div className={BOX} />
        </div>
      );

    /* Un bandeau pleine largeur, rien d'autre. */
    case "banner":
      return (
        <div className="flex flex-col gap-1 h-16 justify-center">
          <div className={`h-9 w-full ${SOFT}`} />
        </div>
      );

    /* Bandeau + une rangée de produits : le bloc mixte. */
    case "promo":
      return (
        <div className="flex flex-col gap-1 h-16">
          <div className={`h-7 w-full ${SOFT}`} />
          <div className="grid grid-cols-4 gap-1 flex-1">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className={BOX} />
            ))}
          </div>
        </div>
      );

    /* Rangée de produits avec un compte à rebours dans le titre. */
    case "deals":
      return (
        <div className="flex flex-col gap-1 h-16">
          <div className="flex items-center gap-1">
            <span className={TITLE} />
            <span className="h-1.5 w-4 rounded bg-orange-400" />
          </div>
          <div className="grid grid-cols-4 gap-1 flex-1">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className={BOX} />
            ))}
          </div>
        </div>
      );

    /* Grille de produits sur plusieurs colonnes. */
    case "products":
      return (
        <div className="flex flex-col gap-1 h-16">
          <span className={TITLE} />
          <div className="grid grid-cols-4 grid-rows-2 gap-1 flex-1">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
              <div key={index} className={BOX} />
            ))}
          </div>
        </div>
      );

    /* Tuiles de catégories : grandes images carrées avec le nom dessus. */
    case "categories":
      return (
        <div className="flex flex-col gap-1 h-16">
          <span className={TITLE} />
          <div className="grid grid-cols-4 gap-1 flex-1">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className={`relative ${BOX} overflow-hidden`}>
                <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gray-500" />
              </div>
            ))}
          </div>
        </div>
      );

    /* Boutiques : deux grandes cartes côte à côte. */
    case "shops":
      return (
        <div className="flex flex-col gap-1 h-16">
          <span className={TITLE} />
          <div className="grid grid-cols-2 gap-1 flex-1">
            {[0, 1].map((index) => (
              <div key={index} className="flex gap-1 rounded bg-gray-300 p-1">
                <span className="w-3 rounded bg-gray-400" />
                <span className="flex-1 flex flex-col gap-1 justify-center">
                  <span className="h-1 w-2/3 rounded bg-gray-400" />
                  <span className="h-1 w-1/2 rounded bg-gray-400" />
                </span>
              </div>
            ))}
          </div>
        </div>
      );

    /* Rayons par catégorie : plusieurs groupes titre + rangée. */
    case "category_rows":
      return (
        <div className="flex flex-col gap-1.5 h-16 justify-center">
          {[0, 1].map((group) => (
            <div key={group} className="flex flex-col gap-1">
              <span className={TITLE} />
              <div className="grid grid-cols-4 gap-1">
                {[0, 1, 2, 3].map((index) => (
                  <div key={index} className={`h-3 ${BOX}`} />
                ))}
              </div>
            </div>
          ))}
        </div>
      );

    default:
      return <div className="h-16 rounded bg-gray-100" />;
  }
}

/** Une phrase pour dire à quoi sert le type (affichée sous la maquette). */
export const SECTION_KIND_HINTS = {
  hero: "Une grande bannière + une moyenne + deux petites. Sur téléphone : grand carrousel + fiche produit carrée.",
  banner: "Un seul bandeau pleine largeur, lu dans un emplacement de la régie.",
  promo: "Un bandeau, puis une rangée de produits en promotion réelle.",
  deals: "Une rangée de promotions avec un compte à rebours affiché dans le titre.",
  products: "Une grille ou une rangée de produits, selon la source choisie.",
  categories: "Les catégories en cartes photo (nom lisible sur l'image).",
  shops: "Les boutiques vendeurs en cartes.",
  category_rows: "Plusieurs rayons : un titre de catégorie puis sa rangée de produits.",
};

export default SectionSketch;
