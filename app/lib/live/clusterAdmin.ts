/**
 * IBXpress – Live : validation des entrées d'administration des clusters.
 *
 * Fonctions PURES (aucune base) : la route admin ne fait qu'appeler
 * `normalizeClusterCreate/Update` puis écrire en base. Cela évite qu'une valeur
 * invalide (statut inconnu, URL `http://`, priorité négative) atteigne la table.
 */

import { LIVE_CLUSTER_STATUSES, type LiveClusterStatus } from "./clusterSelection";

export interface ClusterInputResult {
  ok: boolean;
  errors: string[];
  /** Champs normalisés prêts pour l'insertion/mise à jour. */
  value: Record<string, unknown>;
}

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" ? (input as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(Math.trunc(number), min), max);
}

/** Slug stable : minuscules, tirets, 2 à 40 caractères. */
export function normalizeClusterSlug(raw: unknown, fallbackName: string): string {
  const source = text(raw) || fallbackName;
  return source
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** URL de signalisation : uniquement wss:// ou https:// (jamais de secret). */
export function normalizeClusterUrl(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  const url = text(raw);
  if (url.length === 0) return null;
  if (!/^(wss|https):\/\/[^\s]+$/i.test(url)) return undefined; // invalide
  return url.slice(0, 300);
}

function readStatus(raw: unknown): LiveClusterStatus | undefined {
  const status = text(raw).toUpperCase() as LiveClusterStatus;
  return LIVE_CLUSTER_STATUSES.includes(status) ? status : undefined;
}

/** Création d'un cluster. */
export function normalizeClusterCreate(body: unknown): ClusterInputResult {
  const input = asRecord(body);
  const errors: string[] = [];

  const name = text(input.name);
  if (name.length < 2 || name.length > 80) {
    errors.push("Le nom du cluster doit contenir entre 2 et 80 caractères.");
  }

  const slug = normalizeClusterSlug(input.slug, name);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) {
    errors.push("Identifiant (slug) invalide : lettres minuscules, chiffres et tirets.");
  }

  const url = normalizeClusterUrl(input.livekitUrl ?? input.livekit_url ?? null);
  if (url === undefined) {
    errors.push("L'URL doit commencer par wss:// ou https://");
  }

  const status = readStatus(input.status ?? "DISABLED") ?? undefined;
  if (!status) {
    errors.push("Statut inconnu. Valeurs acceptées : " + LIVE_CLUSTER_STATUSES.join(", "));
  }

  const selectionMode = text(input.selectionMode ?? input.selection_mode).toUpperCase();
  if (selectionMode && selectionMode !== "AUTO" && selectionMode !== "MANUAL") {
    errors.push("Mode de sélection inconnu (AUTO ou MANUAL).");
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      name,
      slug,
      provider: text(input.provider) || "livekit-cloud",
      region: text(input.region) || null,
      status: status ?? "DISABLED",
      selection_mode: selectionMode === "MANUAL" ? "MANUAL" : "AUTO",
      livekit_url: url ?? null,
      is_enabled: input.isEnabled === true || input.is_enabled === true,
      is_default: input.isDefault === true || input.is_default === true,
      priority: clampInt(input.priority, 0, 10000, 100),
      capacity_weight: clampInt(input.capacityWeight ?? input.capacity_weight, 0, 10000, 100),
    },
  };
}

/**
 * Mise à jour PARTIELLE : seuls les champs fournis sont modifiés.
 * Les clés inconnues sont ignorées : aucune écriture arbitraire en base.
 */
export function normalizeClusterUpdate(body: unknown): ClusterInputResult {
  const input = asRecord(body);
  const errors: string[] = [];
  const value: Record<string, unknown> = {};

  if ("name" in input) {
    const name = text(input.name);
    if (name.length < 2 || name.length > 80) {
      errors.push("Le nom du cluster doit contenir entre 2 et 80 caractères.");
    } else {
      value.name = name;
    }
  }

  if ("livekitUrl" in input || "livekit_url" in input) {
    const url = normalizeClusterUrl(input.livekitUrl ?? input.livekit_url);
    if (url === undefined) {
      errors.push("L'URL doit commencer par wss:// ou https://");
    } else {
      value.livekit_url = url;
    }
  }

  if ("status" in input) {
    const status = readStatus(input.status);
    if (!status) {
      errors.push("Statut inconnu. Valeurs acceptées : " + LIVE_CLUSTER_STATUSES.join(", "));
    } else {
      value.status = status;
    }
  }

  if ("selectionMode" in input || "selection_mode" in input) {
    const mode = text(input.selectionMode ?? input.selection_mode).toUpperCase();
    if (mode !== "AUTO" && mode !== "MANUAL") {
      errors.push("Mode de sélection inconnu (AUTO ou MANUAL).");
    } else {
      value.selection_mode = mode;
    }
  }

  if ("isEnabled" in input || "is_enabled" in input) {
    value.is_enabled = input.isEnabled === true || input.is_enabled === true;
  }
  if ("isDefault" in input || "is_default" in input) {
    value.is_default = input.isDefault === true || input.is_default === true;
  }
  if ("priority" in input) value.priority = clampInt(input.priority, 0, 10000, 100);
  if ("capacityWeight" in input || "capacity_weight" in input) {
    value.capacity_weight = clampInt(input.capacityWeight ?? input.capacity_weight, 0, 10000, 100);
  }
  if ("region" in input) value.region = text(input.region) || null;

  if (Object.keys(value).length === 0 && errors.length === 0) {
    errors.push("Aucun champ modifiable fourni.");
  }

  return { ok: errors.length === 0, errors, value };
}
