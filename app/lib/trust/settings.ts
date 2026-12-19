export type Choice = {
  label: string;
  section: string;
  min: number;
  max: number;
  initial: number;
};
export const options: Record<string, Choice> = {};
function add(
  section: string,
  keys: Record<string, [string, number, number, number]>,
) {
  for (const [name, [label, initial, min, max]] of Object.entries(keys))
    options[name] = { section, label, initial, min, max };
}
add("Conditions en vigueur", {
  requireTerms: [
    "Exiger les versions applicables avant commande, retrait et acceptation de mission",
    0,
    0,
    1,
  ],
});
add("Protection et délais", {
  promise: ["Protection promise au client en minutes", 300, 1, 1440],
  protection: ["Protection effective en minutes", 300, 1, 1440],
  sellerMax: ["Maximum annoncé au vendeur en minutes", 1440, 1, 1440],
  seller: ["Délai vendeur en minutes", 1440, 1, 1440],
  driverMax: ["Maximum annoncé au livreur en minutes", 300, 1, 300],
  driver: ["Délai livreur en minutes", 300, 1, 300],
  response: ["Réponse au dossier en heures", 48, 1, 720],
  appeal: ["Recours interne en jours", 14, 1, 365],
  refund: ["Délai de remboursement en heures (24, 48 ou 72)", 48, 1, 72],
  refundEarlier: [
    "Délai plus court en heures à justifier dans le motif, 0 pour garder le délai standard",
    0,
    0,
    71,
  ],
  returns: ["Retour en jours", 14, 1, 365],
  replacement: ["Remplacement en jours", 14, 1, 365],
});
add("Commissions et sécurité", {
  commission: ["Commission du réseau en centièmes de pourcent", 1000, 0, 10000],
  partial: ["Régularisation partielle, 0 non ou 1 oui", 0, 0, 1],
  feeFixed: [
    "Retour pour changement d’avis, frais fixes en FCFA",
    0,
    0,
    2000000,
  ],
  feeRate: ["Frais en centièmes de pourcent", 0, 0, 9999],
  feeCap: ["Plafond des frais en FCFA", 0, 0, 2000000],
  cooldown: ["Attente après changement de bénéficiaire en heures", 24, 1, 720],
  maxWithdrawal: ["Plafond de retrait en FCFA", 2000000, 500, 2000000],
  limitFiles: ["Pièces par dossier", 20, 1, 20],
  retention: ["Réexamen de conservation des preuves en jours", 90, 1, 3650],
  reminder: ["Rappel avant échéance en heures", 12, 1, 719],
  suspend: ["Durée maximale de suspension en jours", 30, 1, 365],
  renewal: ["Alerte de renouvellement en jours", 30, 1, 180],
});
add("Contrôle financier", {
  ownerReview: [
    "Visa du propriétaire à partir du total de commande en FCFA, 0 pour conserver le double contrôle habituel",
    0,
    0,
    100000000,
  ],
});
add("Simulation interne sans engagement ni versement", {
  reserveBudget: [
    "Budget indicatif sur fonds propres en FCFA, 0 pour désactiver",
    0,
    0,
    100000000,
  ],
  cancellationEstimate: [
    "Indemnité indicative par annulation en FCFA",
    0,
    0,
    2000000,
  ],
  travelEstimate: [
    "Indemnité indicative par déplacement en FCFA",
    0,
    0,
    2000000,
  ],
});
// Ces réglages modifient uniquement le classement. Toutes les catégories restent accessibles.
for (const [prefix, section, labels] of [
  [
    "incident_",
    "Gravité minimale des incidents",
    {
      location_unavailable: "Suivi de position indisponible",
      package_damaged: "Colis endommagé",
      package_lost: "Colis perdu",
      theft: "Colis volé",
      accident: "Accident",
      assault: "Agression",
      breakdown: "Panne",
      packaging: "Emballage inadapté",
      declared_value: "Valeur mal déclarée",
      prohibited: "Colis interdit",
      refused: "Refus de réception",
      delivery_failed: "Livraison impossible",
      address_issue: "Problème d'adresse",
      buyer_absent: "Client absent",
      seller_unavailable: "Vendeur indisponible",
      payment_issue: "Problème de paiement",
      other: "Autre",
    },
  ],
  [
    "case_",
    "Priorité initiale des litiges",
    {
      not_delivered: "Colis non reçu",
      not_as_described: "Produit non conforme",
      damaged: "Produit endommagé",
      late: "Livraison en retard",
      wrong_amount: "Montant contesté",
      driver_conduct: "Comportement du livreur",
      other: "Autre",
    },
  ],
] as const) {
  for (const [k, label] of Object.entries(labels))
    add(section, { [prefix + k]: [label, 0, 0, 2] });
}
add("Marchandises et niveau minimal", {
  declareGoods: [
    "Exiger la catégorie pour les nouvelles attributions",
    0,
    0,
    1,
  ],
  goods_fragile: ["Fragile, 0 pour interdire", 0, 0, 4],
  goods_perishable: ["Périssable, 0 pour interdire", 0, 0, 4],
  goods_regulated: [
    "Réglementée avec autorisation valide, 0 pour interdire",
    0,
    0,
    4,
  ],
});
add("Score de confiance", {
  minimum: ["Minimum de missions évaluées", 10, 1, 10000],
  delivered: ["Livraisons réussies en %", 35, 0, 100],
  onTime: ["Respect des délais en %", 20, 0, 100],
  safe: ["Sécurité des colis en %", 20, 0, 100],
  review: ["Avis vérifiés en %", 15, 0, 100],
  kept: ["Engagements tenus en %", 10, 0, 100],
});
export const documentNames: Record<string, string> = {
  id_card: "Identité",
  selfie: "Vérification photo",
  driver_license: "Permis",
  vehicle_registration: "Carte grise",
  vehicle_photo: "Photo du véhicule",
  insurance: "Assurance",
  authorization: "Autorisation professionnelle",
  commercial: "Documents commerciaux",
  address_proof: "Domicile",
  owner_consent: "Autorisation du propriétaire",
};
export const roles: Record<string, string> = {
  driver: "Livreur motorisé",
  cycle: "Piéton ou vélo",
  carrier: "Transporteur professionnel",
  seller: "Vendeur",
  team: "Équipe personnelle",
};
for (const [role, name] of Object.entries(roles)) {
  const required: Record<string, string[]> = {
    driver: [
      "id_card",
      "driver_license",
      "vehicle_registration",
      "vehicle_photo",
    ],
    cycle: ["id_card"],
    carrier: [
      "id_card",
      "driver_license",
      "vehicle_registration",
      "vehicle_photo",
      "insurance",
      "authorization",
      "commercial",
    ],
    seller: ["id_card", "commercial"],
    team: ["id_card"],
  };
  for (const [key, label] of Object.entries(documentNames))
    add("Justificatifs · " + name, {
      [role + "_" + key]: [
        label,
        Number(required[role].includes(key)),
        Number(key === "id_card"),
        1,
      ],
    });
}
export const businessDocuments = {
  ...documentNames,
  rccm: "RCCM",
  ifu: "IFU",
  company: "Statuts de la société",
  representative: "Mandat de représentation",
  regulated: "Autorisation de vente réglementée",
};
add("Justificatifs · Vendeur", {
  businessChecks: [
    "Vérifier les pièces avant toute nouvelle expédition, 0 non ou 1 oui",
    0,
    0,
    1,
  ],
});
for (const key of [
  "rccm",
  "ifu",
  "company",
  "representative",
  "regulated",
] as const)
  add("Justificatifs · Vendeur", {
    ["seller_" + key]: [businessDocuments[key], 0, 0, 1],
  });
for (let n = 1; n <= 4; n++)
  add("Niveau " + n, {
    ["debt" + n]: [
      "Plafond de dette en FCFA",
      [500, 1500, 3000, 5000][n - 1],
      1,
      2000000,
    ],
    ["parcel" + n]: [
      "Valeur par colis en FCFA",
      [50000, 200000, 500000, 1500000][n - 1],
      1,
      100000000,
    ],
    ["total" + n]: [
      "Valeur cumulée en FCFA",
      [50000, 400000, 1500000, 7500000][n - 1],
      1,
      500000000,
    ],
    ["capacity" + n]: ["Missions simultanées", [1, 2, 3, 5][n - 1], 1, 100],
    ["weight" + n]: [
      "Poids maximal en kg",
      [20, 50, 150, 1000][n - 1],
      1,
      100000,
    ],
    ["volume" + n]: [
      "Volume maximal en litres",
      [100, 300, 1000, 10000][n - 1],
      1,
      1000000,
    ],
    ["experience" + n]: [
      "Livraisons nécessaires à la recommandation de progression",
      [0, 10, 50, 100][n - 1],
      0,
      1000000,
    ],
  });
export type Values = Record<string, number>;
export const initial: Values = Object.fromEntries(
  Object.entries(options).map(([k, v]) => [k, v.initial]),
);
export function invalidSettings(values: Values) {
  if (!values || Object.keys(values).length !== Object.keys(options).length)
    return "La liste des paramètres a changé. Rechargez le formulaire.";
  for (const [k, { min, max, label }] of Object.entries(options))
    if (!Number.isSafeInteger(values[k]) || values[k] < min || values[k] > max)
      return label + " hors limites.";
  if (
    values.protection < values.promise ||
    values.seller < values.protection ||
    values.seller > values.sellerMax ||
    values.driver > values.driverMax
  )
    return "Délais incompatibles avec les engagements.";
  if (
    values.cancellationEstimate + values.travelEstimate >
    values.reserveBudget
  )
    return "Les deux indemnités indicatives dépassent le budget de simulation.";
  if (values.reminder >= values.response)
    return "Le rappel doit précéder l’échéance de réponse.";
  if (![24, 48, 72].includes(values.refund))
    return "Choisissez 24, 48 ou 72 heures pour le remboursement.";
  if (values.refundEarlier >= values.refund)
    return "Le délai exceptionnel doit raccourcir le délai standard.";
  if (values.feeFixed > values.feeCap || (values.feeRate && !values.feeCap))
    return "Plafond de frais incohérent.";
  if (
    values.delivered +
      values.onTime +
      values.safe +
      values.review +
      values.kept !==
    100
  )
    return "La somme des poids doit être de 100 %.";
  for (let i = 1; i <= 4; i++) {
    if (values["total" + i] < values["parcel" + i])
      return "Le plafond cumulé doit couvrir au moins un colis.";
    if (
      i > 1 &&
      ["debt", "capacity", "parcel", "total", "experience"].some(
        (k) => values[k + i] < values[k + (i - 1)],
      )
    )
      return "Les niveaux doivent être progressifs.";
  }
  return "";
}
