/**
 * IBXpress – Livraison : niveaux de livreur (§9).
 *
 * SOURCE DE VÉRITÉ : la table public.driver_levels (voir
 * prisma/sql/14_delivery_drivers.sql). Les valeurs ci-dessous en sont le reflet
 * exact et servent :
 *  - de valeur de repli si la base n'est pas encore migrée,
 *  - de référence unique pour les tests.
 *
 * Ne JAMAIS dupliquer ces montants ailleurs dans l'application : pour changer
 * une limite, modifier la table (ou ces valeurs PUIS la table).
 */

import type { DriverLevelDefinition } from "./types";

export const DRIVER_LEVELS: readonly DriverLevelDefinition[] = [
  {
    level: 1,
    code: "new",
    name: "Nouveau",
    maxParcelValue: 50_000,
    maxActiveDeliveries: 1,
    maxWeightKg: 20,
    allowedZones: ["TG-MARITIME"],
    requiredVerificationLevel: 0,
    canHandleFragile: false,
  },
  {
    level: 2,
    code: "verified",
    name: "Vérifié",
    maxParcelValue: 200_000,
    maxActiveDeliveries: 2,
    maxWeightKg: 50,
    allowedZones: ["TG-MARITIME", "TG-PLATEAUX", "TG-CENTRALE"],
    requiredVerificationLevel: 1,
    canHandleFragile: false,
  },
  {
    level: 3,
    code: "experienced",
    name: "Expérimenté",
    maxParcelValue: 500_000,
    maxActiveDeliveries: 3,
    maxWeightKg: 150,
    allowedZones: null,
    requiredVerificationLevel: 2,
    canHandleFragile: true,
  },
  {
    level: 4,
    code: "premium",
    name: "Premium",
    maxParcelValue: 1_500_000,
    maxActiveDeliveries: 5,
    maxWeightKg: null,
    allowedZones: null,
    requiredVerificationLevel: 3,
    canHandleFragile: true,
  },
];

export const DEFAULT_DRIVER_LEVEL = 1;

/** Niveau minimal exigé pour transporter des produits fragiles. */
export const MIN_LEVEL_FOR_FRAGILE = 3;

function defineDriverLevel(level: DriverLevelDefinition): DriverLevelDefinition {
  return level;
}

export const DRIVER_LEVEL_DEFINITIONS: readonly DriverLevelDefinition[] =
  DRIVER_LEVELS.map(defineDriverLevel);

/** Récupère la définition d'un niveau, ou null si le niveau est inconnu. */
export function getDriverLevelDefinition(level: number): DriverLevelDefinition | null {
  const found = DRIVER_LEVELS.find((definition) => definition.level === level);
  return found ? { ...found } : null;
}
