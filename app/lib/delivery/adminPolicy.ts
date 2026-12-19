/**
 * IBXpress – Plateforme : politique des administrateurs (§30, §33).
 *
 * Module PUR : niveaux de responsabilité, permissions associées et garde-fous de
 * nomination / révocation. Il ne connaît ni Next, ni Supabase, ni le réseau.
 *
 * RÈGLES ENCODÉES :
 *  - personne ne peut se révoquer soi-même ;
 *  - le dernier administrateur « owner » ne peut jamais être révoqué ni rétrogradé ;
 *  - un administrateur ne peut pas nommer quelqu'un d'un niveau SUPÉRIEUR au sien ;
 *  - aucune nomination implicite : le compte doit exister.
 */

export const ADMIN_LEVELS = {
  OWNER: "owner",
  ADMIN: "admin",
  OPERATIONS: "operations",
  SUPPORT: "support",
  FINANCE: "finance",
} as const;

export type AdminLevel = (typeof ADMIN_LEVELS)[keyof typeof ADMIN_LEVELS];

export const ADMIN_LEVEL_VALUES: readonly AdminLevel[] = [
  ADMIN_LEVELS.OWNER,
  ADMIN_LEVELS.ADMIN,
  ADMIN_LEVELS.OPERATIONS,
  ADMIN_LEVELS.SUPPORT,
  ADMIN_LEVELS.FINANCE,
];

export const ADMIN_LEVEL_LABELS: Record<AdminLevel, string> = {
  owner: "Propriétaire (accès total)",
  admin: "Administrateur",
  operations: "Opérations logistiques",
  support: "Support / litiges",
  finance: "Finance / rémunérations",
};

/** Hiérarchie : un niveau ne peut agir que sur un niveau inférieur. */
const LEVEL_RANK: Record<AdminLevel, number> = {
  owner: 100,
  admin: 80,
  operations: 60,
  support: 50,
  finance: 50,
};

export function adminLevelRank(level: AdminLevel): number {
  return LEVEL_RANK[level] ?? 0;
}

export function isAdminLevel(value: unknown): value is AdminLevel {
  return typeof value === "string" && (ADMIN_LEVEL_VALUES as readonly string[]).includes(value);
}

/**
 * Permissions attribuées par défaut à chaque niveau.
 *
 * `ai.view` : consulter le Centre de contrôle IA (usage et coûts ESTIMÉS).
 * `ai.manage` : couper ou rallumer une fonction IA.
 * `ai.settings` : fixer les plafonds, le quota par personne, le routage et les prix.
 */
export const ADMIN_LEVEL_PERMISSIONS: Record<AdminLevel, readonly string[]> = {
  owner: [
    "platform.manage",
    "admins.manage",
    "drivers.review",
    "payouts.manage",
    "cases.manage",
    "partners.manage",
    "pickup_points.manage",
    "ai.view",
    "ai.manage",
    "ai.settings",
  ],
  admin: [
    "platform.manage",
    "admins.manage",
    "drivers.review",
    "payouts.manage",
    "cases.manage",
    "partners.manage",
    "pickup_points.manage",
    "ai.view",
    "ai.manage",
    "ai.settings",
  ],
  operations: [
    "drivers.review",
    "partners.manage",
    "pickup_points.manage",
    "cases.manage",
    "ai.view",
  ],
  support: ["cases.manage", "ai.view"],
  finance: ["payouts.manage", "ai.view"],
};

/** Toutes les permissions connues (documentation + validation). */
export const TRUST_PERMISSIONS = {
  "trust.edit": "Rédaction des règlements",
  "trust.review": "Relecture juridique",
  "trust.preserve":"Conservation et inventaire des preuves",
  "trust.kyc":"Contrôle des justificatifs des boutiques",
  "trust.mediate": "Médiation et instruction",
  "trust.supervise": "Supervision et réexamen",
  "trust.finance": "Validation des propositions financières",
};

export function canManageTrustAccess(actorLevel: AdminLevel, current: readonly string[], next: readonly string[]) {
  return actorLevel === ADMIN_LEVELS.OWNER ||
    ![...current,...next].some(permission => permission.startsWith("trust."));
}

export const ADMIN_PERMISSIONS: readonly string[] = [
  ...Object.keys(TRUST_PERMISSIONS),
  "platform.manage",
  "admins.manage",
  "drivers.review",
  "payouts.manage",
  "cases.manage",
  "partners.manage",
  "pickup_points.manage",
  "ai.view",
  "ai.manage",
  "ai.settings",
];

/** Permissions effectives = niveau + permissions explicites supplémentaires. */
export function resolveAdminPermissions(
  level: AdminLevel,
  extra: readonly string[] = [],
): string[] {
  const base = ADMIN_LEVEL_PERMISSIONS[level] ?? [];
  const merged = new Set<string>(base);
  for (const permission of extra) {
    if (ADMIN_PERMISSIONS.includes(permission)) merged.add(permission);
  }
  return [...merged];
}

export function hasAdminPermission(
  level: AdminLevel,
  permission: string,
  extra: readonly string[] = [],
): boolean {
  return resolveAdminPermissions(level, extra).includes(permission);
}

export interface AdminDecision {
  allowed: boolean;
  reason?: string;
}

/** Nomination : jamais au-dessus de son propre niveau, jamais sans compte. */
export function canGrantAdmin(params: {
  actorLevel: AdminLevel;
  targetLevel: AdminLevel;
  targetHasAccount: boolean;
  targetAlreadyAdmin: boolean;
}): AdminDecision {
  if (!params.targetHasAccount) {
    return {
      allowed: false,
      reason:
        "Cette personne n'a pas encore de compte IBXpress : elle doit d'abord s'inscrire, puis être nommée.",
    };
  }
  if (params.targetAlreadyAdmin) {
    return { allowed: false, reason: "Ce compte est déjà administrateur : modifiez son niveau." };
  }
  if (adminLevelRank(params.targetLevel) > adminLevelRank(params.actorLevel)) {
    return {
      allowed: false,
      reason: "Vous ne pouvez pas nommer un administrateur d'un niveau supérieur au vôtre.",
    };
  }
  if (params.targetLevel === ADMIN_LEVELS.OWNER && params.actorLevel !== ADMIN_LEVELS.OWNER) {
    return { allowed: false, reason: "Seul un propriétaire peut nommer un autre propriétaire." };
  }
  return { allowed: true };
}

/** Modification de niveau : mêmes garde-fous + protection du dernier owner. */
export function canUpdateAdmin(params: {
  actorLevel: AdminLevel;
  targetLevel: AdminLevel;
  newLevel: AdminLevel;
  activeOwners: number;
}): AdminDecision {
  if (
    adminLevelRank(params.targetLevel) >= adminLevelRank(params.actorLevel) &&
    params.actorLevel !== ADMIN_LEVELS.OWNER
  ) {
    return {
      allowed: false,
      reason: "Vous ne pouvez pas modifier un administrateur de ce niveau.",
    };
  }
  if (adminLevelRank(params.newLevel) > adminLevelRank(params.actorLevel)) {
    return { allowed: false, reason: "Vous ne pouvez pas attribuer un niveau supérieur au vôtre." };
  }
  if (
    params.targetLevel === ADMIN_LEVELS.OWNER &&
    params.newLevel !== ADMIN_LEVELS.OWNER &&
    params.activeOwners <= 1
  ) {
    return {
      allowed: false,
      reason:
        "Impossible de rétrograder le dernier propriétaire : nommez d'abord un autre propriétaire.",
    };
  }
  return { allowed: true };
}

/** Révocation : jamais soi-même, jamais le dernier owner. */
export function canRevokeAdmin(params: {
  actorUserId: string;
  targetUserId: string;
  targetLevel: AdminLevel;
  activeOwners: number;
}): AdminDecision {
  if (params.actorUserId === params.targetUserId) {
    return { allowed: false, reason: "Vous ne pouvez pas révoquer votre propre accès." };
  }
  if (params.targetLevel === ADMIN_LEVELS.OWNER && params.activeOwners <= 1) {
    return {
      allowed: false,
      reason: "Impossible de révoquer le dernier propriétaire : nommez d'abord un autre propriétaire.",
    };
  }
  return { allowed: true };
}

export interface AdminValidation {
  ok: boolean;
  errors: string[];
  email?: string;
  level?: AdminLevel;
  permissions?: string[];
  notes?: string;
}

/** Validation d'une nomination / mise à jour (données bornées, §34). */
export function validateAdminInput(raw: {
  email?: unknown;
  level?: unknown;
  permissions?: unknown;
  notes?: unknown;
}): AdminValidation {
  const errors: string[] = [];

  const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push("Adresse e-mail invalide.");

  const level = isAdminLevel(raw.level) ? raw.level : ADMIN_LEVELS.SUPPORT;
  if (raw.level !== undefined && !isAdminLevel(raw.level)) {
    errors.push("Niveau d'administrateur inconnu.");
  }

  const permissions = Array.isArray(raw.permissions)
    ? raw.permissions.filter(
        (value): value is string =>
          typeof value === "string" && ADMIN_PERMISSIONS.includes(value),
      )
    : [];
  if (Array.isArray(raw.permissions) && permissions.length !== raw.permissions.length) {
    errors.push("Certaines permissions demandées ne sont pas reconnues.");
  }

  const notes = typeof raw.notes === "string" ? raw.notes.trim().slice(0, 500) : "";

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    email,
    level,
    permissions,
    notes: notes.length > 0 ? notes : undefined,
  };
}

/** Phrase affichée dans l'interface : qui peut quoi. */
export function describeAdminLevel(level: AdminLevel): string {
  const permissions = resolveAdminPermissions(level);
  return `${ADMIN_LEVEL_LABELS[level]} — ${permissions.length} permission(s) : ${permissions.join(", ")}.`;
}
