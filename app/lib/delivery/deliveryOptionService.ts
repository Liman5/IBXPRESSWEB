/**
 * IBXpress – Livraison : options réellement proposées par les vendeurs
 * (SERVEUR UNIQUEMENT).
 *
 * CE QUE FAIT CE MODULE
 *   1. pour chaque vendeur : ses modes activés, son point de collecte, ses
 *      zones et ses lignes tarifaires (base de données, jamais un barème codé) ;
 *   2. la DISTANCE vendeur → acheteur, calculée par le fournisseur
 *      cartographique (ou une approximation clairement étiquetée) ;
 *   3. le prix de chaque mode, calculé par `computeDeliveryFee` ;
 *   4. une formulation honnête : « Prix fixe », « Livraison estimée » ou
 *      « Sur devis » — jamais un montant incertain présenté comme définitif.
 *
 * IBXpress ne décide d'aucun prix : il outille le vendeur et informe l'acheteur.
 */

import { assertDbOk } from "../supabaseServer";
import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_MODES, MODES_REQUIRING_MISSION, type DeliveryMode } from "./constants";
import { buildDeliveryOption, type DeliveryOption } from "./deliveryOptions";
import { mapRateRow } from "./mappers";
import { estimateTrip, type TripDistance } from "./tripDistance";
import type { ServiceClient } from "./missionService";
import type { DeliveryRate } from "./types";

type DbRow = Record<string, unknown>;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Coordonnées utilisables, ou `null`.
 *
 * (0,0) est au large du golfe de Guinée : c'est presque toujours une position
 * « vide » écrite par erreur. La prendre pour une vraie position produisait une
 * distance de 0 km — donc un prix faux.
 */
function validPoint(lat: number | null, lng: number | null): { lat: number; lng: number } | null {
  if (lat === null || lng === null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export interface DeliveryDestination {
  lat: number | null;
  lng: number | null;
  city: string | null;
  countryCode: string | null;
}

/**
 * La zone porte-t-elle la ville de livraison ?
 *
 * Deux conventions cohabitent :
 *   * le nom EST la ville ou le code de zone (« Lomé », « TG-MARITIME ») ;
 *   * le nom suit « <zone du vendeur> - <zone desservie> » (refonte des zones
 *     de couverture : « Lomé - Agoè »).
 */
export function zoneMatchesCity(name: string, destinationCity: string): boolean {
  const label = name.trim().toLowerCase();
  if (label.length === 0) return false;
  if (label === destinationCity) return true;

  const parts = label.split(" - ");
  if (parts.length < 2) return false;
  return parts.slice(1).join(" - ").trim() === destinationCity;
}

export interface SellerDeliveryOptions {
  sellerId: string;
  shopName: string | null;
  currency: string;
  /** Pays depuis lequel le vendeur expédie : proposé comme destination possible. */
  countryCode: string;
  /** Ville du point de collecte : « départ » de la livraison. */
  pickupCity: string | null;
  /** Distance vendeur → acheteur, si elle a pu être calculée. */
  distance: TripDistance | null;
  /** Le vendeur sert-il ce pays / cette destination ? */
  servesDestination: boolean;
  reason: string | null;
  /** Le vendeur accepte-t-il le paiement à la livraison ? (spec §21) */
  acceptsCod: boolean;
  /**
   * Aucun TARIF APPLICABLE pour cette destination (hors zone couverte, aucun
   * tarif configuré, ou tarif inutilisable).
   *
   * Ce n'est PAS une méthode de réception : le client ne peut pas commander une
   * livraison à un prix qui n'existe pas. Il lui reste le **devis** (messagerie)
   * ou le retrait chez le vendeur.
   */
  requiresQuote: boolean;
  /**
   * Un tarif FERME existe-t-il pour « Livraison » ? C'est ce qui autorise le
   * client à payer une livraison. `false` ⇒ seule la demande de devis est
   * possible (jamais un faux prix, jamais une commande sans livraison définie).
   */
  hasApplicableTariff: boolean;
  /**
   * Produits du panier appartenant à CE vendeur : le panier regroupe l'affichage
   * par vendeur (« Comment souhaitez-vous recevoir ce produit ? »).
   */
  productIds: string[];
  /**
   * Zones desservies par le vendeur, AVEC leur tarif (spec §7) : le client doit
   * pouvoir voir les zones disponibles et leurs prix, puis choisir la sienne.
   * Le serveur reste la source de vérité pour le montant appliqué.
   */
  zones: {
    id: string;
    name: string;
    /** Tarif de la zone pour le mode de livraison proposé (null = sur devis). */
    amount: number | null;
    currency: string;
    priceKind: "fixed" | "estimated" | "quote";
    /** Zone reconnue automatiquement d'après l'adresse du client. */
    matched: boolean;
  }[];
  /**
   * Configuration du vendeur AU MOMENT du calcul (spec §23) : conservée sur la
   * commande, elle explique le prix des mois plus tard, même si le vendeur a
   * tout changé depuis.
   */
  configurationSnapshot: Record<string, unknown>;
  options: DeliveryOption[];
}

export interface DeliveryOptionsResult {
  destination: DeliveryDestination;
  sellers: SellerDeliveryOptions[];
}

/**
 * Options de livraison des vendeurs demandés, pour UNE destination.
 *
 * `productAmountBySeller` sert au seuil de « livraison offerte » configuré par
 * le vendeur ; sans montant connu, le seuil n'est pas appliqué (jamais deviné).
 */
export async function listDeliveryOptions(
  supabase: ServiceClient,
  params: {
    sellerIds: string[];
    destination: DeliveryDestination;
    productAmountBySeller?: Record<string, number>;
    /** Produits du panier appartenant à chaque vendeur (regroupement du panier). */
    productIdsBySeller?: Record<string, string[]>;
    /** Pays de livraison choisi par le client, par vendeur (spec §6). */
    countryCodeBySeller?: Record<string, string | null>;
    /** Poids total du colis, par vendeur (produits pesés au catalogue). */
    weightKgBySeller?: Record<string, number | null>;
    /**
     * Zone CHOISIE par le client, par vendeur (spec §7). Elle prend le pas sur
     * la zone devinée d'après la ville — après vérification qu'elle appartient
     * bien à ce vendeur.
     */
    zoneIdBySeller?: Record<string, string | null>;
    weightKg?: number | null;
    parcelValue?: number | null;
  },
): Promise<DeliveryOptionsResult> {
  const sellerIds = [...new Set(params.sellerIds.filter((id) => typeof id === "string" && id.length > 0))];
  const destination = params.destination;

  if (sellerIds.length === 0) {
    return { destination, sellers: [] };
  }

  const [sellersRes, settingsRes, pointsRes, zonesRes, ratesRes] = await Promise.all([
    supabase.from("seller_profiles").select("id, shop_name, country").in("id", sellerIds),
    supabase.from("seller_delivery_settings").select("*").in("seller_id", sellerIds),
    supabase
      .from("seller_pickup_points")
      .select("id, seller_id, address_line, city, country_code, lat, lng, is_default, is_active")
      .in("seller_id", sellerIds)
      .eq("is_active", true)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase.from("delivery_zones").select("*").in("seller_id", sellerIds).eq("is_active", true),
    supabase.from("delivery_rates").select("*").in("seller_id", sellerIds).eq("is_active", true),
  ]);

  assertDbOk(sellersRes.error, "seller_profiles");
  assertDbOk(settingsRes.error, "seller_delivery_settings");
  assertDbOk(pointsRes.error, "seller_pickup_points");
  assertDbOk(zonesRes.error, "delivery_zones");
  assertDbOk(ratesRes.error, "delivery_rates");

  const sellerById = new Map<string, DbRow>(
    ((sellersRes.data ?? []) as DbRow[]).map((row) => [String(row.id), row]),
  );
  const settingsBySeller = new Map<string, DbRow>(
    ((settingsRes.data ?? []) as DbRow[]).map((row) => [String(row.seller_id), row]),
  );

  const pointBySeller = new Map<string, DbRow>();
  for (const row of (pointsRes.data ?? []) as DbRow[]) {
    const sellerId = String(row.seller_id);
    if (!pointBySeller.has(sellerId)) pointBySeller.set(sellerId, row);
  }

  // Zones : le nom de la ville permet de rattacher l'adresse du client à une zone.
  const zones = (zonesRes.data ?? []) as DbRow[];
  const cityIds = [...new Set(zones.map((row) => asString(row.city_id)).filter((id) => id.length > 0))];
  const cityById = new Map<string, string>();

  if (cityIds.length > 0) {
    const citiesRes = await supabase.from("delivery_cities").select("id, name").in("id", cityIds);
    assertDbOk(citiesRes.error, "delivery_cities");
    for (const row of (citiesRes.data ?? []) as DbRow[]) {
      cityById.set(String(row.id), asString(row.name));
    }
  }

  const rates = ((ratesRes.data ?? []) as DbRow[]).map(mapRateRow);
  const destinationCity = (destination.city ?? "").trim().toLowerCase();

  const sellers: SellerDeliveryOptions[] = [];

  for (const sellerId of sellerIds) {
    const settings = settingsBySeller.get(sellerId) ?? null;
    const seller = sellerById.get(sellerId) ?? null;
    const point = pointBySeller.get(sellerId) ?? null;

    const enabledModes = (Array.isArray(settings?.enabled_modes)
      ? (settings?.enabled_modes as unknown[])
      : []
    ).map((mode) => String(mode)) as DeliveryMode[];

    const currency = asString(settings?.currency, DELIVERY_CONFIG.defaultCurrency);
    const sellerCountry = asString(settings?.country_code, DELIVERY_CONFIG.defaultCountryCode);
    const productAmount = params.productAmountBySeller?.[sellerId] ?? 0;
    const freeAbove = asNumber(settings?.free_delivery_above);

    /**
     * PAYS DE LIVRAISON (spec §6) : le client peut choisir le pays de destination
     * AVANT de payer. Le pays choisi pour ce vendeur prime sur celui de l'adresse
     * enregistrée — c'est lui qui décide si le vendeur dessert la destination.
     */
    const requestedCountry = (params.countryCodeBySeller?.[sellerId] ?? null)
      ? String(params.countryCodeBySeller?.[sellerId]).trim().toUpperCase()
      : null;
    const effectiveCountry = requestedCountry ?? destination.countryCode;

    // Zones de CE vendeur, puis celles qui concernent le pays de destination :
    //   * zone locale / nationale → `country_code` = pays du vendeur ;
    //   * zone internationale      → `country_code` = pays DESSERVI.
    // Sans ce filtre, un acheteur togolais se verrait proposer « Lomé - Bénin ».
    const sellerZones = zones.filter((row) => asString(row.seller_id) === sellerId);
    const destinationZones =
      effectiveCountry === null
        ? sellerZones
        : sellerZones.filter((row) => asString(row.country_code) === effectiveCountry);

    /**
     * Le vendeur dessert-il cette destination ?
     *   * oui s'il n'y a pas de pays de destination connu ;
     *   * oui pour son propre pays ;
     *   * oui s'il a déclaré une zone (locale, nationale ou internationale)
     *     portant ce pays — c'est exactement ce que la refonte permet.
     */
    const servesDestination =
      effectiveCountry === null ||
      effectiveCountry === sellerCountry ||
      destinationZones.length > 0;

    // Zone du client chez CE vendeur : la zone CHOISIE prime, sinon même ville.
    const requestedZoneId = params.zoneIdBySeller?.[sellerId] ?? null;
    const requestedZone =
      requestedZoneId && destinationZones.some((row) => String(row.id) === requestedZoneId)
        ? destinationZones.find((row) => String(row.id) === requestedZoneId) ?? null
        : null;

    const requestedCityMatch =
      destinationCity.length > 0
        ? destinationZones.find((row) => {
            const cityId = asString(row.city_id);
            const cityName = cityId.length > 0 ? (cityById.get(cityId) ?? "") : "";
            if (cityName.length > 0 && cityName.trim().toLowerCase() === destinationCity) return true;
            // Le nom porte la ville : « Agoè » ou « Lomé - Agoè ».
            return zoneMatchesCity(asString(row.name), destinationCity);
          }) ?? null
        : null;

    const matchingZone = requestedZone ?? requestedCityMatch;

    const pickupPoint = point === null ? null : validPoint(asNumber(point.lat), asNumber(point.lng));

    // La distance n'a de sens que pour une livraison : au retrait, le client
    // vient chercher le colis, il n'y a rien à parcourir.
    // La distance ne sert qu'aux modes où le vendeur fait déplacer un colis :
    // au retrait, au point relais et au mode « contacter le vendeur », il n'y a
    // rien à mesurer (et donc rien à facturer au kilomètre).
    const needsDistance = enabledModes.some(
      (mode) =>
        mode !== DELIVERY_MODES.SELLER_PICKUP &&
        mode !== DELIVERY_MODES.PICKUP_POINT &&
        mode !== DELIVERY_MODES.CONTACT_SELLER,
    );

    const destinationPoint = validPoint(destination.lat, destination.lng);

    const distance =
      needsDistance && destinationPoint
        ? await estimateTrip(pickupPoint, destinationPoint)
        : null;

    /**
     * OPTIONS VUES PAR LE CLIENT (spec §9).
     *
     * Le client ne choisit pas « réseau IBXpress / équipe du vendeur /
     * transporteur » : ces modes disent COMMENT le vendeur organise sa
     * livraison, pas ce que le client reçoit. On construit donc des MÉTHODES DE
     * RÉCEPTION, chacune portant son mode d'exécution réel :
     *
     *   * contacter le vendeur pour la livraison (devis) — toujours proposé ;
     *   * livraison par zone (si le vendeur a des zones tarifées) ;
     *   * retrait chez le vendeur (gratuit).
     *
     * « Livraison à mon adresse » n'est plus une ligne à part : un tarif général
     * ne se choisit pas seul, il se convient avec le vendeur (ou se lit dans les
     * zones). Le mode reste calculé ci-dessus pour que le serveur sache exécuter
     * une livraison une fois le prix convenu.
     */
    const buildOption = (mode: DeliveryMode, zone: DbRow | null, kind?: DeliveryOption["kind"]) => {
      const modeRates = rates.filter((rate) => rate.sellerId === sellerId && rate.mode === mode);
      const rate =
        (zone
          ? modeRates.find((row) => row.zoneId !== null && row.zoneId === String(zone.id))
          : null) ??
        modeRates.find((row) => row.zoneId === null) ??
        null;

      return buildDeliveryOption({
        sellerId,
        mode,
        rate,
        kind,
        zoneId: zone ? String(zone.id) : null,
        zoneName: zone ? asString(zone.name) : null,
        distanceKm: distance ? distance.distanceKm : null,
        distanceApproximate: distance ? distance.approximate : false,
        distanceLabel: distance ? distance.label : null,
        durationMinutes: distance ? distance.durationMinutes : null,
        weightKg: params.weightKgBySeller?.[sellerId] ?? params.weightKg ?? null,
        parcelValue: params.parcelValue ?? null,
        productAmount,
        freeDeliveryAbove: freeAbove,
        enabled: true,
      });
    };

    // Tarifs de zone du vendeur (ils deviennent une méthode à part entière).
    const zoneRates = rates.filter((rate) => rate.sellerId === sellerId && rate.zoneId !== null);
    const zoneOptions = destinationZones
      .map((zone) => {
        const option = buildOption(
          (zoneRates.find((rate) => rate.zoneId === String(zone.id))?.mode ??
            DELIVERY_MODES.IBXPRESS_DRIVER) as DeliveryMode,
          zone,
          "zone",
        );
        return { zone, option };
      })
      .filter((entry) => entry.option.amount !== null)
      .sort((a, b) => (a.option.amount ?? 0) - (b.option.amount ?? 0));

    const deliveryModes = enabledModes.filter((mode) =>
      (MODES_REQUIRING_MISSION as readonly string[]).includes(mode),
    );

    /** Une seule méthode de livraison : le client ne choisit pas l'exécutant. */
    let deliveryOption: DeliveryOption | null = null;

    if (zoneOptions.length > 0) {
      // Les zones sont proposées : la zone reconnue est présélectionnée, sinon
      // la moins chère — le client choisit, le serveur applique.
      const matched =
        zoneOptions.find((entry) => matchingZone && String(matchingZone.id) === String(entry.zone.id)) ??
        zoneOptions[0];

      deliveryOption = matched.option;
    } else {
      for (const mode of deliveryModes) {
        const candidate = buildOption(mode, null);
        if (candidate.amount !== null) {
          deliveryOption = candidate;
          break;
        }
      }
    }

    const pickupOption = enabledModes.includes(DELIVERY_MODES.SELLER_PICKUP)
      ? buildOption(DELIVERY_MODES.SELLER_PICKUP, null)
      : null;

    const relayOption = enabledModes.includes(DELIVERY_MODES.PICKUP_POINT)
      ? buildOption(DELIVERY_MODES.PICKUP_POINT, null)
      : null;
    /* Le point relais reste calculé mais n'est PROPOSÉ au client que si un relais
       est réellement opérationnel — aucun ne l'est aujourd'hui. Il n'entre donc
       pas dans `options` (voir E12 : réseau de relais à activer ou à masquer). */
    void relayOption;

    /**
     * MÉTHODES PROPOSÉES AU CLIENT — deux seulement.
     *
     *   * « Livraison » (le tarif vient du vendeur : zone ou forfait) ;
     *   * « Retrait chez le vendeur » (gratuit).
     *
     * Le DEVIS n'est plus une méthode : c'est une conversation avec le vendeur,
     * ouverte par un bouton dédié (`contact_seller` n'est jamais enregistré comme
     * mode d'expédition — l'ancien comportement violait la contrainte SQL de
     * `order_deliveries` et créait des commandes sans livraison définie).
     *
     * Le point relais n'est pas proposé non plus tant qu'aucun relais
     * n'est réellement opérationnel (voir migration et panneau d'administration).
     */
    const options: DeliveryOption[] = [
      ...(deliveryOption ? [deliveryOption] : []),
      ...(pickupOption ? [pickupOption] : []),
    ];

    /**
     * Y a-t-il un TARIF APPLICABLE pour « Livraison » ?
     *
     * Applicable = un VRAI montant que le vendeur a défini (zone ou forfait),
     * donc `priceKind === "fixed"`. Un montant calculé au kilomètre reste une
     * **estimation IBXpress** : il est affiché à part, il n'autorise pas le
     * paiement. Sans tarif applicable, le client demande un devis.
     */
    const hasApplicableTariff =
      deliveryOption !== null &&
      deliveryOption.amount !== null &&
      deliveryOption.priceKind === "fixed";

    const requiresQuote = !hasApplicableTariff;

    sellers.push({
      sellerId,
      productIds: params.productIdsBySeller?.[sellerId] ?? [],
      shopName: seller ? (seller.shop_name as string | null) ?? null : null,
      currency,
      countryCode: sellerCountry,
      pickupCity: point ? (point.city as string | null) ?? null : null,
      distance,
      servesDestination,
      reason: servesDestination ? null : `Ce vendeur ne livre pas vers ${effectiveCountry}.`,
      acceptsCod: settings?.accepts_cod === true,
      requiresQuote,
      hasApplicableTariff,
      zones: zoneOptions.map((entry) => ({
        id: String(entry.zone.id),
        name: asString(entry.zone.name, "Zone"),
        amount: entry.option.amount,
        currency: entry.option.currency,
        priceKind: entry.option.priceKind,
        matched: matchingZone ? String(matchingZone.id) === String(entry.zone.id) : false,
      })),
      configurationSnapshot: {
        enabledModes,
        currency,
        countryCode: sellerCountry,
        freeDeliveryAbove: freeAbove,
        acceptsCod: settings?.accepts_cod === true,
        requiresQuote,
        /** Le vendeur a-t-il explicitement activé « contacter le vendeur » ? */
        contactSellerEnabled: enabledModes.includes(DELIVERY_MODES.CONTACT_SELLER),
        defaultMode: settings?.default_mode ?? null,
        pickupCity: point ? (point.city as string | null) ?? null : null,
        capturedAt: new Date().toISOString(),
      },
      options: servesDestination ? options : [],
    });
  }

  return { destination, sellers };
}

