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

/**
 * Traduit une erreur d'ÉCRITURE sur `page_sections` en message ACTIONNABLE.
 *
 * Sans cela, un refus de la base remontait en « 500 — Enregistrement
 * impossible » : l'administrateur changeait le type d'une section, la requête
 * échouait, et il concluait que « rien ne marche » sans savoir quoi faire.
 */
function sectionWriteError(prefix: string, error: { code?: string; message?: string } | null): HttpError {
  if (isMissingObject(error)) {
    return new HttpError(503, "Organisation des pages non activée : exécutez la migration 84.");
  }
  const code = String(error?.code ?? "");
  // 23514 = contrainte CHECK violée. Sur cette table, la seule contrainte
  // concernée est la LISTE DES TYPES : la base est plus ancienne que
  // l'application (migration 86 non exécutée).
  if (code === "23514") {
    return new HttpError(
      400,
      `${prefix} : ce type de section n'est pas autorisé par la base de données. Exécutez la migration 86 (elle met à jour la liste des types), puis réessayez.`,
    );
  }
  // 23505 = clé déjà utilisée sur cette page.
  if (code === "23505") {
    return new HttpError(400, `${prefix} : une section portant cette clé existe déjà sur cette page.`);
  }
  return new HttpError(500, `${prefix} : ${error?.message ?? "erreur inconnue"}`);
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
  /** Message BRUT de la base : sert à diagnostiquer (cache de schéma, droits…). */
  diagnostic: string | null;
  /** Cause précise : cache de schéma PostgREST, table absente, ou rien. */
  reason: "schema_cache" | "missing_object" | null;
}

/**
 * Cache de schéma PostgREST ? (table créée mais pas encore « vue » par l'API)
 * C'est le cas le plus fréquent juste après une migration : l'API répond
 * « Could not find the table in the schema cache » alors que la table EXISTE.
 */
function isSchemaCacheError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  if (code === "PGRST202" || code === "PGRST205") return true;
  return /schema cache/i.test(String(error.message ?? ""));
}

/** Message de la base, prêt à être montré à l'administration. */
function describeError(error: { code?: string; message?: string } | null): string {
  if (!error) return "";
  return `${error.code ?? "?"} ${error.message ?? ""}`.trim();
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
    return {
      sections: normalizeSections((rpc.data ?? []) as Row[]),
      available: true,
      notice: null,
      diagnostic: null,
      reason: null,
    };
  }

  // Repli : lecture directe (couvre une installation où la fonction manque).
  const direct = await supabase
    .from("page_sections")
    .select("*")
    .eq("page", targetPage)
    .eq("page_ref", targetRef)
    .order("position", { ascending: true });

  if (!direct.error) {
    return {
      sections: normalizeSections((direct.data ?? []) as Row[]),
      available: true,
      notice: null,
      diagnostic: null,
      reason: null,
    };
  }

  if (isSchemaCacheError(direct.error)) {
    return {
      sections: defaultSections(targetPage).map(normalizeSection).filter(Boolean),
      available: false,
      reason: "schema_cache",
      notice:
        "La table « page_sections » EXISTE, mais l'API ne la voit pas encore (cache de schéma). " +
        "Dans Supabase → SQL Editor, exécutez : NOTIFY pgrst, 'reload schema'; puis rechargez cette page. " +
        "La composition par défaut est utilisée en attendant.",
      diagnostic: describeError(direct.error),
    };
  }

  if (isMissingObject(direct.error)) {
    return {
      sections: defaultSections(targetPage).map(normalizeSection).filter(Boolean),
      available: false,
      reason: "missing_object",
      notice:
        "L'organisation des pages n'est pas encore activée sur cette installation (migration 84 à exécuter) : " +
        "la composition par défaut est utilisée.",
      diagnostic: describeError(direct.error),
    };
  }

  throw new HttpError(
    500,
    `Organisation des pages indisponible : ${direct.error.message}`,
    describeError(direct.error),
  );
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

  if (updated.error) throw sectionWriteError("Enregistrement impossible", updated.error);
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

  if (created.error) throw sectionWriteError("Création impossible", created.error);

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

/* ──────────────── 4. Visuels de catégories (maquette → définitif) ─────────── */

/**
 * Visuels DÉFINITIFS des catégories, par slug.
 * Tant que la table n'existe pas (migration 85 non exécutée), on renvoie un
 * objet vide : la vitrine garde alors ses images de démonstration.
 */
export async function loadCategoryImages(
  supabase: ServiceClient,
): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("category_media").select("slug, image_url");

  if (error) {
    if (isMissingObject(error)) return {};
    throw new HttpError(500, `Visuels de catégories indisponibles : ${error.message}`);
  }

  const map: Record<string, string> = {};
  for (const row of ((data ?? []) as Row[])) {
    const slug = String(row.slug ?? "").trim();
    const url = String(row.image_url ?? "").trim();
    if (slug && url) map[slug] = url;
  }
  return map;
}

/**
 * Enregistre (ou retire) le visuel définitif d'une catégorie.
 * `imageUrl` vide = retour à la maquette de démonstration.
 */
export async function saveCategoryImage(
  supabase: ServiceClient,
  slug: string,
  imageUrl: string,
  label: string | null,
  adminId: string | null = null,
): Promise<{ slug: string; imageUrl: string }> {
  const cleanSlug = typeof slug === "string" ? slug.trim().slice(0, 60) : "";
  if (!/^[a-z0-9-]{2,60}$/.test(cleanSlug)) {
    throw new HttpError(400, "Identifiant de catégorie invalide.");
  }

  const url = typeof imageUrl === "string" ? imageUrl.trim().slice(0, 600) : "";
  if (url && !/^https?:\/\//i.test(url)) {
    throw new HttpError(400, "L'adresse de l'image doit commencer par https://");
  }

  const saved = await supabase
    .from("category_media")
    .upsert(
      {
        slug: cleanSlug,
        label: label ? String(label).slice(0, 80) : null,
        image_url: url || null,
        updated_by: adminId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    )
    .select("slug, image_url")
    .single();

  if (saved.error) {
    if (isMissingObject(saved.error)) {
      throw new HttpError(503, "Visuels de catégories non activés : exécutez la migration 85.");
    }
    throw new HttpError(500, `Enregistrement impossible : ${saved.error.message}`);
  }

  const row = (saved.data ?? {}) as Row;
  return { slug: String(row.slug ?? cleanSlug), imageUrl: String(row.image_url ?? "") };
}


/* ─────────────────── 5. Choix manuel des produits (admin) ─────────────────── */

export interface ProductOption {
  id: string;
  name: string;
  imageUrl: string;
  price: number;
  category: string;
}

/**
 * Produits publiés, pour la SÉLECTION MANUELLE d'une section : l'administration
 * doit pouvoir désigner les articles exacts qu'elle veut mettre en avant, avec
 * leur nom et leur photo — sans jamais saisir d'identifiant à l'aveugle.
 */
export async function loadProductOptions(
  supabase: ServiceClient,
  limit = 80,
): Promise<ProductOption[]> {
  const { data, error } = await supabase
    .from("products")
    .select("id, name, price, image_url, category")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(Math.min(200, Math.max(1, Math.trunc(limit))));

  if (error) throw new HttpError(500, `Produits indisponibles : ${error.message}`);

  return ((data ?? []) as Row[]).map((row) => {
    const images = row.images;
    const firstImage = Array.isArray(images) && images.length > 0 ? String(images[0]) : "";
    return {
      id: String(row.id ?? ""),
      name: String(row.name ?? ""),
      imageUrl: String(row.image_url ?? firstImage ?? ""),
      price: Number(row.price) || 0,
      category: String(row.category ?? ""),
    };
  });
}
