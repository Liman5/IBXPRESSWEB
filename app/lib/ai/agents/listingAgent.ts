/**
 * IBXpress – Agent FICHE PRODUIT (SERVEUR UNIQUEMENT).
 *
 * LE VENDEUR RESTE MAÎTRE
 *   L'IA prépare une fiche *proposée* : titre, catégorie, attributs, description,
 *   tags. Le vendeur la relit, corrige, puis valide. Rien n'est publié par l'IA.
 *
 * L'IA N'INVENTE RIEN
 *   Un champ absent de la demande (garantie, modèle, capacité…) devient
 *   « Information non fournie » — jamais « Garantie : 12 mois ». Les champs
 *   proposés en trop par le modèle sont ÉCARTÉS, et cela est signalé.
 */

import { AI_MISSING_INFO, AI_TASKS, type AiStatus, type AiSurface } from "../constants";
import { runAiTask } from "../facade";
import { fieldOrMissing, parseJsonObject, sanitizeModelText } from "../promptGuards";
import type { AiServiceClient } from "../types";

/**
 * Liste FERMÉE des champs d'une fiche. Le modèle ne peut pas en ajouter :
 * une fiche produit se remplit sur des champs connus, sinon les filtres et la
 * recherche ne sauraient plus quoi interroger.
 */
export const LISTING_FIELDS = [
  "titre",
  "categorie",
  "sousCategorie",
  "marque",
  "modele",
  "couleur",
  "capacite",
  "etat",
  "garantie",
  "prix",
  "prixBarre",
  "poidsKg",
  "livraison",
  "description",
  "tags",
  "motsCles",
] as const;

export type ListingField = (typeof LISTING_FIELDS)[number];

/**
 * Champs que l'IA peut ESTIMER et qu'elle doit annoncer comme tels.
 *
 * Une estimation n'est pas une invention : c'est une valeur de marché plausible
 * (prix de référence, poids standard du modèle), présentée À PART pour que le
 * vendeur sache exactement ce qui vient de lui et ce qui vient de l'IA.
 */
export const LISTING_ESTIMATED_FIELDS: readonly ListingField[] = ["prixBarre", "poidsKg"];

export interface ListingDraft {
  /** Uniquement les champs connus, chacun rempli ou « Information non fournie ». */
  fields: Record<string, string>;
  /** Champs que le vendeur doit compléter lui-même (l'IA ne les connaît pas). */
  missing: string[];
  /** Champs proposés par le modèle mais hors du format IBXpress : écartés. */
  dropped: string[];
  /** Champs issus d'une ESTIMATION de marché (jamais d'une donnée du vendeur). */
  estimations: string[];
}

export interface ListingResult {
  ok: boolean;
  status: AiStatus;
  reason: string;
  draft: ListingDraft | null;
  provider: string | null;
  model: string | null;
  costUsd: number | null;
}

/**
 * Consigne système : se comporter comme un RÉDACTEUR DE FICHES PRODUIT expérimenté,
 * sans jamais mentir sur le produit.
 *
 * La distinction est essentielle et c'est elle qui manquait :
 *   * une CARACTÉRISTIQUE du produit qu'on ignore reste « information non fournie » ;
 *   * une VALEUR DE MARCHÉ (prix de référence, poids standard du modèle) peut être
 *     ESTIMÉE — et le vendeur la voit annoncée comme estimation.
 */
export function listingSystemPrompt(): string {
  return [
    "Tu es rédacteur de fiches produit pour la marketplace IBXpress (Afrique de l'Ouest, prix en FCFA).",
    "Tu écris comme un vendeur professionnel expérimenté : précis, sobre, crédible, jamais publicitaire.",
    "Réponds UNIQUEMENT par un objet JSON, sans texte autour, avec EXACTEMENT ces clés :",
    `{${LISTING_FIELDS.map((field) => `"${field}"`).join(",")}}`,
    "",
    "=== RÈGLE ABSOLUE : ne jamais mentir sur le produit ===",
    "- n'invente AUCUNE information : une caractéristique ABSENTE de la demande (garantie, capacité,",
    "  modèle, batterie, état…) reste null ;",
    "- jamais de promesse (« le meilleur », « garanti 12 mois ») si ce n'est pas écrit par le vendeur ;",
    "- préfère « non précisé » plutôt que de deviner : « information non fournie » est le seul aveu acceptable.",
    "",
    "=== CE QUE TU PEUX ESTIMER (et signaler comme estimation) ===",
    "- `prixBarre` : si le vendeur donne un PRIX mais pas de prix barré, propose un prix de référence",
    "  PLAUSIBLE du marché, arrondi (généralement 15 à 35 % au-dessus du prix). Si tu n'as aucune idée",
    "  du marché de ce produit, mets null. Ne descends JAMAIS sous le prix de vente.",
    "- `poidsKg` : si tu connais le poids standard de ce modèle précis (ex. iPhone 13 ≈ 174 g = \"0.174\"),",
    "  donne-le en KILOGRAMMES avec un point décimal. Sinon null. Reste crédible : jamais fantaisiste.",
    "",
    "=== PRIX ===",
    "- `prix` : prix de vente annoncé, en CHIFFRES SEULS (ex. \"150000\"). « 150 000 », « 150.000 »,",
    "  « 150000 FCFA », « 150 mille » → 150000. Si aucun prix n'est donné, null.",
    "- `prixBarre` : prix barré annoncé, en chiffres seuls ; sinon applique la règle d'estimation.",
    "",
    "=== AUTRES CHAMPS ===",
    "- `titre` : court, précis, avec marque + modèle + attribut clé (max ~70 caractères).",
    "- `categorie` / `sousCategorie` : au plus proche du produit.",
    "- `etat` : « neuf », « comme neuf », « très bon état », « utilisé, bon état »…",
    "- `livraison` : ce qui est annoncé (« livraison nationale », « retrait sur place », « gratuite »…), sinon null.",
    "- `tags` et `motsCles` : tableaux de 3 à 8 mots simples, sans doublon.",
    "",
    "=== DESCRIPTION (c'est la vitrine du vendeur) ===",
    "- écris une VRAIE description de vente, professionnelle et utile à l'acheteur, en 3 à 5 phrases :",
    "  1) une phrase d'accroche : ce que c'est et pour qui ;",
    "  2) une ou deux phrases de caractéristiques RÉELLES (état, couleur, capacité, batterie si connues) ;",
    "  3) une phrase sur la livraison et la garantie SI elles sont annoncées ;",
    "- ton neutre et vérifiable ; ponctuation soignée ; aucun emoji ; aucun superlatif creux ;",
    "- n'invente aucun détail : utilise « non précisé » quand l'information manque.",
  ].join("\n");
}

/** Demande adressée au modèle : le texte du vendeur, tel quel. */
export function buildListingUserPrompt(text: string): string {
  return `Description saisie par le vendeur :\n${String(text ?? "").trim()}`;
}

/** Tableau de mots → texte lisible ; le reste est laissé au garde-fou. */
function toFieldValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const words = value.filter((item): item is string => typeof item === "string").map((item) => item.trim());
    const unique = [...new Set(words.filter((word) => word.length > 0))];
    return unique.join(", ");
  }
  return value;
}

/**
 * Projette la réponse du modèle sur les champs CONNUS (PUR, testable).
 *
 * C'est ici que se joue la promesse : un champ absent devient explicitement
 * « Information non fournie », et ce qui n'est pas au format IBXpress est écarté.
 */
export function projectListingDraft(raw: unknown): ListingDraft {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

  const fields: Record<string, string> = {};
  const missing: string[] = [];

  for (const field of LISTING_FIELDS) {
    const value = fieldOrMissing(toFieldValue(source[field]));
    fields[field] = value;
    if (value === AI_MISSING_INFO || value.trim().length === 0) missing.push(field);
  }

  const dropped = Object.keys(source).filter(
    (key) => !(LISTING_FIELDS as readonly string[]).includes(key),
  );

  // Les estimations sont annoncées À PART : le vendeur doit savoir que le prix
  // barré ou le poids viennent du MARCHÉ, pas de lui.
  const estimations = LISTING_ESTIMATED_FIELDS.filter(
    (field) => !missing.includes(field) && fields[field]?.trim().length > 0,
  );

  return { fields, missing, dropped, estimations };
}

/**
 * Prépare une fiche proposée à partir du texte du vendeur.
 *
 * Aucune écriture en base : la fiche n'existe qu'en mémoire jusqu'à validation.
 */
export async function draftListing(input: {
  supabase: AiServiceClient;
  text: string;
  userId?: string | null;
  surface?: AiSurface;
}): Promise<ListingResult> {
  const text = sanitizeModelText(input.text, 4_000) ?? "";
  const base = {
    ok: false,
    draft: null,
    provider: null,
    model: null,
    costUsd: null as number | null,
  };

  const result = await runAiTask({
    task: AI_TASKS.LISTING,
    text: buildListingUserPrompt(text),
    system: listingSystemPrompt(),
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
    maxOutputTokens: 1400,
  });

  if (!result.ok || !result.text) {
    return {
      ...base,
      status: result.status,
      reason: result.reason,
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  const parsed = parseJsonObject(result.text);
  if (!parsed.ok) {
    return {
      ...base,
      status: result.status,
      reason: `Fiche illisible renvoyée par le modèle (${parsed.reason}). Aucun champ n'a été retenu.`,
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  return {
    ok: true,
    status: result.status,
    reason:
      `Fiche proposée : ${LISTING_FIELDS.length - projectListingDraft(parsed.value).missing.length} champ(s) `
        + "renseigné(s). Vérifiez et corrigez avant publication.",
    draft: projectListingDraft(parsed.value),
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
  };
}
