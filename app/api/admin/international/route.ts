/**
 * IBXpress – Administration : SCÈNE de la page INTERNATIONALE.
 *
 * GET   /api/admin/international   → { gradient, draft, published }
 * PATCH /api/admin/international   { gradient?, scene?, publish? }
 *
 *   · `scene`   : enregistre le BROUILLON (invisible pour les utilisateurs) ;
 *   · `publish` : copie le brouillon dans la version PUBLIÉE.
 *
 * Une scène = { layers: [...], strips: [...] } :
 *   layers : stickers, textes et boutons placés LIBREMENT dans le dégradé ;
 *            positions en POURCENTAGE → rendu identique sur mobile et sur web ;
 *   strips : les petites vignettes qui défilent en bas du dégradé.
 *
 * Aucune image ne transite ici : le navigateur dépose le fichier dans le
 * stockage et n'envoie que son URL.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const ROW_ID = "international";
const HEX = /^#[0-9a-f]{6}$/i;
const TYPES = new Set(["image", "text", "badge"]);
const WEIGHTS = new Set(["600", "700", "800", "900"]);
const ANIMS = new Set(["none", "fadeIn", "fadeUp", "float"]);
const ALIGNS = new Set(["left", "center", "right"]);

type DbRow = Record<string, unknown>;
type Json = Record<string, unknown>;

const color = (value: unknown, fallback: string): string =>
  typeof value === "string" && HEX.test(value.trim()) ? value.trim().toLowerCase() : fallback;

const num = (value: unknown, fallback: number, min: number, max: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

const str = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/**
 * Une image n'est acceptée que si c'est une URL ABSOLUE (http/https) ou une data
 * URL d'image. Toute autre valeur (chemin relatif, chaîne vide, ancienne valeur
 * cassée) est ignorée : c'est ce qui provoquait `net::ERR_INVALID_URL`.
 */
function imageUrl(value: unknown): string | null {
  const raw = str(value, 2000);
  if (!raw) return null;
  if (/^https?:\/\/[^\s]+$/i.test(raw)) return raw;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(raw)) return raw;
  return null;
}

/** Nettoie un calque : bornes strictes, jamais de HTML. */
function cleanLayer(value: unknown, index: number): Json | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as DbRow;
  const type = str(raw.type, 10);
  if (!TYPES.has(type)) return null;

  const weight = str(raw.weight, 3);
  const animation = str(raw.animation, 8);
  const align = str(raw.align, 6);

  return {
    id: str(raw.id, 40) || `l${index + 1}`,
    type,
    x: num(raw.x, 10, -50, 120),
    y: num(raw.y, 10, -50, 120),
    w: num(raw.w, 40, 2, 200),
    rot: num(raw.rot, 0, -180, 180),
    opacity: num(raw.opacity, 1, 0.05, 1),
    z: num(raw.z, index + 1, 1, 99),
    image: imageUrl(raw.image),
    text: str(raw.text, 120),
    size: num(raw.size, 18, 8, 64),
    weight: WEIGHTS.has(weight) ? weight : "800",
    color: color(raw.color, "#111827"),
    align: ALIGNS.has(align) ? align : "left",
    bg: color(raw.bg, "#f97316"),
    shadow: Boolean(raw.shadow),
    animation: ANIMS.has(animation) ? animation : "none",
    link: str(raw.link, 300) || null,
  };
}

function cleanScene(value: unknown): Json {
  const raw = (value ?? {}) as DbRow;

  const layers = Array.isArray(raw.layers)
    ? raw.layers
        .map((entry, index) => cleanLayer(entry, index))
        .filter((entry): entry is Json => entry !== null)
        .slice(0, 24)
    : [];

  const strips = Array.isArray(raw.strips)
    ? (raw.strips
        .map((entry, index) => {
          const row = (entry ?? {}) as DbRow;
          const title = str(row.title, 60);
          const image = imageUrl(row.image);
          /* Une vignette SANS NOM reste valable si elle a une image :
             supprimer le nom ne doit jamais supprimer la vignette. */
          if (["smxekv5aj","smxhqqebv","smxhqrpp8"].includes(String(row.id))) return null;
          if (!title && !image) return null;
          return {
            id: str(row.id, 40) || `s${index + 1}`,
            title,
            kind:str(row.kind,24),enabled:row.enabled!==false,manual:row.manual===true,
            starts:str(row.starts,32),ends:str(row.ends,32),autoScroll:row.autoScroll!==false,animate:row.animate!==false,
            productIds:Array.isArray(row.productIds)?row.productIds.slice(0,200).map(id=>str(id,100).trim()).filter(Boolean):[],
            subtitle: str(row.subtitle, 90) || null,
            image,
            tone: color(row.tone, "#f97316"),
            border: color(row.border, "#ffffff"),
            showName: row.showName !== false,
            showCta: row.showCta !== false,
            link: str(row.link, 300) || null,
            cta: str(row.cta, 30) || null,
          };
        })
        .filter((entry) => entry !== null)
        .slice(0, 32) as Json[])
    : [];

  /* CARTES PRODUITS : soit automatiques (promotions du catalogue), soit
     épinglées à la main depuis l'administration. */
  const cardsSource = str(raw.cardsSource, 10) === "manual" ? "manual" : "auto";
  const cards = Array.isArray(raw.cards)
    ? (raw.cards
        .map((entry, index) => {
          const row = (entry ?? {}) as DbRow;
          const productId = str(row.productId, 60);
          const name = str(row.name, 80);
          if (!productId || !name) return null;
          return {
            id: str(row.id, 40) || `c${index + 1}`,
            productId,
            name,
            price: num(row.price, 0, 0, 999999999),
            originalPrice: num(row.originalPrice, 0, 0, 999999999),
            image: imageUrl(row.image),
            border: color(row.border, "#ffffff"),
          };
        })
        .filter((entry) => entry !== null)
        .slice(0, 12) as Json[])
    : [];

  const displayRaw = str(raw.display, 10);
  const display = ["above", "replace", "after"].includes(displayRaw) ? displayRaw : "replace";

  return { layers, strips, display, cardsSource, cards, demoCards: raw.demoCards === true };
}

function mapTheme(row: DbRow | null) {
  return {
    gradient: [
      typeof row?.gradient_start === "string" ? row.gradient_start : "#f7c7c7",
      typeof row?.gradient_middle === "string" ? row.gradient_middle : "#fbdddd",
      typeof row?.gradient_end === "string" ? row.gradient_end : "#ffffff",
    ],
    draft: (row?.draft as Json | null) ?? { layers: [], strips: [], display: "replace" },
    published: (row?.published as Json | null) ?? { layers: [], strips: [], display: "replace" },
    /* Historique : du plus récent au plus ancien. */
    drafts: Array.isArray(row?.drafts) ? (row.drafts as Json[]) : [],
  };
}

async function readRow(): Promise<DbRow | null> {
  const { data } = await createServiceClient()
    .from("international_settings")
    .select("*")
    .eq("id", ROW_ID)
    .maybeSingle();
  return (data as DbRow | null) ?? null;
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const row = await readRow();
    if (!row) {
      await createServiceClient().from("international_settings").insert({ id: ROW_ID });
    }
    return jsonOk({ theme: mapTheme(row) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);
    const current = await readRow();
    /* La ligne unique peut manquer (migrations appliquées après coup) : on la crée. */
    if (!current) {
      await createServiceClient().from("international_settings").insert({ id: ROW_ID });
    }

    const update: Json = {};

    if (Array.isArray(payload.gradient)) {
      const colors = payload.gradient.map((entry) => color(entry, ""));
      if (colors.length !== 3 || colors.some((entry) => entry === "")) {
        return jsonError(400, "Trois couleurs #RRGGBB sont requises.");
      }
      update.gradient_start = colors[0];
      update.gradient_middle = colors[1];
      update.gradient_end = colors[2];
    }

    /* BROUILLON : enregistré sans être visible par les applications. */
    if (payload.scene !== undefined) update.draft = cleanScene(payload.scene);

    /* HISTORIQUE : « Enregistrer le brouillon » ajoute une version datée. */
    if (payload.pushDraft === true) {
      const entry = {
        at: new Date().toISOString(),
        scene: update.draft ?? cleanScene(current?.draft),
      };
      const previous = Array.isArray(current?.drafts) ? (current.drafts as Json[]) : [];
      update.drafts = [entry, ...previous].slice(0, 10);
    }

    /* SUPPRIMER UNE VERSION de l'historique. */
    if (typeof payload.removeDraftAt === "number") {
      const previous = Array.isArray(current?.drafts) ? (current.drafts as Json[]) : [];
      update.drafts = previous.filter((_entry, index) => index !== payload.removeDraftAt);
    }

    /* PUBLIER UNE VERSION CHOISIE dans l'historique. */
    if (payload.publishScene !== undefined) {
      update.published = cleanScene(payload.publishScene);
    }

    /* PUBLICATION : le brouillon devient la version servie. */
    if (payload.publish === true) update.published = update.draft ?? cleanScene(current?.draft);

    if (Object.keys(update).length === 0) return jsonError(400, "Aucun changement fourni.");

    const { error } = await createServiceClient()
      .from("international_settings")
      .update(update)
      .eq("id", ROW_ID);
    if (error) return jsonError(400, `Enregistrement impossible : ${error.message}`);

    return jsonOk({ theme: mapTheme(await readRow()) });
  } catch (error) {
    return handleApiError(error);
  }
}
