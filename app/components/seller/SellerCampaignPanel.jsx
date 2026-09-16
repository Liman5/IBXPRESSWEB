"use client";

/**
 * IBXpress – Campagnes de sponsoring du vendeur (migration 42).
 *
 * Le vendeur choisit une image (R2), un titre, un lien et la section du
 * marketplace où sa campagne doit apparaître. La campagne part en statut
 * « À valider » : sa bannière n'est publiée QU'APRÈS validation par IBXpress.
 *
 * ⚠️ Aucun prestataire de paiement n'est connecté : rien n'est encaissé en ligne.
 */

import { useCallback, useEffect, useState } from "react";

import MediaUploader from "../storage/MediaUploader";
import { getAccessToken } from "../../lib/delivery/clientApi";

const PLACEMENTS = [
  { value: "top", label: "En-tête du marketplace" },
  { value: "sponsored", label: "Produits sponsorisés" },
  { value: "trending", label: "Tendances" },
  { value: "new_products", label: "Nouveautés" },
  { value: "mid", label: "Milieu de page" },
  { value: "bottom", label: "Pied de page" },
];

const STATUS_LABELS = {
  pending: "En attente de validation",
  approved: "En ligne",
  rejected: "Refusée",
  ended: "Terminée",
};

const STATUS_STYLES = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  ended: "bg-gray-200 text-gray-600",
};

const EMPTY = {
  title: "",
  subtitle: "",
  imageUrl: "",
  linkUrl: "",
  placement: "sponsored",
  startsAt: "",
  endsAt: "",
};

export default function SellerCampaignPanel() {
  const [campaigns, setCampaigns] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      const response = await fetch("/api/seller/campaigns", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (payload?.ok) setCampaigns(payload.data?.campaigns ?? []);
    } catch {
      // Silencieux : le reste du tableau de bord reste utilisable.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    if (!form.imageUrl) {
      setNotice({ type: "error", text: "Téléversez l'image de votre campagne." });
      return;
    }
    if (form.title.trim().length < 3) {
      setNotice({ type: "error", text: "Donnez un titre à votre campagne." });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/seller/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Envoi impossible." });
        return;
      }
      setForm(EMPTY);
      setNotice({
        type: "success",
        text: "Campagne envoyée : elle apparaîtra dans le marketplace après validation par IBXpress.",
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
      <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
        <span aria-hidden="true" className="material-icons text-orange-500">campaign</span>
        Sponsoring &amp; mise en avant
      </h2>
      <p className="text-xs text-gray-500 mb-5">
        Votre campagne s&apos;affiche dans la section choisie du marketplace, après validation par
        IBXpress. Aucun paiement n&apos;est prélevé en ligne : IBXpress vous contacte pour le
        règlement.
      </p>

      {notice && (
        <p className={`text-sm font-semibold rounded-xl px-4 py-2.5 mb-4 ${notice.type === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>
          {notice.text}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div>
          <MediaUploader
            scope="banner"
            kind="banner"
            accept="image/*"
            label="Visuel de la campagne"
            hint="JPEG, PNG ou WEBP — 5 Mo maximum."
            onUploaded={(result) => {
              if (result.publicUrl) {
                setForm((current) => ({ ...current, imageUrl: result.publicUrl }));
              }
            }}
          />
          {form.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.imageUrl} alt="aperçu" className="mt-2 w-full h-24 object-cover rounded-xl border border-gray-100" />
          )}
        </div>

        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Titre de la campagne</span>
            <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Ex : Soldes de rentrée" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Sous-titre</span>
            <input value={form.subtitle} onChange={(event) => setForm({ ...form, subtitle: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="Ex : -30% sur toute la boutique" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Lien</span>
            <input value={form.linkUrl} onChange={(event) => setForm({ ...form, linkUrl: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm" placeholder="/dashboard/vendor/…" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Section souhaitée</span>
            <select value={form.placement} onChange={(event) => setForm({ ...form, placement: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white">
              {PLACEMENTS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Début souhaité</span>
            <input type="date" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-gray-600">Fin souhaitée</span>
            <input type="date" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="button" onClick={() => void submit()} disabled={busy}
              className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold px-5 py-2.5 rounded-xl disabled:opacity-50">
              {busy ? "Envoi…" : "Envoyer ma campagne"}
            </button>
          </div>
        </div>
      </div>

      {campaigns.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-bold text-gray-700 mb-3">Mes campagnes ({campaigns.length})</h3>
          <div className="flex flex-col gap-2">
            {campaigns.map((campaign) => (
              <div key={campaign.id} className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={campaign.imageUrl} alt={campaign.title} className="w-20 h-12 object-cover rounded-lg border border-gray-100" />
                <div className="flex-1 min-w-[160px]">
                  <p className="text-sm font-semibold text-gray-900">{campaign.title}</p>
                  <p className="text-xs text-gray-500">
                    {PLACEMENTS.find((entry) => entry.value === campaign.placement)?.label ?? campaign.placement}
                  </p>
                </div>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_STYLES[campaign.status] ?? "bg-gray-100"}`}>
                  {STATUS_LABELS[campaign.status] ?? campaign.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
