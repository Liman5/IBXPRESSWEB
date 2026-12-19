import { HttpError } from "../http";

export const operatorLabels = {
  name: "Dénomination sociale",
  address: "Adresse officielle",
  rccm: "RCCM",
  ifu: "IFU",
  contact: "Contact pour les réclamations",
  authorizations: "Autorisations et champ d’activité",
};
export const audiences = [
  "all",
  "buyer",
  "seller",
  "driver",
  "carrier",
  "staff",
];
export const features = [
  "all",
  "registration",
  "order",
  "delivery",
  "payment",
  "wallet",
  "withdrawal",
  "kyc",
  "dispute",
  "chat",
  "live",
  "ads",
  "ai",
];
export type LegalDraft = {
  slug: string;
  title: string;
  category: string;
  summary: string;
  body: string;
  audience: string[];
  features: string[];
  acceptance: boolean;
};
export type LegalVersion = LegalDraft & {
  id: string;
  version: number;
  revision: number;
  status: string;
  published_at: string | null;
  effective_at: string | null;
  fingerprint: string;
  operator: Record<string, string>;
  accepted_at?: string;
  count?: number;
};
export const slugPattern = /^[a-z][a-z0-9-]{1,63}$/;
export const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export function sections(body: string) {
  let number = 0;
  return body
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const chapter = line.startsWith("# "),
        article = line.startsWith("## ");
      return {
        chapter,
        article,
        number: article ? ++number : number,
        text: line.replace(/^#{1,2} /, ""),
      };
    });
}
function field(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e]/.test(value)
  )
    throw new HttpError(400, "Texte absent, trop long ou balisage interdit.");
  return value.trim();
}
function selection(value: unknown, allowed: string[]) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.some((item) => !allowed.includes(item)) ||
    value.length > allowed.length ||
    (value.includes("all") && value.length > 1)
  )
    throw new HttpError(400, "Ciblage invalide.");
  return [...new Set<string>(value)];
}
export function legalDraft(input: Record<string, unknown>): LegalDraft {
  const slug = field(input.slug, 64),
    body = field(input.body, 80000).replace(/\r\n/g, "\n");
  if (!slugPattern.test(slug) || typeof input.acceptance !== "boolean")
    throw new HttpError(400, "Identifiant ou type incorrect.");
  const lines = sections(body);
  if (
    !lines[0]?.chapter ||
    lines.some(
      (l, i) =>
        !l.text.trim() ||
        (l.chapter && !lines[i + 1]?.article) ||
        (l.article &&
          (!lines[i + 1] || lines[i + 1].chapter || lines[i + 1].article)),
    )
  )
    throw new HttpError(
      400,
      "Chaque chapitre (#) doit contenir un article (##) suivi de son texte.",
    );
  return {
    slug,
    body,
    title: field(input.title, 160),
    category: field(input.category, 60),
    summary: field(input.summary, 1200),
    audience: selection(input.audience, audiences),
    features: selection(input.features, features),
    acceptance: input.acceptance,
  };
}
export function operator(input: unknown) {
  if (!input || typeof input !== "object")
    throw new HttpError(400, "Identité manquante.");
  return Object.fromEntries(
    Object.keys(operatorLabels).map((k) => [
      k,
      field((input as Record<string, unknown>)[k], 400),
    ]),
  );
}
export function legalAction(input: Record<string, unknown>) {
  const action = field(input.action, 16);
  if (
    ![
      "create",
      "edit",
      "submit",
      "approve",
      "reject",
      "publish",
      "archive",
      "operator",
      "accept",
    ].includes(action)
  )
    throw new HttpError(400, "Opération inconnue.");
  if (
    action !== "operator" &&
    action !== "create" &&
    !uuidPattern.test(field(input.id, 36))
  )
    throw new HttpError(400, "Version incorrecte.");
  if (action === "accept") {
    if (
      input.confirm !== true ||
      !/^[a-f0-9]{64}$/.test(field(input.hash, 64)) ||
      ![
        "web",
        "mobile",
        "checkout",
        "mission",
        "registration",
        "wallet",
        "withdrawal",
        "order",
        "payment",
        "delivery",
        "dispute",
        "kyc",
        "ads",
        "chat",
        "live",
        "ai",
      ].includes(field(input.context, 12))
    )
      throw new HttpError(400, "Confirmation explicite requise.");
    return {
      action,
      data: { id: input.id, hash: input.hash, context: input.context },
    };
  }
  if (
    action !== "create" &&
    (!Number.isSafeInteger(input.revision) || Number(input.revision) < 0)
  )
    throw new HttpError(400, "Révision incorrecte.");
  const data: Record<string, unknown> = {
    id: input.id,
    revision: input.revision,
  };
  if (action === "operator") data.details = operator(input.details);
  if (action === "create" || action === "edit")
    Object.assign(data, legalDraft(input));
  if (action === "approve") data.reference = field(input.reference, 150);
  if (action === "publish" && input.effective) {
    const date = new Date(field(input.effective, 40));
    if (!(date.getTime() > Date.now()))
      throw new HttpError(400, "La date doit être future.");
    data.effective = date.toISOString();
  }
  return { action, data };
}
