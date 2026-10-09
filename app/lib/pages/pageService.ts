/**
 * IBXpress – Organisation des pages : service SERVEUR.
 *
 * Ce module ne parle qu'à la base, via la clé de service. Il expose tout ce
 * qu'il faut pour :
 *   * LIRE la composition d'une page (ordre, activation, configuration) ;
 *   * MODIFIER une section (nom, type, réglages, activation) ;
 *   * RÉORDONNER (une seule écriture atomique) ;
 *   * AJOUTER / SUPPRIMER une section.
 *
 * GARANTIE ANTI-CASSE : tant que la migration 84 n'est pas exécutée, la lecture
 * renvoie la composition par défaut (`defaultSections`) au lieu d'une erreur.
 * La page d'accueil ne peut donc jamais devenir blanche à cause de ce module.
 */

import { HttpError } from "../http";
import {
  SECTION_KINDS,
  SECTION_PAGES,
  defaultSections,
  normalizeSection,
  normalizeSections,
  sanitizeSettings,
} from "./sectionTypes";

export interface ServiceClient {
  from: (table: string) => any;
  rpc: (fn: string, params?: Record<string, unknown>) => any;
}

type Row = Record<string, unknown>;

/** Nombre maximal de sections par page : borne de sécurité. */
export const MAX_SECTIONS = 40;

/**
 * La migration 84 a-t-elle été exécutée ?
 * On reconnaît les erreurs PostgreSQL « objet absent » (table, fonction, ou
 * cache de schéma de PostgREST) sans jamais les confondre avec une vraie panne.
 */
function isMissingObject(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  if (code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205") return true;
  const message = String(error.message ?? "").toLowerCase();
  return (
    message.includes("does not exist") ||
    message.includes("could not find the function") ||
    message.includes("could not find the table") ||
    message.includes("schema cache")
  );
}

const pageOf = (page: string): string =>
  SECTION_PAGES.includes(String(page)) ? String(page) : "home";

const text = (value: unknown, fallback: string, max = 120): string => {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length === 0 ? fallback : trimmed.slice(0, max);
};

/* ───────────────────────────── 1. Lecture ─────────────────────────────────── */

export interface SectionsResult {
  sections: ReturnType<typeof normalizeSection>[];
  /** false = table « page_sections » absente (migration 84 à exécuter). */
  available: boolean;
  notice: string | null;
}

/**
 * Composition d'une page, prête pour l'affichage.
 * L'administration reçoit AUSSI les sections désactivées (elle doit pouvoir les
 * réactiver) ; c'est à l'affichage de la vitrine de filtrer.
 */
export async function loadSections(
  supabase: ServiceClient,
  page = "home",
  pageRef = "",
): Promise<SectionsResult> {
  const targetPage = pageOf(page);
  const targetRef = typeof pageRef === "string" ? pageRef : "";

  // Chemin nominal : la fonction SQL trie déjà par position.
  const rpc = await supabase.rpc("page_sections_for", { p_page: targetPage, p_page_ref: targetRef });
  if (!rpc.error) {
    return { sections: normalizeSections((rpc.data ?? []) as Row[]), available: true, notice: null };
  }

  // Repli : lecture directe (couvre une installation où la fonction manque).
  const direct = await supabase
    .from("page_sections")
    .select("*")
    .eq("page", targetPage)
    .eq("page_ref", targetRef)
    .order("position", { ascending: true });

  if (!direct.error) {
    return { sections: normalizeSections((direct.data ?? []) as Row[]), available: true, notice: null };
  }

  if (isMissingObject(direct.error)) {
    return {
      sections: defaultSections(targetPage).map(normalizeSection).filter(Boolean),
      available: false,
      notice:
        "L'organisation des pages n'est pas encore activée sur cette installation (migration 84 à exécuter) : la composition par défaut est utilisée.",
    };
  }

  throw new HttpError(500, `Organisation des pages indisponible : ${direct.error.message}`);
}

/* ───────────────────────────── 2. Écriture ────────────────────────────────── */

function requireId(id: unknown): string {
  const value = typeof id === "string" ? id.trim() : "";
  if (!/^[0-9a-zA-Z-]{8,64}$/.test(value)) {
    throw new HttpError(400, "Section invalide : identifiant manquant ou incorrect.");
  }
  return value;
}

function readKind(kind: unknown, fallback: string): string {
  const value = typeof kind === "string" ? kind : "";
  if (SECTION_KINDS.includes(value)) return value;
  if (SECTION_KINDS.includes(fallback)) return fallback;
  throw new HttpError(400, `Type de section inconnu : ${value || "(vide)"}.`);
}

function asObject(value: unknown): Row {
  return value && typeof value === "object" ? (value as Row) : {};
}

/** Enregistre les réglages d'une section (nom, type, activation, configuration). */
export async function saveSection(
  supabase: ServiceClient,
  id: string,
  patch: Row,
  adminId: string | null = null,
): Promise<ReturnType<typeof normalizeSection>> {
  const sectionId = requireId(id);

  const current = await supabase.from("page_sections").select("*").eq("id", sectionId).maybeSingle();
  if (current.error && isMissingObject(current.error)) {
    throw new HttpError(503, "Organisation des pages non activée : exécutez la migration 84.");
  }
  if (current.error) throw new HttpError(500, `Lecture de la section impossible : ${current.error.message}`);
  if (!current.data) throw new HttpError(404, "Section introuvable.");

  const existing = current.data as Row;
  const kind = readKind(patch.kind, String(existing.kind ?? "banner"));

  const changes: Row = {
    kind,
    label: text(patch.label, String(existing.label ?? "Section"), 80),
    settings: sanitizeSettings(kind, { ...asObject(existing.settings), ...asObject(patch.settings) }),
  };
  if (typeof patch.isEnabled === "boolean") changes.is_enabled = patch.isEnabled;
  if (adminId) changes.updated_by = adminId;

  const updated = await supabase
    .from("page_sections")
    .update(changes)
    .eq("id", sectionId)
    .select("*")
    .single();

  if (updated.error) throw new HttpError(500, `Enregistrement impossible : ${updated.error.message}`);
  return normalizeSection(updated.data as Row);
}

/** Ajoute une section à une page (elle prend la dernière place). */
export async function createSection(
  supabase: ServiceClient,
  input: Row,
  adminId: string | null = null,
): Promise<ReturnType<typeof normalizeSection>> {
  const page = pageOf(String(input.page ?? "home"));
  const pageRef = typeof input.pageRef === "string" ? input.pageRef : "";
  const kind = readKind(input.kind, "products");

  const existing = await supabase
    .from("page_sections")
    .select("id", { count: "exact" })
    .eq("page", page)
    .eq("page_ref", pageRef);

  if (existing.error && isMissingObject(existing.error)) {
    throw new HttpError(503, "Organisation des pages non activée : exécutez la migration 84.");
  }
  if (existing.error) throw new HttpError(500, `Lecture des sections impossible : ${existing.error.message}`);

  const count = Array.isArray(existing.data) ? existing.data.length : 0;
  if (count >= MAX_SECTIONS) {
    throw new HttpError(400, `Cette page a déjà le maximum de ${MAX_SECTIONS} sections.`);
  }

  const created = await supabase
    .from("page_sections")
    .insert({
      page,
      page_ref: pageRef,
      section_key: text(input.key, `section_${Date.now().toString(36)}`, 60),
      label: text(input.label, "Nouvelle section", 80),
      kind,
      position: count + 1,
      is_enabled: input.isEnabled !== false,
      settings: sanitizeSettings(kind, asObject(input.settings)),
      updated_by: adminId,
    })
    .select("*")
    .single();

  if (created.error) {
    if (isMissingObject(created.error)) {
      throw new HttpError(503, "Organisation des pages non activée : exécutez la migration 84.");
    }
    if (String(created.error.code) === "23505") {
      throw new HttpError(400, "Une section portant cette clé existe déjà sur cette page.");
    }
    throw new HttpError(500, `Création impossible : ${created.error.message}`);
  }

  return normalizeSection(created.data as Row);
}

/** Supprime une section (l'historique des bannières n'est pas touché). */
export async function deleteSection(supabase: ServiceClient, id: string): Promise<void> {
  const sectionId = requireId(id);
  const removed = await supabase.from("page_sections").delete().eq("id", sectionId);
  if (removed.error) throw new HttpError(500, `Suppression impossible : ${removed.error.message}`);
}

/**
 * Applique un nouvel ordre : `ids` = les sections DANS L'ORDRE VOULU.
 * Les sections absentes de la liste restent en place (rien n'est supprimé).
 */
export async function saveOrder(
  supabase: ServiceClient,
  page: string,
  pageRef: string,
  ids: unknown,
): Promise<number> {
  const list = Array.isArray(ids) ? ids.filter((id) => typeof id === "string").slice(0, MAX_SECTIONS) : [];
  if (list.length === 0) throw new HttpError(400, "Aucun ordre fourni.");

  const rpc = await supabase.rpc("page_sections_reorder", {
    p_page: pageOf(page),
    p_page_ref: typeof pageRef === "string" ? pageRef : "",
    p_ids: list,
  });

  if (rpc.error) {
    if (isMissingObject(rpc.error)) {
      throw new HttpError(503, "Organisation des pages non activée : exécutez la migration 84.");
    }
    throw new HttpError(500, `Enregistrement de l'ordre impossible : ${rpc.error.message}`);
  }

  return Number(rpc.data ?? list.length) || list.length;
}
