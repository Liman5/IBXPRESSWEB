/**
 * IBXpress – IBX AI : contrat d'un OUTIL du registre (serveur uniquement).
 *
 * Principe de sécurité : le modèle ne reçoit JAMAIS d'accès direct à la base.
 * Il choisit un NOM d'outil et des ARGUMENTS ; le registre valide, vérifie les
 * droits et exécute une fonction TypeScript écrite ici, qui interroge la base
 * avec l'IDENTIFIANT DE SESSION. Aucun identifiant de compte ne peut donc venir
 * du modèle ni du navigateur.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { IbxAiAccessState, IbxAiPlan } from "../subscriptions/types";
import type { IbxAiPermissions } from "../permissions/catalog";

/** Contexte de session, construit UNE fois par requête authentifiée. */
export interface SessionContext {
  userId: string;
  role: string;
  /** Identifiant vendeur (`seller_profiles.id`) ou null si acheteur. */
  sellerId: string | null;
  isAdmin: boolean;
  canManageCampaigns?:boolean;
  plan: IbxAiPlan | null;
  access: IbxAiAccessState;
  /** Autorisations accordées par l'utilisateur (vérifiées avant chaque outil). */
  permissions: IbxAiPermissions;
  supabase: SupabaseClient;
}

export type ToolKind = "read" | "draft" | "write";

/** Schéma d'entrée volontairement minimal : 3 types, validés strictement. */
export type ToolFieldType = "string" | "number" | "boolean" | "string_array";

/** Action préparée, à approuver avant exécution. */
export interface DraftAction {
  tool: string;
  targetType: string;
  targetId: string | null;
  /** Contenu EXACT affiché puis exécuté (jamais modifié après approbation). */
  payload: Record<string, unknown>;
  /** Résumé lisible pour l'utilisateur. */
  summary: string;
  /** Coût en crédits de l'exécution (0 = déjà payé par le brouillon). */
  credits: number;
}

export interface ToolResult {
  /** Texte factuel construit à partir des données réelles (jamais inventé). */
  text: string;
  /** Données structurées renvoyées au client (cartes). */
  payload?: Record<string, unknown>;
  /** Brouillon à approuver (kind="draft" uniquement). */
  action?: DraftAction;
}

export interface IbxTool {
  name: string;
  label: string;
  kind: ToolKind;
  /** Description courte : sert au modèle pour choisir l'outil. */
  description: string;
  /** Schéma d'entrée : une clé = un argument. */
  fields: Record<string, ToolFieldType>;
  /** Champs obligatoires. */
  required?: readonly string[];
  /** Rôle minimal exigé (null = tout compte). */
  requiredRole?: "seller" | null;
  /** Exécute l'outil avec l'identité de la session. */
  run(ctx: SessionContext, input: Record<string, unknown>): Promise<ToolResult>;
}

export interface ToolValidation {
  ok: boolean;
  errors: string[];
  value: Record<string, unknown> | null;
}

/** Validation stricte des arguments (aucune coercition silencieuse). */
export function validateToolInput(
  tool: IbxTool,
  raw: unknown,
): ToolValidation {
  const errors: string[] = [];
  const source = (raw ?? {}) as Record<string, unknown>;
  const value: Record<string, unknown> = {};

  for (const [field, type] of Object.entries(tool.fields)) {
    const input = source[field];

    if (input === undefined || input === null || input === "") {
      if ((tool.required ?? []).includes(field)) errors.push(`« ${field} » est obligatoire.`);
      continue;
    }

    if (type === "string") {
      if (typeof input !== "string") {
        errors.push(`« ${field} » doit être un texte.`);
        continue;
      }
      value[field] = input.trim().slice(0, 500);
      continue;
    }

    if (type === "number") {
      const parsed = typeof input === "number" ? input : Number(input);
      if (!Number.isFinite(parsed)) {
        errors.push(`« ${field} » doit être un nombre.`);
        continue;
      }
      value[field] = Math.trunc(parsed);
      continue;
    }

    if (type === "boolean") {
      if (typeof input !== "boolean") {
        errors.push(`« ${field} » doit être vrai ou faux.`);
        continue;
      }
      value[field] = input;
      continue;
    }

    if (type === "string_array") {
      if (!Array.isArray(input)) {
        errors.push(`« ${field} » doit être une liste.`);
        continue;
      }
      value[field] = input
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, 10);
    }
  }

  return { ok: errors.length === 0, errors, value: errors.length === 0 ? value : null };
}

/** Nombre entier borné, utile aux outils (jamais NaN vers la base). */
export function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

/** Texte borné (protection contre les entrées géantes). */
export function boundedText(value: unknown, max = 400): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Formate un montant FCFA lisible. */
export function formatXof(value: unknown): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return `${Math.trunc(amount).toLocaleString("fr-FR")} FCFA`;
}
