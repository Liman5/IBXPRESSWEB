/**
 * IBXpress – Devises (module unique, source de vérité).
 *
 * RÈGLE DE LA PLATEFORME (normalisation) :
 *   * la devise de RÉFÉRENCE est le **FCFA (XOF)** : tous les montants enregistrés
 *     en base (produits, commandes, factures, livraison) sont stockés en XOF ;
 *   * la devise du PROFIL (`profiles.preferred_currency`) est une devise
 *     d'AFFICHAGE : les montants sont convertis au moment de l'affichage, jamais
 *     réécrits en base ;
 *   * `RATES` exprime « combien de XOF vaut 1 unité de la devise ». XOF vaut donc 1
 *     et toute conversion passe par XOF : `montant * RATES[de] / RATES[vers]`.
 *
 * ⚠️ TAUX DE RÉFÉRENCE, PAS DES TAUX TEMPS RÉEL.
 *  - `EUR` est exact : 1 EUR = 655,957 XOF (parité fixe officielle du franc CFA).
 *  - `XAF` est à parité 1:1 avec le XOF (même monnaie, deux zones).
 *  - Les autres taux sont des taux de référence à actualiser périodiquement ; ils
 *    servent à l'AFFICHAGE (estimation), jamais à fixer un prix de vente.
 *    La migration `prisma/sql/63_currency_normalization.sql` utilise EXACTEMENT
 *    ces mêmes taux pour convertir les montants historiques : les deux doivent
 *    rester cohérents.
 */

/** Devise de référence : tout montant stocké est dans cette devise. */
export const BASE_CURRENCY = "XOF";

/** Devise affichée quand l'utilisateur n'en a pas choisi. */
export const DEFAULT_CURRENCY = "XOF";

/** Combien de XOF vaut 1 unité de la devise (taux de référence). */
export const RATES = {
  XOF: 1,
  XAF: 1,
  EUR: 655.957,
  USD: 623.16,
  GBP: 759.95,
  CHF: 684.79,
  CAD: 458.21,
  MAD: 59.35,
  DZD: 4.65,
  TND: 200.5,
  EGP: 12.6,
  GHS: 40.2,
  NGN: 0.4,
  ZAR: 34.1,
  KES: 4.82,
  GNF: 0.072,
  CDF: 0.22,
};

/** Décimales d'affichage par devise : le FCFA ne se coupe pas en centimes. */
const DECIMALS = { XOF: 0, XAF: 0, GNF: 0, CDF: 0, NGN: 0 };

/** Libellés lisibles (utilisés par les sélecteurs et les récapitulatifs). */
export const CURRENCY_LABELS = {
  XOF: "Franc CFA (FCFA) – UEMOA",
  XAF: "Franc CFA (FCFA) – CEMAC",
  EUR: "Euro (€)",
  USD: "Dollar américain ($)",
  GBP: "Livre sterling (£)",
  CHF: "Franc suisse",
  CAD: "Dollar canadien",
  MAD: "Dirham marocain",
  DZD: "Dinar algérien",
  TND: "Dinar tunisien",
  EGP: "Livre égyptienne",
  GHS: "Cedi ghanéen",
  NGN: "Naira nigérian",
  ZAR: "Rand sud-africain",
  KES: "Shilling kényan",
  GNF: "Franc guinéen",
  CDF: "Franc congolais",
};

/** Code court affiché à côté d'un montant (ex. « 12 000 FCFA »). */
export const CURRENCY_SYMBOLS = {
  XOF: "FCFA",
  XAF: "FCFA",
  EUR: "€",
  USD: "$",
  GBP: "£",
  CHF: "CHF",
  CAD: "CA$",
  MAD: "MAD",
  DZD: "DA",
  TND: "DT",
  EGP: "E£",
  GHS: "GH₵",
  NGN: "₦",
  ZAR: "R",
  KES: "KSh",
  GNF: "GNF",
  CDF: "FC",
};

/** Toutes les devises proposées, dans l'ordre d'affichage. */
export const CURRENCY_CODES = Object.keys(RATES);

/** Options prêtes à l'emploi pour un sélecteur (`{ value, label, hint }`). */
export const CURRENCY_OPTIONS = CURRENCY_CODES.map((code) => ({
  value: code,
  label: `${code} — ${CURRENCY_SYMBOLS[code] ?? code}`,
  hint: CURRENCY_LABELS[code] ?? code,
}));

/** Un code est-il pris en charge par la plateforme ? */
export function isSupportedCurrency(code) {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(RATES, code.toUpperCase());
}

/** Code normalisé (« xof » → « XOF »), ou la devise de référence. */
export function normalizeCurrency(code) {
  return isSupportedCurrency(code) ? String(code).toUpperCase() : DEFAULT_CURRENCY;
}

/**
 * Conversion d'un montant d'une devise vers une autre (passage par le FCFA).
 * Un code inconnu ne fait PAS échouer l'affichage : le montant est rendu tel quel.
 */
export function convertPrice(amount, from, to) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return 0;

  const source = isSupportedCurrency(from) ? String(from).toUpperCase() : BASE_CURRENCY;
  const target = isSupportedCurrency(to) ? String(to).toUpperCase() : BASE_CURRENCY;
  if (source === target) return value;

  return (value * RATES[source]) / RATES[target];
}

/**
 * Montant + code, lisible (« 12 000 FCFA », « 19,25 € »).
 * Aucune décimale sur les monnaies qui n'en ont pas (FCFA, naira…).
 */
export function formatPrice(amount, currency) {
  const code = normalizeCurrency(currency);
  const value = Number(amount);
  const safe = Number.isFinite(value) ? value : 0;
  const decimals = DECIMALS[code] ?? 2;
  const symbol = CURRENCY_SYMBOLS[code] ?? code;

  const formatted = safe.toLocaleString("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return `${formatted} ${symbol}`;
}

/** Raccourci : convertit puis formate (le cas le plus fréquent côté écrans). */
export function formatConverted(amount, from, to) {
  return formatPrice(convertPrice(amount, from, to), to);
}

/**
 * Deux montants désignent-ils le MÊME paiement, malgré l'arrondi de conversion ?
 *
 * POURQUOI CETTE FONCTION EXISTE
 *   Une facture est ÉMISE EN FCFA (devise de référence : c'est là que les montants
 *   sont enregistrés). Mais l'acheteur qui a choisi le dollar la LIT convertie :
 *   il voit « 3,21 $ » pour une facture de 2 000 FCFA, et il paie 3,21 $.
 *   Comparer ces deux nombres brut (3,21 ≠ 2000) déclarerait le paiement faux.
 *
 * Elle répond donc : l'équivalent converti tombe-t-il dans la tolérance d'arrondi
 * (1 % + 1 unité par défaut) ? Et elle REFUSE de conclure si une devise est
 * inconnue : aucune équivalence n'est inventée.
 *
 * @param {number} paidAmount     montant payé (dans `paidCurrency`)
 * @param {string} paidCurrency   devise du paiement
 * @param {number} expectedAmount montant demandé (dans `expectedCurrency`)
 * @param {string} expectedCurrency devise de la facture
 * @param {{ percentTolerance?: number, minTolerance?: number }} [options]
 */
export function amountsMatch(
  paidAmount,
  paidCurrency,
  expectedAmount,
  expectedCurrency,
  options = {},
) {
  const paid = Number(paidAmount);
  const expected = Number(expectedAmount);
  if (!Number.isFinite(paid) || !Number.isFinite(expected)) return false;

  const from = isSupportedCurrency(paidCurrency) ? String(paidCurrency).toUpperCase() : null;
  const to = isSupportedCurrency(expectedCurrency) ? String(expectedCurrency).toUpperCase() : null;
  if (!from || !to) return false;

  const converted = convertPrice(paid, from, to);
  const percent = Math.max(Number(options.percentTolerance ?? 0.01) || 0, 0);
  const minimum = Math.max(Number(options.minTolerance ?? 1) || 0, 0);
  const allowed = Math.max(Math.abs(expected) * percent, minimum);

  return Math.abs(converted - expected) <= allowed;
}

/* ─────────────────────── Préférence d'affichage (navigateur) ───────────────── */

const STORAGE_KEY = "ibx_currency";

/**
 * Devise choisie par l'utilisateur, relue du navigateur.
 *
 * Elle sert d'affichage AVANT même la lecture du profil (aucun écran ne doit
 * clignoter d'une devise à l'autre) ; le profil reste la source de vérité.
 */
export function readPreferredCurrency() {
  if (typeof window === "undefined") return DEFAULT_CURRENCY;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return normalizeCurrency(stored);
  } catch {
    return DEFAULT_CURRENCY;
  }
}

/** Mémorise la devise d'affichage sur l'appareil. */
export function rememberPreferredCurrency(code) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, normalizeCurrency(code));
  } catch {
    // Navigation privée : la préférence reste en mémoire pour la session.
  }
}

/* ───────────────── Taux ajustés par l'administration (migration 64) ──────────── */

/**
 * Applique les taux réglés par l'administration IBXpress (`public.currency_rates`).
 *
 * Les tables du module sont MUTÉES (jamais remplacées) : les écrans qui ont déjà
 * importé `RATES`, `CURRENCY_CODES` ou `CURRENCY_OPTIONS` voient la mise à jour
 * sans rechargement, ce qui évite tout décalage entre deux parties de l'interface.
 *
 * Règles de sécurité appliquées ici :
 *   * un taux invalide (absent, nul, négatif, non numérique) est IGNORÉ — on garde
 *     alors le taux de référence du code plutôt que d'afficher un prix faux ;
 *   * le FCFA reste figé à 1 : le convertir n'a aucun sens ;
 *   * une devise inconnue peut être AJOUTÉE par l'administration (elle devient
 *     proposée dans les sélecteurs), mais une devise retirée n'est jamais effacée :
 *     les anciens montants restent lisibles.
 *
 * @returns le nombre de devises réellement appliquées.
 */
export function applyCurrencyRates(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;

  let applied = 0;
  const ordered = [];
  /** Devises CITÉES par le serveur (actives ou non) : sert à distinguer « retirée
   *  des sélecteurs » de « jamais reçue » (celles-là restent proposées). */
  const mentioned = [];

  for (const row of rows) {
    const code = typeof row?.code === "string" ? row.code.trim().toUpperCase() : "";
    if (!/^[A-Z]{3}$/.test(code)) continue;

    const rate = Number(row.xofPerUnit ?? row.xof_per_unit);
    const isBase = code === BASE_CURRENCY;
    if (!isBase && (!Number.isFinite(rate) || rate <= 0)) continue;

    RATES[code] = isBase ? 1 : rate;

    if (typeof row.label === "string" && row.label.trim().length > 0) {
      CURRENCY_LABELS[code] = row.label.trim();
    }
    if (typeof row.symbol === "string" && row.symbol.trim().length > 0) {
      CURRENCY_SYMBOLS[code] = row.symbol.trim();
    }

    const decimals = Number(row.decimals);
    if (Number.isInteger(decimals) && decimals >= 0 && decimals <= 4) {
      DECIMALS[code] = decimals;
    }

    if (row.isActive !== false) ordered.push(code);
    mentioned.push(code);
    applied += 1;
  }

  if (applied === 0) return 0;

  // Ordre d'affichage : le FCFA TOUJOURS en tête (c'est la devise de référence, et
  // celle des montants enregistrés), puis l'ordre décidé par l'administration. Une
  // devise reçue mais DÉSACTIVÉE sort des sélecteurs ; une devise jamais reçue
  // (réponse partielle) reste proposée pour ne rien cacher à l'utilisateur.
  const others = ordered.filter((code) => code !== BASE_CURRENCY);
  const rest = Object.keys(RATES).filter(
    (code) => code !== BASE_CURRENCY && !mentioned.includes(code),
  );

  CURRENCY_CODES.splice(0, CURRENCY_CODES.length, BASE_CURRENCY, ...others, ...rest);

  const options = CURRENCY_CODES.map((code) => ({
    value: code,
    label: `${code} — ${CURRENCY_SYMBOLS[code] ?? code}`,
    hint: CURRENCY_LABELS[code] ?? code,
  }));
  CURRENCY_OPTIONS.splice(0, CURRENCY_OPTIONS.length, ...options);

  return applied;
}

/** Un seul chargement par session : plusieurs écrans peuvent l'appeler. */
let ratesPromise = null;

/**
 * Charge les taux réglés par l'administration (une fois par session).
 *
 * En cas d'échec (hors ligne, table absente parce que la migration 64 n'est pas
 * exécutée), les taux de RÉFÉRENCE de ce module restent utilisés : l'affichage
 * continue de fonctionner, aucune erreur n'est montrée à l'utilisateur.
 */
export function loadCurrencyRates() {
  if (typeof window === "undefined") return Promise.resolve(0);
  if (ratesPromise) return ratesPromise;

  ratesPromise = (async () => {
    try {
      const response = await fetch("/api/currency/rates", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!payload?.ok) return 0;
      return applyCurrencyRates(payload.data?.rates ?? []);
    } catch {
      return 0;
    }
  })();

  return ratesPromise;
}

