/**
 * IBXpress – Administration : apparence de la page INTERNATIONALE.
 *
 * GET   /api/admin/international
 *   → { theme: { gradient: [3 couleurs], hero, strips } }
 * PATCH /api/admin/international
 *   { gradient?: [c1, c2, c3], hero?: {...} | null, strips?: [...] }
 *
 * La lecture PUBLIQUE se fait directement depuis la table (RLS `SELECT TRUE`) :
 * l'application mobile n'a pas besoin de jeton pour afficher le thème.
 *
 * Aucune image n'est envoyée ici : le visuel est d'abord déposé dans le stockage
 * par le navigateur, puis son URL est enregistrée.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const ROW_ID = "international";
const HEX = /^#[0-9a-f]{6}$/i;

type DbRow = Record<string, unknown>;

/** Une couleur valide, sinon `null`. */
function color(value: unknown): string | null {
  return typeof value === "string" && HEX.test(value.trim()) ? value.trim().toLowerCase() : null;
}

/** Nettoie une bannière reçue du formulaire (jamais de HTML). */
function cleanBanner(value: unknown): DbRow | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as DbRow;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 60) : "";
  const subtitle = typeof raw.subtitle === "string" ? raw.subtitle.trim().slice(0, 90) : "";
  const image = typeof raw.image === "string" ? raw.image.trim().slice(0, 500) : "";
  const tone = color(raw.tone) ?? "#F97316";
  const link = typeof raw.link === "string" ? raw.link.trim().slice(0, 300) : "";
  const cta = typeof raw.cta === "string" ? raw.cta.trim().slice(0, 30) : "";
  if (!title && !image) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 40) : `b${Date.now()}`,
    title,
    subtitle,
    image: image || null,
    tone,
    link: link || null,
    cta: cta || null,
  };
}

function mapTheme(row: DbRow | null) {
  return {
    gradient: [
      typeof row?.gradient_start === "string" ? row.gradient_start : "#F7C7C7",
      typeof row?.gradient_middle === "string" ? row.gradient_middle : "#FBDDDD",
      typeof row?.gradient_end === "string" ? row.gradient_end : "#FFFFFF",
    ],
    hero: (row?.hero as DbRow | null) ?? null,
    strips: Array.isArray(row?.strips) ? (row.strips as DbRow[]) : [],
  };
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("international_settings")
      .select("*")
      .eq("id", ROW_ID)
      .maybeSingle();

    if (error) {
      return jsonError(500, "Thème illisible : la migration 137 est-elle appliquée ?");
    }
    return jsonOk({ theme: mapTheme((data as DbRow | null) ?? null) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const update: DbRow = {};

    if (Array.isArray(payload.gradient)) {
      const colors = payload.gradient.map(color);
      if (colors.length !== 3 || colors.some((entry) => entry === null)) {
        return jsonError(400, "Les trois couleurs du dégradé sont requises (#RRGGBB).");
      }
      update.gradient_start = colors[0];
      update.gradient_middle = colors[1];
      update.gradient_end = colors[2];
    }

    if (payload.hero === null) {
      update.hero = null;
    } else if (payload.hero !== undefined) {
      const hero = cleanBanner(payload.hero);
      if (!hero) return jsonError(400, "Bannière principale incomplète (titre ou image).");
      update.hero = hero;
    }

    if (Array.isArray(payload.strips)) {
      update.strips = payload.strips
        .map(cleanBanner)
        .filter((entry): entry is DbRow => entry !== null)
        .slice(0, 8);
    }

    if (Object.keys(update).length === 0) return jsonError(400, "Aucun changement fourni.");

    const { error } = await supabase
      .from("international_settings")
      .update(update)
      .eq("id", ROW_ID);

    if (error) return jsonError(400, `Enregistrement impossible : ${error.message}`);

    const { data } = await supabase
      .from("international_settings")
      .select("*")
      .eq("id", ROW_ID)
      .maybeSingle();

    return jsonOk({ theme: mapTheme((data as DbRow | null) ?? null) });
  } catch (error) {
    return handleApiError(error);
  }
}
