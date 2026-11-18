"use client";

/**
 * IBXpress – Livraison : fiche colis présentée au LIVREUR (web).
 *
 * Le livreur voit la NATURE et les CARACTÉRISTIQUES LOGISTIQUES du colis
 * (catégorie générale, taille, poids, nombre d'articles, fragile, valeur), jamais
 * le contenu commercial exact, ni un nom, ni un téléphone, ni une adresse exacte.
 *
 * Aucune donnée n'est inventée ici : tout vient de `parcelSummary` (serveur).
 */

import type { DriverParcelSummary } from "../../lib/delivery/types";

function formatAmount(amount: number, currency: string): string {
  return `${amount.toLocaleString("fr-FR")} ${currency}`;
}

export default function DriverParcelCard({
  summary,
  currency,
  showValue = true,
}: {
  summary: DriverParcelSummary;
  currency: string;
  /** La valeur déclarée n'est utile qu'en phase de décision. */
  showValue?: boolean;
}) {
  const facts: string[] = [summary.sizeLabel];
  if (summary.weightKg !== null) facts.push(`${summary.weightKg} kg`);
  if (summary.itemCount !== null) {
    facts.push(`${summary.itemCount} article${summary.itemCount > 1 ? "s" : ""}`);
  } else if (summary.productCount !== null) {
    facts.push(`${summary.productCount} produit${summary.productCount > 1 ? "s" : ""}`);
  }

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2">
      <p className="text-xs font-bold text-gray-800">{summary.headline}</p>

      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">
          {summary.categoryLabel}
        </span>
        {facts.map((fact) => (
          <span
            key={fact}
            className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] text-gray-600"
          >
            {fact}
          </span>
        ))}
        {summary.handling.map((mention) => (
          <span
            key={mention}
            className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800"
          >
            {mention}
          </span>
        ))}
        {showValue && summary.value > 0 && (
          <span className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[10px] text-gray-600">
            Valeur déclarée {formatAmount(summary.value, currency)}
          </span>
        )}
      </div>
    </div>
  );
}
