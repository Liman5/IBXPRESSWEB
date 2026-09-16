"use client";

/**
 * IBXpress – Livraison réelle du vendeur, affichée sur la fiche produit.
 *
 * Répond aux questions de l'acheteur AVANT l'achat : le vendeur livre-t-il chez
 * moi ? en dehors de sa ville ? à l'étranger ? en combien de jours ?
 *
 * Toutes les valeurs viennent de `GET /api/sellers/{id}/delivery` (réglages et
 * zones du vendeur) : rien n'est supposé. Quand une information n'est pas
 * renseignée, l'écran le dit au lieu d'afficher une valeur trompeuse.
 */

import { useEffect, useState } from "react";

const MODE_LABELS = {
  ibxpress_driver: "Livreurs IBXpress",
  seller_driver: "Équipe du vendeur",
  seller_self: "Le vendeur livre lui-même",
  external_carrier: "Transporteur externe",
  pickup_point: "Point relais",
  seller_pickup: "Retrait chez le vendeur",
};

const CURRENCY_LABELS = { XOF: "FCFA", USD: "$", EUR: "€" };

export default function SellerDeliveryInfo({ sellerId }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/sellers/${sellerId}/delivery`);
        const payload = await response.json().catch(() => null);
        if (active && payload?.ok) setInfo(payload.data);
      } catch {
        // La fiche produit reste utilisable même si la livraison est indisponible.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sellerId]);

  if (loading) return <p className="text-xs text-gray-400">Chargement des options de livraison…</p>;

  if (!info || !info.hasConfiguration) {
    return (
      <p className="text-xs text-gray-500">
        Ce vendeur n&apos;a pas encore configuré ses options de livraison. Contactez-le via
        « Contacter le vendeur » pour connaître les modalités.
      </p>
    );
  }

  const currency = CURRENCY_LABELS[info.currency] ?? info.currency ?? "";
  const days = info.estimatedDays;
  const zones = info.zones ?? { local: [], national: [], international: [] };


  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="bg-gray-50 rounded-xl p-3">
          <p className="text-gray-500 mb-0.5">Délai annoncé</p>
          <p className="font-semibold text-gray-800">
            {days
              ? days.minDays === days.maxDays
                ? `${days.minDays} jour(s)`
                : `${days.minDays} à ${days.maxDays} jours`
              : "Non précisé"}
          </p>
        </div>
        <div className="bg-gray-50 rounded-xl p-3">
          <p className="text-gray-500 mb-0.5">Expédition depuis</p>
          <p className="font-semibold text-gray-800">{info.pickupCountryName ?? "Non précisé"}</p>
        </div>
        <div className="bg-gray-50 rounded-xl p-3">
          <p className="text-gray-500 mb-0.5">Livraison hors du pays</p>
          <p className="font-semibold text-gray-800">
            {info.shipsInternational ? "Oui, à l'international" : "Non, dans le pays uniquement"}
          </p>
        </div>
        <div className="bg-gray-50 rounded-xl p-3">
          <p className="text-gray-500 mb-0.5">Paiement à la livraison</p>
          <p className="font-semibold text-gray-800">
            {info.cashOnDelivery ? "Accepté" : "Non proposé"}
          </p>
        </div>
      </div>

      {Array.isArray(info.modes) && info.modes.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1">Modes proposés</p>
          <div className="flex flex-wrap gap-1">
            {info.modes.map((mode) => (
              <span
                key={mode}
                className="text-[11px] font-semibold text-gray-700 bg-white border border-gray-200 px-2 py-0.5 rounded-full"
              >
                {MODE_LABELS[mode] ?? mode}
              </span>
            ))}
          </div>
        </div>
      )}

      {[
        { level: "local", title: "Livraison locale", icon: "location_city" },
        { level: "national", title: "Livraison nationale", icon: "map" },
        { level: "international", title: "Livraison internationale", icon: "public" },
      ].map(({ level, title, icon }) => {
        const list = zones[level] ?? [];
        if (list.length === 0) return null;

        return (
          <div key={level}>
            <p className="text-xs font-semibold text-gray-600 mb-1 flex items-center gap-1">
              <span className="material-icons text-sm text-orange-500">{icon}</span>
              {title}
            </p>
            <ul className="flex flex-col gap-1">
              {list.map((zone) => (
                <li
                  key={zone.id}
                  className="flex items-center justify-between text-[11px] text-gray-600 bg-white border border-gray-100 rounded-lg px-2 py-1"
                >
                  <span className="font-semibold text-gray-800">
                    {zone.name}
                    {level === "international" ? ` (${zone.country})` : ""}
                  </span>
                  <span>
                    {zone.minDays !== null || zone.maxDays !== null
                      ? `${zone.minDays ?? "?"}–${zone.maxDays ?? "?"} j`
                      : "délai non précisé"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {info.freeDeliveryAbove !== null && info.freeDeliveryAbove !== undefined && (
        <p className="text-[11px] text-green-700 bg-green-50 rounded-lg px-3 py-2">
          Livraison offerte à partir de {Number(info.freeDeliveryAbove).toLocaleString("fr-FR")}{" "}
          {currency}.
        </p>
      )}
      {info.requiresQuote && (
        <p className="text-[11px] text-orange-700 bg-orange-50 rounded-lg px-3 py-2">
          Certaines destinations font l&apos;objet d&apos;un devis : le tarif est confirmé avant
          l&apos;expédition.
        </p>
      )}
      {info.notes && <p className="text-[11px] text-gray-500">{info.notes}</p>}
    </div>
  );
}
