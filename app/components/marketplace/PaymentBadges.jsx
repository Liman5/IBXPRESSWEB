"use client";

/**
 * IBXpress – Moyens de paiement acceptés par un vendeur.
 *
 * Chaque moyen reconnu est affiché avec sa **marque réelle** : couleurs et sigle
 * officiels (Moov Money, Yas/Flooz, Visa, Mastercard, PayPal…). Un moyen que nous
 * ne savons pas dessiner garde son **libellé lisible** sur une pastille neutre :
 * aucune couleur de marque n'est inventée.
 *
 * Les identifiants sont ceux enregistrés par le vendeur dans « Ma boutique » :
 * moov, yas, flooz, visa, mastercard, paypal, cash, card, mobile_money,
 * bank_transfer, tiktok.
 */

const MARKS = {
  moov: {
    label: "Moov Money",
    hint: "Paiement mobile Moov Africa",
    mark: (
      <svg viewBox="0 0 100 100" className="w-9 h-9" aria-hidden="true">
        <rect width="100" height="100" rx="12" fill="#0066B3" />
        <text x="50" y="38" textAnchor="middle" fill="white" fontSize="13" fontWeight="bold" fontFamily="Arial">
          MOOV
        </text>
        <text x="50" y="58" textAnchor="middle" fill="#F47920" fontSize="11" fontWeight="bold" fontFamily="Arial">
          MONEY
        </text>
        <rect x="15" y="64" width="70" height="4" rx="2" fill="#F47920" />
      </svg>
    ),
  },
  yas: {
    label: "Yas (Flooz)",
    hint: "Paiement mobile Yas Togo",
    mark: (
      <svg viewBox="0 0 100 100" className="w-9 h-9" aria-hidden="true">
        <rect width="100" height="100" rx="12" fill="#FFCC00" />
        <text x="50" y="44" textAnchor="middle" fill="#222222" fontSize="22" fontWeight="900" fontFamily="Arial">
          YAS
        </text>
        <text x="50" y="64" textAnchor="middle" fill="#222222" fontSize="10" fontWeight="bold" fontFamily="Arial">
          FLOOZ
        </text>
      </svg>
    ),
  },
  visa: {
    label: "Visa",
    hint: "Carte bancaire Visa",
    mark: (
      <svg viewBox="0 0 100 60" className="w-10 h-6" aria-hidden="true">
        <rect width="100" height="60" rx="8" fill="#1A1F71" />
        <text x="50" y="40" textAnchor="middle" fill="white" fontSize="26" fontWeight="900" fontFamily="Arial" fontStyle="italic">
          VISA
        </text>
      </svg>
    ),
  },
  mastercard: {
    label: "Mastercard",
    hint: "Carte bancaire Mastercard",
    mark: (
      <svg viewBox="0 0 100 60" className="w-10 h-6" aria-hidden="true">
        <rect width="100" height="60" rx="8" fill="#F7F7F7" />
        <circle cx="38" cy="30" r="17" fill="#EB001B" />
        <circle cx="62" cy="30" r="17" fill="#F79E1B" fillOpacity="0.9" />
      </svg>
    ),
  },
  paypal: {
    label: "PayPal",
    hint: "Paiement en ligne PayPal",
    mark: (
      <svg viewBox="0 0 100 60" className="w-10 h-6" aria-hidden="true">
        <rect width="100" height="60" rx="8" fill="#003087" />
        <text x="50" y="40" textAnchor="middle" fill="#009CDE" fontSize="20" fontWeight="900" fontFamily="Arial" fontStyle="italic">
          PayPal
        </text>
      </svg>
    ),
  },
  cash: {
    label: "Espèces",
    hint: "Paiement à la livraison",
    mark: (
      <svg viewBox="0 0 100 60" className="w-10 h-6" aria-hidden="true">
        <rect width="100" height="60" rx="8" fill="#166534" />
        <text x="50" y="39" textAnchor="middle" fill="white" fontSize="24" fontWeight="900" fontFamily="Arial">
          CFA
        </text>
      </svg>
    ),
  },
  tiktok: {
    label: "TikTok Shop",
    hint: "Paiement via TikTok Shop",
    mark: (
      <svg viewBox="0 0 100 60" className="w-10 h-6" aria-hidden="true">
        <rect width="100" height="60" rx="8" fill="#010101" />
        <text x="50" y="39" textAnchor="middle" fill="white" fontSize="17" fontWeight="800" fontFamily="Arial">
          TikTok
        </text>
      </svg>
    ),
  },
};

const GENERIC_LABELS = {
  flooz: { label: "Flooz", hint: "Paiement mobile Flooz" },
  mobile_money: { label: "Mobile Money", hint: "Paiement mobile" },
  card: { label: "Carte bancaire", hint: "Carte bancaire" },
  bank_transfer: { label: "Virement bancaire", hint: "Virement" },
  tmoney: { label: "T-Money", hint: "Paiement mobile T-Money" },
  tmobile: { label: "T-Money", hint: "Paiement mobile T-Money" },
};

/** Un identifiant « yas » et « flooz » partagent la même marque (Yas). */
function resolveKey(key) {
  const normalized = String(key ?? "").toLowerCase();
  if (normalized === "flooz") return "yas";
  return normalized;
}

/** Pastille compacte (une seule pastille par moyen). */
export function PaymentChip({ method }) {
  const definition = MARKS[resolveKey(method)];
  const fallback = GENERIC_LABELS[String(method ?? "").toLowerCase()];

  if (!definition) {
    return (
      <span className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 bg-gray-100 px-3 py-1.5 rounded-full">
        <span aria-hidden="true" className="material-icons text-sm text-gray-500">payments</span>
        {fallback?.label ?? method}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 bg-gray-100 px-2 py-1 rounded-full">
      <span className="rounded">{definition.mark}</span>
      {definition.label}
    </span>
  );
}

/**
 * Liste des moyens de paiement d'un vendeur.
 * `variant="cards"` affiche une carte détaillée (marque + libellé + précision).
 */
export default function PaymentBadges({ payments, variant = "chips", emptyLabel = null }) {
  const methods = Object.entries(payments ?? {})
    .filter(([, enabled]) => enabled === true)
    .map(([key]) => key.toLowerCase());

  if (methods.length === 0) {
    return emptyLabel ? <p className="text-sm text-gray-400">{emptyLabel}</p> : null;
  }

  if (variant === "cards") {
    return (
      <div className="flex flex-col gap-3">
        {methods.map((method) => {
          const definition = MARKS[resolveKey(method)];
          const fallback = GENERIC_LABELS[method];
          return (
            <div
              key={method}
              className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-white"
            >
              <span className="w-12 h-12 rounded-xl border border-gray-100 bg-white shadow-sm flex items-center justify-center shrink-0 overflow-hidden">
                {definition ? (
                  definition.mark
                ) : (
                  <span aria-hidden="true" className="material-icons text-gray-400">
                    payments
                  </span>
                )}
              </span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-900 text-sm">
                  {definition?.label ?? fallback?.label ?? method}
                </p>
                <p className="text-xs text-gray-400">
                  {definition?.hint ?? fallback?.hint ?? "Moyen de paiement accepté"}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {methods.map((method) => (
        <PaymentChip key={method} method={method} />
      ))}
    </div>
  );
}
