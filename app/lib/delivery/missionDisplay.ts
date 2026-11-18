/**
 * IBXpress – Livraison : formulation des informations affichées au livreur.
 *
 * Ces textes partent tels quels dans l'interface : ils ne doivent JAMAIS
 * produire « ±null m », un séparateur orphelin ou une précision à 0 m — toutes
 * les adresses n'ayant pas été mesurées par l'acheteur, l'absence
 * d'information doit rester silencieuse.
 */

/** Ce dont dispose une adresse de livraison (snapshot, migration 50). */
export interface DropoffDetailsSource {
  formattedAddress?: string | null;
  accuracyM?: number | null;
}

/**
 * Complément d'adresse utile pendant la course :
 *   - l'adresse reconnue par le géocodage (« Rue 12, Bè, Lomé, Togo ») ;
 *   - la précision de la mesure GPS de l'acheteur (« ±12 m »).
 *
 * Renvoie une chaîne vide quand aucune des deux n'est connue.
 */
export function describeDropoffDetails(dropoff: DropoffDetailsSource): string {
  const parts: string[] = [];

  const formatted = (dropoff.formattedAddress ?? "").trim();
  if (formatted.length > 0) parts.push(`Adresse reconnue : ${formatted}`);

  const accuracy = dropoff.accuracyM;
  if (typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy > 0) {
    parts.push(`position mesurée à ±${Math.round(accuracy)} m`);
  }

  return parts.join(" · ");
}

/**
 * Zone approximative d'une étape, AVANT acceptation de la mission.
 *
 * L'adresse exacte n'est pas transmise tant que le livreur n'a pas accepté :
 * seul le repère large (ville) est connu. On ne laisse donc jamais un texte vide
 * à l'écran — « Zone à préciser » dit exactement ce que le système sait.
 */
export function describeApproximateZone(place: {
  city?: string | null;
  address?: string | null;
}): string {
  const city = (place.city ?? "").trim();
  if (city.length > 0) return city;

  // Adresse encore disponible (mission acceptée) : on la garde telle quelle.
  const address = (place.address ?? "").trim();
  if (address.length > 0) return address;

  return "Zone à préciser";
}

