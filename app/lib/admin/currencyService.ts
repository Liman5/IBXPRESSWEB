/**
 * IBXpress – Taux de change des devises (SERVEUR UNIQUEMENT).
 *
 * SOURCE DE VÉRITÉ : `public.currency_rates` (migration 64). Le FCFA y vaut
 * toujours 1 : c'est la devise de référence de la plateforme, celle dans laquelle
 * tous les montants sont enregistrés. Les autres lignes sont des taux
 * D'AFFICHAGE, réglés par l'administration et lus par le site comme par
 * l'application mobile.
 *
 * Ce module ne fait aucune conversion : il lit et écrit des taux. Le calcul reste
 * dans `app/lib/currency.js` (+ son miroir mobile), afin qu'une seule formule
 * existe.
 */

import { assertDbOk } from "../supabaseServer";

export type DbRow = Record<string, unknown>;
export type ServiceClient = {
  from: (table: string) => any;
};

/** Devise de référence : son taux ne peut pas être modifié. */
export const BASE_CURRENCY_CODE = "XOF";

/** Bornes de sécurité : un taux hors de ces limites est une saisie erronée. */
export const RATE_MIN = 0.000001;
export const RATE_MAX = 1_000_000;

export interface CurrencyRate {
  code: string;
  label: string;
  symbol: string;
  /** 1 unité de cette devise = `xofPerUnit` FCFA. */
  xofPerUnit: number;
  decimals: number;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Ligne `currency_rates` → objet de domaine. */
export function mapCurrencyRateRow(row: DbRow): CurrencyRate {
  return {
    code: asString(row.code).toUpperCase(),
    label: asString(row.label),
    symbol: asString(row.symbol),
    xofPerUnit: asNumber(row.xof_per_unit, 1),
    decimals: Math.trunc(asNumber(row.decimals, 2)),
    sortOrder: Math.trunc(asNumber(row.sort_order, 100)),
    isActive: row.is_active !== false,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    updatedBy: typeof row.updated_by === "string" ? row.updated_by : null,
  };
}

/**
 * Toutes les devises, dans l'ordre d'affichage.
 * `activeOnly` sert à l'affichage public : une devise désactivée par
 * l'administration disparaît des sélecteurs mais son taux reste connu.
 */
export async function listCurrencyRates(
  supabase: ServiceClient,
  options: { activeOnly?: boolean } = {},
): Promise<CurrencyRate[]> {
  let query = supabase
    .from("currency_rates")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("code", { ascending: true });

  if (options.activeOnly === true) query = query.eq("is_active", true);

  const { data, error } = await query;
  assertDbOk(error, "currency_rates");

  return ((data ?? []) as DbRow[]).map(mapCurrencyRateRow);
}

/* ───────────────────────────── Validation des saisies ─────────────────────── */

export interface CurrencyRatePatch {
  code: string;
  xofPerUnit?: number;
  label?: string;
  symbol?: string;
  decimals?: number;
  isActive?: boolean;
  sortOrder?: number;
}

export interface CurrencyRatePatchResult {
  ok: boolean;
  errors: string[];
  value: CurrencyRatePatch | null;
}

function optionalText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, max);
}

/**
 * Valide UNE ligne envoyée par l'administration.
 *
 * Un taux s'exprime toujours en FCFA par unité (« 1 EUR = 655,957 FCFA ») et doit
 * être strictement positif : un zéro ou un négatif produirait des prix nuls ou
 * inversés. Le FCFA, lui, est refusé à toute valeur autre que 1.
 */
export function validateCurrencyRatePatch(payload: unknown): CurrencyRatePatchResult {
  const errors: string[] = [];

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errors: ["Données invalides."], value: null };
  }

  const source = payload as Record<string, unknown>;
  const code = typeof source.code === "string" ? source.code.trim().toUpperCase() : "";

  if (!/^[A-Z]{3}$/.test(code)) {
    return { ok: false, errors: ["Code de devise invalide (3 lettres, ex. EUR)."], value: null };
  }

  const value: CurrencyRatePatch = { code };

  if (source.xofPerUnit !== undefined) {
    const rate = Number(source.xofPerUnit);
    if (!Number.isFinite(rate)) {
      errors.push(`Taux invalide pour ${code} : indiquez un nombre.`);
    } else if (code === BASE_CURRENCY_CODE) {
      // Le FCFA est la base : « 1 XOF = 1 XOF », non négociable.
      if (rate !== 1) {
        errors.push("Le FCFA est la devise de référence : son taux reste 1.");
      } else {
        value.xofPerUnit = 1;
      }
    } else if (rate < RATE_MIN || rate > RATE_MAX) {
      errors.push(
        `Taux hors limites pour ${code} : indiquez combien de FCFA vaut 1 unité (entre ${RATE_MIN} et ${RATE_MAX}).`,
      );
    } else {
      value.xofPerUnit = rate;
    }
  }

  const label = optionalText(source.label, 80);
  if (label) value.label = label;

  const symbol = optionalText(source.symbol, 10);
  if (symbol) value.symbol = symbol;

  if (source.decimals !== undefined) {
    const decimals = Number(source.decimals);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
      errors.push(`Décimales invalides pour ${code} : entier entre 0 et 4.`);
    } else {
      value.decimals = decimals;
    }
  }

  if (source.sortOrder !== undefined) {
    const sortOrder = Number(source.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      errors.push(`Ordre d'affichage invalide pour ${code}.`);
    } else {
      value.sortOrder = sortOrder;
    }
  }

  if (source.isActive !== undefined) value.isActive = source.isActive === true;

  const hasChange =
    value.xofPerUnit !== undefined ||
    value.label !== undefined ||
    value.symbol !== undefined ||
    value.decimals !== undefined ||
    value.sortOrder !== undefined ||
    value.isActive !== undefined;

  if (!hasChange) errors.push(`Aucune modification transmise pour ${code}.`);

  if (errors.length > 0) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value };
}

/**
 * Enregistre les taux modifiés.
 *
 * Une devise INCONNUE de la table est refusée : la mise à jour sert à ajuster des
 * taux, pas à inventer des devises (une nouvelle devise s'ajoute par migration,
 * jamais depuis un navigateur).
 */
export async function updateCurrencyRates(
  supabase: ServiceClient,
  patches: readonly CurrencyRatePatch[],
  actorId: string | null,
): Promise<{ updated: number; rates: CurrencyRate[] }> {
  if (patches.length === 0) return { updated: 0, rates: await listCurrencyRates(supabase) };

  const existing = await listCurrencyRates(supabase);
  const known = new Set(existing.map((rate) => rate.code));
  const unknown = patches.filter((patch) => !known.has(patch.code)).map((patch) => patch.code);

  if (unknown.length > 0) {
    throw new Error(
      `Devise inconnue : ${unknown.join(", ")}. Seuls les taux des devises du catalogue IBXpress peuvent être ajustés.`,
    );
  }

  let updated = 0;

  for (const patch of patches) {
    const row: DbRow = { updated_by: actorId };
    if (patch.xofPerUnit !== undefined) row.xof_per_unit = patch.xofPerUnit;
    if (patch.label !== undefined) row.label = patch.label;
    if (patch.symbol !== undefined) row.symbol = patch.symbol;
    if (patch.decimals !== undefined) row.decimals = patch.decimals;
    if (patch.sortOrder !== undefined) row.sort_order = patch.sortOrder;
    if (patch.isActive !== undefined) row.is_active = patch.isActive;

    const { error } = await supabase.from("currency_rates").update(row).eq("code", patch.code);
    assertDbOk(error, "currency_rates");
    updated += 1;
  }

  return { updated, rates: await listCurrencyRates(supabase) };
}
