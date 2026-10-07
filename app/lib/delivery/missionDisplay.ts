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
