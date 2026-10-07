/**
 * IBXpress – IBX AI : report d'une fiche proposée dans le formulaire (PUR).
 *
 * Logique séparée de l'interface pour une raison simple : elle décide de ce qui
 * est ÉCRIT dans la fiche du vendeur. Elle doit donc être lisible et testée,
 * indépendamment de tout composant.
 *
 * RÈGLES
 *   * un champ absent (« Information non fournie ») n'est JAMAIS recopié ;
 *   * un champ déjà rempli par le vendeur n'est JAMAIS écrasé ;
 *   * la catégorie n'est acceptée que si elle fait partie de la liste officielle ;
 *   * le reste part en attributs (`{ key, value }`), relisibles et modifiables.
 */

import { SHOP_CATEGORY_OPTIONS } from "../products/categories";

/** Libellés lisibles des champs renvoyés par l'IA. */
export const LISTING_FIELD_LABELS: Record<string, string> = {
  titre: "Titre",
  categorie: "Catégorie",
  sousCategorie: "Sous-catégorie",
  marque: "Marque",
  modele: "Modèle",
  couleur: "Couleur",
  capacite: "Capacité",
  etat: "État",
  garantie: "Garantie",
  prix: "Prix",
  prixBarre: "Prix barré",
  poidsKg: "Poids (kg)",
  livraison: "Livraison",
  description: "Description",
  tags: "Tags",
  motsCles: "Mots-clés",
};

/** Valeur renvoyée quand l'information n'existe pas : ce n'est PAS une donnée. */
export const LISTING_MISSING_VALUE = "information non fournie";

/** Champs qui partent en attributs plutôt que dans un champ principal. */
const ATTRIBUTE_KEYS = [
  "marque",
  "modele",
  "couleur",
  "capacite",
  "etat",
  "garantie",
  "livraison",
  "tags",
  "motsCles",
] as const;

/** Le champ porte-t-il une vraie information ? */
export function isUsableListingValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const clean = value.trim();
  if (clean.length === 0) return false;
  return clean.toLowerCase() !== LISTING_MISSING_VALUE;
}

/**
 * Prix proposé → chiffres SEULS (ex. « 150 000 FCFA », « 150.000 » → "150000").
 * Renvoie "" si rien d'exploitable : on n'écrit jamais « NaN » dans un prix.
 */
export function parseListingPrice(value: unknown): string {
  if (!isUsableListingValue(value)) return "";
  const digits = String(value).replace(/[^\d]/g, "");
  if (digits.length === 0) return "";
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "";
}

/**
 * Poids proposé → kilogrammes (ex. « 174 g » → "0.174", « 0,174 » → "0.174").
 * Une valeur hors bornes raisonnables est REFUSÉE (jamais 174 kg pour un téléphone).
 */
export function parseListingWeightKg(value: unknown): string {
  if (!isUsableListingValue(value)) return "";
  const text = String(value).toLowerCase().replace(",", ".");
  const match = text.match(/\d+(?:\.\d+)?/);
  if (!match) return "";

  let number = Number(match[0]);
  if (!Number.isFinite(number) || number <= 0) return "";

  // « g » / « gram… » → grammes ; sinon un grand nombre sans unité est aussi en
  // grammes (« 174 » = 174 g, comme l'indique le vendeur).
  const isKilogram = /\bkg\b|kilo/.test(text);
  const isGram = !isKilogram && (/\bg\b|gram/.test(text) || number >= 20);
  if (isGram) number = number / 1000;

  if (number < 0.001 || number > 500) return "";
  return String(Number(number.toFixed(3)));
}

/** Convertit les attributs d'un enregistrement (`{ "Marque": "Apple" }`) en paires. */
export function attributesToPairs(attributes: unknown): { key: string; value: string }[] {
  if (Array.isArray(attributes)) {
    return attributes
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item) => ({ key: String(item.key ?? ""), value: String(item.value ?? "") }))
      .filter((item) => item.key.length > 0);
  }

  if (typeof attributes === "object" && attributes !== null) {
    return Object.entries(attributes as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: String(value ?? ""),
    }));
  }

  return [];
}

/** Convertit des paires en enregistrement (forme attendue par certaines API). */
export function pairsToAttributes(pairs: unknown): Record<string, string> {
  if (!Array.isArray(pairs)) {
    return typeof pairs === "object" && pairs !== null
      ? Object.fromEntries(
          Object.entries(pairs as Record<string, unknown>).map(([key, value]) => [key, String(value ?? "")]),
        )
      : {};
  }

  const record: Record<string, string> = {};
  for (const item of pairs) {
    if (typeof item !== "object" || item === null) continue;
    const pair = item as { key?: unknown; value?: unknown };
    const key = String(pair.key ?? "").trim();
    if (key.length === 0) continue;
    record[key] = String(pair.value ?? "");
  }
  return record;
}

export interface ListingApplyResult {
  form: Record<string, unknown>;
  /** Ce qui a réellement été écrit dans le formulaire. */
  applied: string[];
  /** Ce qui a été laissé de côté, parce que déjà saisi par le vendeur. */
  skipped: string[];
}

/**
 * Reporte les champs proposés dans le formulaire.
 *
 * @param form   formulaire courant (jamais modifié : un nouvel objet est rendu)
 * @param fields champs proposés par l'IA
 */
export function applyListingFields(
  form: Record<string, unknown>,
  fields: Record<string, unknown> | null | undefined,
): ListingApplyResult {
  const next: Record<string, unknown> = { ...form };
  const applied: string[] = [];
  const skipped: string[] = [];

  const label = (key: string) => LISTING_FIELD_LABELS[key] ?? key;
  const value = (key: string) =>
    isUsableListingValue(fields?.[key]) ? String(fields?.[key]).trim() : "";

  /** Champ texte simple : remplit seulement s'il est vide. */
  const fillText = (key: string, field: string) => {
    const item = value(key);
    if (!item) return;
    if (String(form[field] ?? "").trim().length === 0) {
      next[field] = item;
      applied.push(label(key));
    } else {
      skipped.push(label(key));
    }
  };

  fillText("titre", "title");
  fillText("description", "description");
  fillText("sousCategorie", "subcategory");

  /**
   * Champs NUMÉRIQUES (prix, prix barré, poids).
   *
   * Le formulaire attend une chaîne chiffrée : on ne recopie donc jamais le texte
   * du modèle tel quel (« 150 000 FCFA »). On normalise, et si la valeur n'est pas
   * exploitable, on ne remplit RIEN (plutôt qu'un prix faux).
   */
  const fillNumber = (
    key: string,
    field: string,
    parse: (input: unknown) => string,
  ) => {
    const raw = value(key);
    if (!raw) return;
    const parsed = parse(raw);
    if (!parsed) return;

    if (String(form[field] ?? "").trim().length === 0) {
      next[field] = parsed;
      applied.push(label(key));
    } else {
      skipped.push(label(key));
    }
  };

  fillNumber("prix", "price", parseListingPrice);
  fillNumber("prixBarre", "oldPrice", parseListingPrice);
  fillNumber("poidsKg", "weightKg", parseListingWeightKg);

  // La catégorie n'est acceptée que si elle existe dans la liste officielle : une
  // valeur libre casserait les filtres du catalogue.
  const category = value("categorie");
  if (category) {
    const match = SHOP_CATEGORY_OPTIONS.find(
      (option) =>
        option.value.toLowerCase() === category.toLowerCase() ||
        option.label.toLowerCase() === category.toLowerCase(),
    );
    if (match && String(form.category ?? "").trim().length === 0) {
      next.category = match.value;
      applied.push(label("categorie"));
    } else if (match) {
      skipped.push(label("categorie"));
    }
  }

  const existing = Array.isArray(form.attributes) ? (form.attributes as Record<string, unknown>[]) : [];
  const attributes = [...existing];
  for (const key of ATTRIBUTE_KEYS) {
    const item = value(key);
    if (!item) continue;

    const already = attributes.some(
      (attribute) => String(attribute?.key ?? "").toLowerCase() === label(key).toLowerCase(),
    );
    if (already) {
      skipped.push(label(key));
      continue;
    }

    attributes.push({ key: label(key), value: item });
    applied.push(label(key));
  }
  next.attributes = attributes;

  return { form: next, applied, skipped };
}
