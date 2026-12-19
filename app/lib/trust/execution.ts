export const progressLabels: Record<string, string> = {
  requested: "En attente d’exécution",
  reserved: "Montant réservé",
  submitted: "Transmis au prestataire",
  failed: "Échec confirmé, montant maintenu en réserve",
  retry: "Reprise demandée",
  confirmed: "Exécution confirmée",
  cancelled: "Annulée",
  active: "Mesure active",
  restored: "Mesure levée",
  in_transit: "En cours de transport",
  received: "Réception enregistrée",
};
export type Execution = {
  status: string;
  revision: number;
  due_at: string | null;
  route: string;
};
export function nextStep(r: Execution) {
  switch (r.status) {
    case "reserved":
    case "retry":
      return ["submit", "Vérifier le justificatif de transmission"];
    case "submitted":
      return ["reconcile", "Vérifier le règlement"];
    case "failed":
      return ["retry", "Demander une reprise"];
    case "active":
      return ["restore", "Lever la mesure"];
    case "in_transit":
      return ["receive", "Enregistrer la réception"];
    case "received":
      return ["finish", "Confirmer la fin du traitement"];
    case "requested":
      switch (r.route) {
        case "original":
          return ["reserve", "Réserver le montant et libérer le reliquat"];
        case "release":
          return ["reserve", "Libérer la part du vendeur"];
        case "return":
        case "replace":
          return ["ship", "Enregistrer l’expédition"];
        default:
          return ["apply", "Appliquer la mesure"];
      }
  }
  return null;
}
