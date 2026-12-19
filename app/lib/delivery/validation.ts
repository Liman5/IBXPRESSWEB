/**
 * IBXpress – Livraison : validation des entrées (§33).
 *
 * REGLE : le serveur ne fait JAMAIS confiance aux données du frontend.
 * Ces validateurs sont exécutés dans les Route Handlers avant toute écriture.
 *
 * `sellerId` n'est jamais lu depuis la requête : il est TOUJOURS injecté par
 * l'API à partir du compte authentifié (voir app/lib/supabaseServer.ts).
 *
 * Module PUR, couvert par tests/delivery/validation.test.ts.
 */

import {
  COVERAGE_LEVELS,
  DELIVERY_MODES,
  DELIVERY_RATE_MODELS,
  DRIVER_STATUS,
  MISSION_MODES,
  type CoverageLevel,
  type DeliveryMode,
  type DeliveryRateModel,
  type DriverStatus,
} from "./constants";
import { MISSION_ACTIONS, type MissionAction } from "./missionPermissions";
import { isDriverDocumentType, type DriverDocumentType } from "./driverDocuments";
import { isDriverStatus } from "./driverWorkflow";
import type {
  DeliveryRate,
  DeliveryZone,
  SellerDeliverySettings,
  SellerPickupPoint,
  ValidationResult,
} from "./types";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const PHONE_RE = /^[+0-9][0-9\s().-]{5,24}$/;

const MODE_VALUES: readonly string[] = Object.values(DELIVERY_MODES);
const RATE_MODEL_VALUES: readonly string[] = Object.values(DELIVERY_RATE_MODELS);
const COVERAGE_VALUES: readonly string[] = Object.values(COVERAGE_LEVELS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) return null;
  return trimmed;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Montant positif ou null. */
function optionalAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = num(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function uuidOrNull(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function optionalInt(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = num(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

/** Nombre signé optionnel (lat/lng : peuvent être négatifs). */
function optionalSigned(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return num(value);
}

function toMode(value: unknown): DeliveryMode | null {
  return typeof value === "string" && MODE_VALUES.includes(value) ? (value as DeliveryMode) : null;
}

function toRateModel(value: unknown): DeliveryRateModel | null {
  return typeof value === "string" && RATE_MODEL_VALUES.includes(value)
    ? (value as DeliveryRateModel)
    : null;
}

function toCoverage(value: unknown): CoverageLevel | null {
  return typeof value === "string" && COVERAGE_VALUES.includes(value)
    ? (value as CoverageLevel)
    : null;
}

function toCountry(value: unknown, fallback: string): string | null {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  return COUNTRY_RE.test(upper) ? upper : null;
}

/* ─────────────── Paramètres de livraison du vendeur (§2) ─────────────────── */

export function validateSellerDeliverySettings(
  payload: unknown,
  sellerId: string,
): ValidationResult<SellerDeliverySettings> {
  if (!UUID_RE.test(sellerId)) {
    return { ok: false, errors: ["Vendeur invalide."] };
  }
  if (!isRecord(payload)) {
    return { ok: false, errors: ["Données invalides."] };
  }

  const errors: string[] = [];

  const rawModes = Array.isArray(payload.enabledModes) ? payload.enabledModes : [];
  const enabledModes: DeliveryMode[] = [];
  for (const raw of rawModes) {
    const mode = toMode(raw);
    if (!mode) {
      errors.push(`Mode de livraison inconnu : ${String(raw)}`);
      continue;
    }
    if (!enabledModes.includes(mode)) enabledModes.push(mode);
  }
  if (enabledModes.length === 0) {
    errors.push("Sélectionnez au moins un mode de livraison.");
  }

  const defaultMode = toMode(payload.defaultMode) ?? enabledModes[0] ?? null;
  if (!defaultMode) {
    errors.push("Mode de livraison par défaut requis.");
  } else if (!enabledModes.includes(defaultMode)) {
    errors.push("Le mode par défaut doit faire partie des modes activés.");
  }

  const minDays = optionalInt(payload.minDays, 0, 90) ?? 1;
  const maxDays = optionalInt(payload.maxDays, 0, 90) ?? 5;
  if (maxDays < minDays) {
    errors.push("Le délai maximum doit être supérieur ou égal au délai minimum.");
  }

  const countryCode = toCountry(payload.countryCode, "TG");
  if (!countryCode) errors.push("Code pays invalide (2 lettres, ex : TG).");

  const rawCurrency =
    typeof payload.currency === "string" ? payload.currency.trim().toUpperCase() : "XOF";
  const currency = CURRENCY_RE.test(rawCurrency) ? rawCurrency : null;
  if (!currency) errors.push("Devise invalide (3 lettres, ex : XOF).");

  if (errors.length > 0) return { ok: false, errors };
  if (!defaultMode || !countryCode || !currency) {
    return { ok: false, errors: ["Données invalides."] };
  }

  const value: SellerDeliverySettings = {
    sellerId,
    enabledModes,
    defaultMode,
    supportsLocal: bool(payload.supportsLocal, true),
    supportsNational: bool(payload.supportsNational, false),
    supportsInternational: bool(payload.supportsInternational, false),
    countryCode,
    currency,
    minDays,
    maxDays,
    freeDeliveryAbove: optionalAmount(payload.freeDeliveryAbove),
    acceptsCod: bool(payload.acceptsCod, false),
    // ÉTAPE 1 : la zone où se trouve le vendeur (migration 60).
    baseCityId: uuidOrNull(payload.baseCityId),
    baseZoneCode: str(payload.baseZoneCode, 40),
  };

  return { ok: true, errors: [], value };
}

/* ───────────────────────────── Zones (§2, §6) ───────────────────────────── */

export function validateZoneInput(
  payload: unknown,
  sellerId: string,
): ValidationResult<DeliveryZone> {
  if (!UUID_RE.test(sellerId)) return { ok: false, errors: ["Vendeur invalide."] };
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const name = str(payload.name, 80);
  if (!name) errors.push("Nom de zone requis (80 caractères max).");

  const coverageLevel = toCoverage(payload.coverageLevel) ?? COVERAGE_LEVELS.LOCAL;
  const countryCode = toCountry(payload.countryCode, "TG");
  if (!countryCode) errors.push("Code pays invalide (2 lettres, ex : TG).");

  const minDays = optionalInt(payload.minDays, 0, 90);
  const maxDays = optionalInt(payload.maxDays, 0, 90);
  if (minDays !== null && maxDays !== null && maxDays < minDays) {
    errors.push("Le délai maximum doit être supérieur ou égal au délai minimum.");
  }

  if (errors.length > 0) return { ok: false, errors };
  if (!name || !countryCode) return { ok: false, errors: ["Données invalides."] };

  return {
    ok: true,
    errors: [],
    value: {
      id: uuidOrNull(payload.id) ?? "",
      sellerId,
      coverageLevel,
      countryCode,
      cityId: uuidOrNull(payload.cityId),
      name,
      zoneCode: str(payload.zoneCode, 40),
      minDays,
      maxDays,
      isActive: bool(payload.isActive, true),
    },
  };
}

/* ──────────────────── Tarifs de livraison (§3 : 5 modèles) ──────────────── */

export function validateRateInput(
  payload: unknown,
  sellerId: string,
): ValidationResult<DeliveryRate> {
  if (!UUID_RE.test(sellerId)) return { ok: false, errors: ["Vendeur invalide."] };
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const mode = toMode(payload.mode) ?? DELIVERY_MODES.IBXPRESS_DRIVER;
  const rateModel = toRateModel(payload.rateModel) ?? DELIVERY_RATE_MODELS.SELLER_FLAT;

  const rawCurrency =
    typeof payload.currency === "string" ? payload.currency.trim().toUpperCase() : "XOF";
  const currency = CURRENCY_RE.test(rawCurrency) ? rawCurrency : null;
  if (!currency) errors.push("Devise invalide (3 lettres, ex : XOF).");

  const flatAmount = optionalAmount(payload.flatAmount);
  const baseAmount = optionalAmount(payload.baseAmount);
  const pricePerKm = optionalAmount(payload.pricePerKm);
  const pricePerKg = optionalAmount(payload.pricePerKg);
  const minAmount = optionalAmount(payload.minAmount);
  const maxAmount = optionalAmount(payload.maxAmount);
  const maxWeightKg = optionalAmount(payload.maxWeightKg);
  const maxParcelValue = optionalAmount(payload.maxParcelValue);

  // Champs obligatoires selon le modèle (§3 : pas de prix supposé).
  if (rateModel === DELIVERY_RATE_MODELS.SELLER_FLAT || rateModel === DELIVERY_RATE_MODELS.ZONE) {
    if (!flatAmount || flatAmount <= 0) {
      errors.push("Montant de livraison requis (supérieur à 0).");
    }
  }
  if (rateModel === DELIVERY_RATE_MODELS.DISTANCE) {
    if (!baseAmount || baseAmount <= 0) {
      errors.push("Prix de base requis pour le tarif à la distance.");
    }
    if (!pricePerKm || pricePerKm <= 0) {
      errors.push("Prix au kilomètre requis pour le tarif à la distance.");
    }
  }

  if (minAmount !== null && maxAmount !== null && maxAmount < minAmount) {
    errors.push("Le montant maximum doit être supérieur ou égal au montant minimum.");
  }
  if (maxAmount !== null && flatAmount !== null && maxAmount < flatAmount) {
    errors.push("Le montant maximum ne peut pas être inférieur au montant de livraison.");
  }

  if (errors.length > 0) return { ok: false, errors };
  if (!currency) return { ok: false, errors: ["Devise invalide."] };

  return {
    ok: true,
    errors: [],
    value: {
      id: uuidOrNull(payload.id) ?? undefined,
      sellerId,
      zoneId: uuidOrNull(payload.zoneId),
      mode,
      rateModel,
      flatAmount,
      baseAmount,
      pricePerKm,
      pricePerKg,
      minAmount,
      maxAmount,
      maxWeightKg,
      maxParcelValue,
      currency,
      isActive: bool(payload.isActive, true),
    },
  };
}

/* ───────────────────── Point de collecte vendeur (§6) ───────────────────── */

export function validatePickupPointInput(
  payload: unknown,
  sellerId: string,
): ValidationResult<SellerPickupPoint> {
  if (!UUID_RE.test(sellerId)) return { ok: false, errors: ["Vendeur invalide."] };
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const label = str(payload.label, 80);
  if (!label) errors.push("Libellé du point de collecte requis.");

  const addressLine = str(payload.addressLine, 200);
  if (!addressLine) errors.push("Adresse de collecte requise.");

  const contactPhone = str(payload.contactPhone, 30);
  if (contactPhone && !PHONE_RE.test(contactPhone)) {
    errors.push("Numéro de téléphone de collecte invalide.");
  }

  const countryCode = toCountry(payload.countryCode, "TG");
  if (!countryCode) errors.push("Code pays invalide (2 lettres, ex : TG).");

  const lat = optionalSigned(payload.lat);
  const lng = optionalSigned(payload.lng);
  if (lat !== null && (lat < -90 || lat > 90)) errors.push("Latitude hors limites.");
  if (lng !== null && (lng < -180 || lng > 180)) errors.push("Longitude hors limites.");

  if (errors.length > 0) return { ok: false, errors };
  if (!label || !addressLine || !countryCode) {
    return { ok: false, errors: ["Données invalides."] };
  }

  return {
    ok: true,
    errors: [],
    value: {
      id: uuidOrNull(payload.id) ?? undefined,
      sellerId,
      label,
      contactName: str(payload.contactName, 120),
      contactPhone,
      addressLine,
      city: str(payload.city, 80),
      countryCode,
      lat,
      lng,
      instructions: str(payload.instructions, 500),
      isDefault: bool(payload.isDefault, false),
      isActive: bool(payload.isActive, true),
    },
  };
}

/* ─────────── Candidature livreur (§8 : étapes 2, 3 et 5) ────────────────── */

const VEHICLE_TYPES = [
  "velo",
  "moto",
  "tricycle",
  "voiture",
  "camionnette",
  "camion",
  "pieton",
  "autre",
] as const;

export interface DriverApplicationVehicleValue {
  vehicleType: string;
  brand: string | null;
  model: string | null;
  plateNumber: string | null;
  capacityWeightKg: number | null;
}

export interface DriverApplicationValue {
  fullName: string;
  phone: string;
  city: string | null;
  countryCode: string;
  acceptedTerms: boolean;
  vehicle: DriverApplicationVehicleValue;
}

/**
 * Validation de la candidature livreur (informations personnelles, véhicule,
 * acceptation des conditions). L'identité de l'utilisateur n'est PAS lue ici :
 * elle est injectée par l'API depuis la session authentifiée.
 */
export function validateDriverApplicationInput(
  payload: unknown,
): ValidationResult<DriverApplicationValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const fullName = str(payload.fullName, 120);
  if (!fullName || fullName.length < 2) errors.push("Nom complet requis.");

  const phone = str(payload.phone, 30);
  if (!phone || !PHONE_RE.test(phone)) errors.push("Numéro de téléphone invalide.");

  const countryCode = toCountry(payload.countryCode, "TG");
  if (!countryCode) errors.push("Code pays invalide (2 lettres, ex : TG).");

  if (payload.acceptedTerms !== true) {
    errors.push("Vous devez accepter les conditions de service pour soumettre votre dossier.");
  }

  const rawVehicle = isRecord(payload.vehicle) ? payload.vehicle : null;
  if (!rawVehicle) {
    errors.push("Informations du véhicule requises.");
  }

  const vehicleType = rawVehicle ? str(rawVehicle.vehicleType, 20) : null;
  if (!rawVehicle || !vehicleType || !(VEHICLE_TYPES as readonly string[]).includes(vehicleType)) {
    errors.push("Type de véhicule invalide.");
  }

  let capacityWeightKg: number | null = null;
  if (rawVehicle) {
    const raw = rawVehicle.capacityWeightKg;
    if (raw !== undefined && raw !== null && raw !== "") {
      const parsed = num(raw);
      if (parsed === null || parsed < 0 || parsed > 100_000) {
        errors.push("Capacité du véhicule invalide (kg).");
      } else {
        capacityWeightKg = parsed;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  if (!fullName || !phone || !countryCode || !vehicleType || !rawVehicle) {
    return { ok: false, errors: ["Données invalides."] };
  }

  return {
    ok: true,
    errors: [],
    value: {
      fullName,
      phone,
      city: str(payload.city, 80),
      countryCode,
      acceptedTerms: true,
      vehicle: {
        vehicleType,
        brand: str(rawVehicle.brand, 60),
        model: str(rawVehicle.model, 60),
        plateNumber: str(rawVehicle.plateNumber, 20),
        capacityWeightKg,
      },
    },
  };
}

/* ───────────── Mise à jour du profil livreur (champs autorisés) ─────────── */

export interface DriverContactValue {
  phone: string | null;
  city: string | null;
  isAvailable: boolean | null;
}

/** Seuls ces champs sont modifiables par le livreur lui-même (§8). */
export function validateDriverContactInput(payload: unknown): ValidationResult<DriverContactValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const phone = payload.phone === undefined ? null : str(payload.phone, 30);
  if (phone !== null && !PHONE_RE.test(phone)) errors.push("Numéro de téléphone invalide.");

  const city = payload.city === undefined || payload.city === null ? null : str(payload.city, 80);
  if (payload.city !== undefined && payload.city !== null && payload.city !== "" && city === null) {
    errors.push("Ville invalide (80 caractères max).");
  }

  const isAvailable = typeof payload.isAvailable === "boolean" ? payload.isAvailable : null;

  if (errors.length > 0) return { ok: false, errors };

  return { ok: true, errors: [], value: { phone, city, isAvailable } };
}

/* ─────────────── Actions d'administration (§8 étape 7, §9, §30) ─────────── */

export interface DriverAdminActionValue {
  status: DriverStatus;
  /** Nouveau niveau (§9) ; null = laisser inchangé. */
  level: number | null;
  /** Nouveau niveau de vérification ; null = laisser inchangé. */
  verificationLevel: number | null;
  reviewNote: string | null;
}

/**
 * Action d'administration sur un livreur : approuver, demander une correction
 * (`pending`), rejeter, suspendre, réactiver, marquer comme expiré.
 * La légitimité de la transition est vérifiée par la machine d'état, pas ici.
 */
export function validateDriverAdminActionInput(
  payload: unknown,
): ValidationResult<DriverAdminActionValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const status = isDriverStatus(payload.status) ? payload.status : null;
  if (!status) errors.push("Statut de livreur invalide.");

  let level: number | null = null;
  if (payload.level !== undefined && payload.level !== null && payload.level !== "") {
    const parsed = num(payload.level);
    if (parsed === null || parsed < 1 || parsed > 10) {
      errors.push("Niveau de livreur invalide (1 à 10).");
    } else {
      level = Math.round(parsed);
    }
  }

  let verificationLevel: number | null = null;
  if (
    payload.verificationLevel !== undefined &&
    payload.verificationLevel !== null &&
    payload.verificationLevel !== ""
  ) {
    const parsed = num(payload.verificationLevel);
    if (parsed === null || parsed < 0 || parsed > 5) {
      errors.push("Niveau de vérification invalide (0 à 5).");
    } else {
      verificationLevel = Math.round(parsed);
    }
  }

  // Un refus ou une suspension doit toujours être motivé (§24, §30).
  const reviewNote = str(payload.reviewNote, 1000);
  if (
    (status === DRIVER_STATUS.REJECTED || status === DRIVER_STATUS.SUSPENDED) &&
    reviewNote === null
  ) {
    errors.push("Un motif est obligatoire pour refuser ou suspendre un livreur.");
  }

  if (errors.length > 0) return { ok: false, errors };
  if (!status) return { ok: false, errors: ["Statut de livreur invalide."] };

  return { ok: true, errors: [], value: { status, level, verificationLevel, reviewNote } };
}

/* ─────────────── Métadonnées d'un document livreur (§8 étape 4) ─────────── */

export interface DriverDocumentValue {
  docType: DriverDocumentType;
  expiresAt: string | null;
}

export function validateDriverDocumentMetaInput(
  payload: unknown,
): ValidationResult<DriverDocumentValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const docType = isDriverDocumentType(payload.docType) ? payload.docType : null;
  if (!docType) errors.push("Type de document invalide.");

  let expiresAt: string | null = null;
  if (payload.expiresAt !== undefined && payload.expiresAt !== null && payload.expiresAt !== "") {
    const raw = typeof payload.expiresAt === "string" ? payload.expiresAt : "";
    const parsedDate = new Date(raw);
    if (raw.length === 0 || Number.isNaN(parsedDate.getTime())) {
      errors.push("Date d'expiration invalide.");
    } else {
      expiresAt = parsedDate.toISOString();
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  if (!docType) return { ok: false, errors: ["Type de document invalide."] };

  return { ok: true, errors: [], value: { docType, expiresAt } };
}

/* ─────────────────── Création d'une mission (§6, §7) ────────────────────── */

export interface MissionCreateValue {
  orderId: string;
  /** Optionnel : déduit de la commande si elle n'a qu'un seul vendeur. */
  sellerId: string | null;
  mode: DeliveryMode;
  /**
   * E5 — « Je livre moi-même » : le VENDEUR exécute la livraison.
   * N'a de sens qu'avec le mode `seller_driver` ; aucun membre d'équipe n'est
   * créé (le serveur refuse l'option avec un autre mode).
   */
  selfDelivery: boolean;
  /**
   * E4 — Motif du CHANGEMENT de mode par rapport au choix du client.
   *
   * N'est utile que si `mode` diffère de `order_deliveries.mode` : le serveur
   * refuse alors un changement sans motif, et l'annonce à l'acheteur. Le mode de
   * référence reste celui que le client a payé.
   */
  modeOverrideReason: string | null;
  zoneId: string | null;
  rateId: string | null;
  pickupPointId: string | null;
  parcel: {
    description: string | null;
    value: number;
    weightKg: number | null;
    volumeLitres?: number | null;
    isFragile: boolean;
  };
  dropoff: {
    address: string;
    city: string | null;
    countryCode: string;
    /**
     * `true` = le pays a été fourni explicitement par l'appelant ; `false`/
     * absent = valeur par défaut, que l'adresse enregistrée de la commande peut
     * alors corriger (voir `completeDropoffFromAddress`).
     */
    countryProvided?: boolean;
    lat: number | null;
    lng: number | null;
    instructions: string | null;
    contactName: string | null;
    contactPhone: string | null;
  };
}

/**
 * Valide la demande de création d'une mission.
 * Le prix, le vendeur et le point de collecte ne sont JAMAIS fournis par le
 * client : le serveur les calcule/déduit lui-même (le vendeur peut seulement
 * être désigné lorsqu'une commande couvre plusieurs vendeurs).
 */
export function validateMissionCreateInput(payload: unknown): ValidationResult<MissionCreateValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const orderId = uuidOrNull(payload.orderId);
  if (!orderId) errors.push("Commande invalide.");

  const sellerId =
    payload.sellerId === undefined || payload.sellerId === null || payload.sellerId === ""
      ? null
      : uuidOrNull(payload.sellerId);
  if (payload.sellerId && !sellerId) errors.push("Vendeur invalide.");

  const mode = toMode(payload.mode);
  if (!mode || !MISSION_MODES.includes(mode)) {
    errors.push(
      "Mode de livraison invalide. Modes acceptés : livraison IBXpress, votre équipe, transporteur externe.",
    );
  }

  const rawParcel = isRecord(payload.parcel) ? payload.parcel : null;
  if (!rawParcel) errors.push("Informations du colis requises.");

  let parcelValue = 0;
  let volumeLitres: number | null = null;
  let parcelWeightKg: number | null = null;
  if (rawParcel) {
    const rawValue = rawParcel.value;
    if (rawValue !== undefined && rawValue !== null && rawValue !== "") {
      const parsed = num(rawValue);
      if (parsed === null || parsed < 0 || parsed > 100_000_000) {
        errors.push("Valeur déclarée du colis invalide.");
      } else {
        parcelValue = parsed;
      }
    }

    if (rawParcel.volumeLitres!=null && rawParcel.volumeLitres!=="") {
      volumeLitres=num(rawParcel.volumeLitres);
      if(volumeLitres===null||volumeLitres<0.001||volumeLitres>1_000_000) errors.push("Volume du colis invalide (litres).");
    }
    if (rawParcel.weightKg !== undefined && rawParcel.weightKg !== null && rawParcel.weightKg !== "") {
      const parsed = num(rawParcel.weightKg);
      if (parsed === null || parsed <= 0 || parsed > 5_000) {
        errors.push("Poids du colis invalide (kg).");
      } else {
        parcelWeightKg = parsed;
      }
    }
  }

  const rawDropoff = isRecord(payload.dropoff) ? payload.dropoff : null;
  if (!rawDropoff) errors.push("Adresse de livraison requise.");

  const address = rawDropoff ? str(rawDropoff.address, 200) : null;
  // L'adresse définie par l'acheteur est reprise TELLE QUELLE : seule son
  // absence est refusée. Une adresse courte (« Lomé ») reste livrable — c'est
  // l'adresse enregistrée par l'acheteur, pas au vendeur de la réécrire.
  if (!address) {
    errors.push("Adresse de livraison requise.");
  }

  // Le pays fourni explicitement est distingué de la valeur par défaut : sans
  // pays dans la requête, l'adresse enregistrée de la commande fait foi.
  const rawCountry = rawDropoff ? str(rawDropoff.countryCode, 2) : null;
  const countryCode = toCountry(rawCountry ?? undefined, "TG");
  if (!countryCode) errors.push("Code pays de livraison invalide (2 lettres).");

  const dropPhone = rawDropoff ? str(rawDropoff.contactPhone, 30) : null;
  if (dropPhone && !PHONE_RE.test(dropPhone)) errors.push("Téléphone de livraison invalide.");

  const lat = rawDropoff ? optionalSigned(rawDropoff.lat) : null;
  const lng = rawDropoff ? optionalSigned(rawDropoff.lng) : null;
  if (lat !== null && (lat < -90 || lat > 90)) errors.push("Latitude de livraison hors limites.");
  if (lng !== null && (lng < -180 || lng > 180)) errors.push("Longitude de livraison hors limites.");

  if (errors.length > 0) return { ok: false, errors };
  if (!orderId || !mode || !rawParcel || !rawDropoff || !address || !countryCode) {
    return { ok: false, errors: ["Données invalides."] };
  }

  return {
    ok: true,
    errors: [],
    value: {
      orderId,
      sellerId,
      mode,
      selfDelivery: payload.selfDelivery === true,
      modeOverrideReason: str(payload.modeOverrideReason, 300),
      zoneId: uuidOrNull(payload.zoneId),
      rateId: uuidOrNull(payload.rateId),
      pickupPointId: uuidOrNull(payload.pickupPointId),
      parcel: {
        description: str(rawParcel.description, 200),
        value: parcelValue,
        weightKg: parcelWeightKg,
        ...(volumeLitres!==null?{volumeLitres}:{}),
        isFragile: rawParcel.isFragile === true,
      },
      dropoff: {
        address,
        city: str(rawDropoff.city, 80),
        countryCode,
        countryProvided: rawCountry !== null && rawCountry.length > 0,
        lat,
        lng,
        instructions: str(rawDropoff.instructions, 500),
        contactName: str(rawDropoff.contactName, 120),
        contactPhone: dropPhone,
      },
    },
  };
}

/* ───────────────── Action sur une mission (§33) ─────────────────────────── */

export interface MissionActionValue {
  action: MissionAction;
  quoteAmount: number | null;
  reason: string | null;
}

export function validateMissionActionInput(payload: unknown): ValidationResult<MissionActionValue> {
  if (!isRecord(payload)) return { ok: false, errors: ["Données invalides."] };

  const errors: string[] = [];

  const rawAction = typeof payload.action === "string" ? payload.action : "";
  const action = (Object.values(MISSION_ACTIONS) as readonly string[]).includes(rawAction)
    ? (rawAction as MissionAction)
    : null;
  if (!action) errors.push("Action inconnue.");

  let quoteAmount: number | null = null;
  if (
    payload.quoteAmount !== undefined &&
    payload.quoteAmount !== null &&
    payload.quoteAmount !== ""
  ) {
    const parsed = num(payload.quoteAmount);
    if (parsed === null || parsed <= 0 || parsed > 100_000_000) {
      errors.push("Montant du devis invalide.");
    } else {
      quoteAmount = parsed;
    }
  }

  const reason = str(payload.reason, 500);

  if (errors.length > 0) return { ok: false, errors };
  if (!action) return { ok: false, errors: ["Action inconnue."] };

  return { ok: true, errors: [], value: { action, quoteAmount, reason } };
}
