"use client";

import {useAdminNotice} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration des bannières du marketplace et des campagnes
 * vendeurs (migration 42).
 *
 * L'ADMIN peut :
 *   * téléverser sa propre publicité (image + titre + lien) et choisir la section
 *     du marketplace où elle apparaît ;
 *   * laisser une campagne vendeur : approuver une campagne CRÉE automatiquement
 *     sa bannière dans la section choisie ; rejeter ou terminer la retire.
 *
 * ⚠️ Aucun prestataire de paiement n'est connecté : approuver une campagne
 * n'encaisse rien. Le règlement se traite hors plateforme (mention affichée).
 */

import { useCallback, useEffect, useState } from "react";

import MediaUploader from "../storage/MediaUploader";
import { getAccessToken } from "../../lib/delivery/clientApi";

export const PLACEMENTS = [
  { value: "top", label: "En-tête du marketplace" },
  { value: "sponsored", label: "Produits sponsorisés" },
  { value: "trending", label: "Tendances" },
  { value: "new_products", label: "Nouveautés" },
  { value: "top_categories", label: "Top catégories" },
  { value: "mid", label: "Milieu de page" },
  { value: "random_category", label: "Rubans de catégorie" },
  { value: "bottom", label: "Pied de page" },
];

const STATUS_STYLES = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  ended: "bg-gray-200 text-gray-600",
};

const STATUS_LABELS = {
  pending: "À valider",
  approved: "Approuvée",
  rejected: "Refusée",
  ended: "Terminée",
};

const EMPTY_FORM = {
  placement: "top",
  title: "",
  subtitle: "",
  imageUrl: "",
  linkUrl: "",
  startsAt: "",
  endsAt: "",
  isActive: true,
};

export default function AdminBannersPanel() {
  const [banners, setBanners] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useAdminNotice(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous avec un compte administrateur." });
        return;
      }
      const response = await fetch("/api/admin/banners", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Chargement impossible." });
        return;
      }
      setBanners(payload.data?.banners ?? []);
      setCampaigns(payload.data?.campaigns ?? []);
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createBanner() {
    if (!form.imageUrl) {
      setNotice({ type: "error", text: "Téléversez d'abord une image de bannière." });
      return;
    }
    setBusy(true);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/admin/banners", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Création impossible." });
        return;
      }
      setForm(EMPTY_FORM);
      setNotice({ type: "success", text: "Bannière publiée dans le marketplace." });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function removeBanner(bannerId) {
    setNotice(null);
    const token = await getAccessToken();
    const response = await fetch(`/api/admin/banners?bannerId=${encodeURIComponent(bannerId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      setNotice({ type: "error", text: payload?.error || "Suppression impossible." });
      return;
    }
    setNotice({ type: "success", text: "Bannière retirée." });
    await load();
  }

  async function toggleBanner(banner) {
    const token = await getAccessToken();
    await fetch("/api/admin/banners", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        bannerId: banner.id,
        placement: banner.placement,
        kind: banner.kind,
        title: banner.title,
        subtitle: banner.subtitle,
        imageUrl: banner.imageUrl,
        linkUrl: banner.linkUrl,
        isActive: !banner.isActive,
      }),
    });
    await load();
  }

  async function reviewCampaign(campaignId, action) {
    setNotice(null);
    const token = await getAccessToken();
    const response = await fetch("/api/admin/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ campaignId, action }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      setNotice({ type: "error", text: payload?.error || "Action impossible." });
      return;
    }
    setNotice({
      type: "success",
      text:
        action === "approve"
          ? "Campagne approuvée : sa bannière est publiée dans le marketplace."
          : action === "reject"
            ? "Campagne refusée : elle n'apparaît pas dans le marketplace."
            : "Campagne terminée : sa bannière a été retirée.",
    });
    await load();
  }

  return (
    <div className="flex flex-col gap-6">
      {notice && (
        <p className={`text-sm font-semibold rounded-xl px-4 py-2.5 ${notice.type === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>
          {notice.text}
        </p>
      )}

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
        <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
          <span aria-hidden="true" className="material-icons text-orange-500">campaign</span>
          Nouvelle bannière du marketplace
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          Elle apparaît dans la section choisie, pendant la période définie.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div>
            <MediaUploader
              scope="banner"
              kind="banner"
              accept="image/*"
              label="Image de la bannière"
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
              <span className="text-xs font-semibold text-gray-600">Section du marketplace</span>
              <select
                value={form.placement}
                onChange={(event) => setForm({ ...form, placement: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white"
              >
                {PLACEMENTS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">Titre sur l&apos;image</span>
              <input
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                placeholder="Ex : Black Friday -60%"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">Sous-titre</span>
              <input
                value={form.subtitle}
                onChange={(event) => setForm({ ...form, subtitle: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                placeholder="Ex : Jusqu'à dimanche"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">Lien (boutique, produit…)</span>
              <input
                value={form.linkUrl}
                onChange={(event) => setForm({ ...form, linkUrl: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                placeholder="https://…"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">Début (facultatif)</span>
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(event) => setForm({ ...form, startsAt: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">Fin (facultatif)</span>
              <input
                type="datetime-local"
                value={form.endsAt}
                onChange={(event) => setForm({ ...form, endsAt: event.target.value })}
                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="button"
                onClick={() => void createBanner()}
                disabled={busy || !form.imageUrl}
                className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold px-5 py-2.5 rounded-xl disabled:opacity-50"
              >
                {busy ? "Publication…" : "Publier la bannière"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── Campagnes vendeurs à valider ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
        <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
          <span aria-hidden="true" className="material-icons text-orange-500">storefront</span>
          Campagnes de sponsoring des vendeurs
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          Approuver publie automatiquement la bannière. Aucun prestataire de paiement n&apos;est
          connecté : le règlement se traite hors plateforme.
        </p>

        {campaigns.length === 0 ? (
          <p className="text-sm text-gray-400">Aucune campagne soumise pour le moment.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {campaigns.map((campaign) => (
              <div key={campaign.id} className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={campaign.imageUrl} alt={campaign.title} className="w-24 h-14 object-cover rounded-lg border border-gray-100" />
                <div className="flex-1 min-w-[180px]">
                  <p className="font-semibold text-sm text-gray-900">{campaign.title}</p>
                  <p className="text-xs text-gray-500">
                    {campaign.sellerName || "Vendeur"} ·{" "}
                    {PLACEMENTS.find((entry) => entry.value === campaign.placement)?.label ?? campaign.placement}
                  </p>
                </div>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STATUS_STYLES[campaign.status] ?? "bg-gray-100"}`}>
                  {STATUS_LABELS[campaign.status] ?? campaign.status}
                </span>
                <div className="flex gap-2">
                  {campaign.status !== "approved" && (
                    <button type="button" onClick={() => void reviewCampaign(campaign.id, "approve")}
                      className="text-xs font-bold bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700">
                      Approuver
                    </button>
                  )}
                  {campaign.status === "approved" && (
                    <button type="button" onClick={() => void reviewCampaign(campaign.id, "end")}
                      className="text-xs font-bold bg-gray-600 text-white px-3 py-1.5 rounded-lg hover:bg-gray-700">
                      Terminer
                    </button>
                  )}
                  {campaign.status !== "rejected" && (
                    <button type="button" onClick={() => void reviewCampaign(campaign.id, "reject")}
                      className="text-xs font-bold bg-red-100 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-200">
                      Refuser
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Bannières en place ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
        <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
          <span aria-hidden="true" className="material-icons text-orange-500">view_carousel</span>
          Bannières en place ({banners.length})
        </h2>

        {loading ? (
          <p className="text-sm text-gray-400">Chargement…</p>
        ) : banners.length === 0 ? (
          <p className="text-sm text-gray-400">
            Aucune bannière : le marketplace n&apos;affiche aucune publicité pour l&apos;instant.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {banners.map((banner) => (
              <div key={banner.id} className="flex gap-3 p-3 rounded-xl border border-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={banner.imageUrl} alt={banner.title ?? "bannière"} className="w-28 h-16 object-cover rounded-lg border border-gray-100" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm text-gray-900 truncate">{banner.title || "(sans titre)"}</p>
                  <p className="text-xs text-gray-500">
                    {PLACEMENTS.find((entry) => entry.value === banner.placement)?.label ?? banner.placement}
                    {banner.sellerName ? ` · ${banner.sellerName}` : ""}
                  </p>
                  <div className="flex gap-2 mt-1.5">
                    <button type="button" onClick={() => void toggleBanner(banner)}
                      className="text-xs font-semibold text-gray-600 hover:text-gray-900">
                      {banner.isActive ? "Désactiver" : "Activer"}
                    </button>
                    <button type="button" onClick={() => void removeBanner(banner.id)}
                      className="text-xs font-semibold text-red-600 hover:text-red-700">
                      Supprimer
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
