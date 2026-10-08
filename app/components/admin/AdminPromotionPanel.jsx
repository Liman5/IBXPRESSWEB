"use client";

/**
 * IBXpress – Administration de la régie publicitaire.
 *
 * Tout se pilote SANS toucher au code :
 *   * « Vue d'ensemble » : ce qui tourne maintenant, ce qui attend, les revenus ;
 *   * « Campagnes » : valider, refuser, activer, mettre en pause, terminer,
 *     et lire les statistiques réelles de chaque campagne ;
 *   * « Emplacements » : créer/modifier un emplacement (format, prix, capacité,
 *     rotation, réservation future) ;
 *   * « Réglages » : prix par 24 h, tarifs par durée, remise, validation
 *     automatique ou manuelle, mode simulation ;
 *   * « Nouvelle bannière » : l'administration peut aussi créer SA publicité,
 *     offerte par défaut, avec le même studio.
 */

import { useCallback, useEffect, useMemo, useState } from "react";

import BannerStudio from "../banners/BannerStudio";
import { getAccessToken } from "../../lib/delivery/clientApi";
import {
  BANNER_ROTATION_LABELS,
  BANNER_ROTATION_MODES,
  BANNER_STATUS_LABELS,
  BANNER_STATUS_STYLES,
} from "../../lib/banners/constants";
import { buildPricingGrid, explicitPricesFromSettings } from "../../lib/banners/pricing";

function money(value) {
  return `${(Number(value) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FCFA`;
}

function shortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "2-digit" });
}

const TABS = [
  { id: "overview", label: "Vue d'ensemble", icon: "insights" },
  { id: "campaigns", label: "Campagnes", icon: "campaign" },
  { id: "placements", label: "Emplacements", icon: "dashboard_customize" },
  { id: "settings", label: "Réglages", icon: "tune" },
  { id: "create", label: "Nouvelle bannière", icon: "add_photo_alternate" },
];

const EMPTY_BANNER = {
  objective: "url",
  productId: "",
  targetUrl: "",
  placementCode: "",
  days: 3,
  startsAt: "",
  title: "",
  subtitle: "",
  badge: "",
  ctaType: "discover",
  imageUrl: "",
  imageKey: "",
  imageOriginalUrl: null,
};

export default function AdminPromotionPanel() {
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const [campaigns, setCampaigns] = useState([]);
  const [summary, setSummary] = useState(null);
  const [placements, setPlacements] = useState([]);
  const [settings, setSettings] = useState(null);
  const [ready, setReady] = useState(true);
  const [filter, setFilter] = useState("");

  const [bannerForm, setBannerForm] = useState(EMPTY_BANNER);
  const [bannerPrice, setBannerPrice] = useState(0);
  const [placementForm, setPlacementForm] = useState(null);

  const authHeaders = useCallback(async () => {
    const token = await getAccessToken();
    return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await authHeaders();
      const query = filter ? `?status=${encodeURIComponent(filter)}` : "";

      const [campaignsRes, placementsRes, settingsRes] = await Promise.all([
        fetch(`/api/admin/banners/campaigns${query}`, { headers, cache: "no-store" }),
        fetch("/api/admin/banners/placements", { headers, cache: "no-store" }),
        fetch("/api/admin/banners/settings", { headers, cache: "no-store" }),
      ]);

      const campaignsPayload = await campaignsRes.json().catch(() => null);
      setCampaigns(campaignsPayload?.data?.campaigns ?? []);
      setSummary(campaignsPayload?.data?.summary ?? null);
      if (!campaignsRes.ok) {
        setReady(false);
        setNotice({ type: "error", text: campaignsPayload?.error || "Régie indisponible." });
      }

      const placementsPayload = await placementsRes.json().catch(() => null);
      setPlacements(placementsPayload?.data?.placements ?? []);

      const settingsPayload = await settingsRes.json().catch(() => null);
      setSettings(settingsPayload?.data?.settings ?? null);
      if (settingsPayload?.data && settingsPayload.data.available === false) setReady(false);
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const bannerGrid = useMemo(() => {
    const chosen = placements.find((entry) => entry.code === bannerForm.placementCode);
    return buildPricingGrid({
      days: settings?.offeredDays?.length ? settings.offeredDays : [1, 2, 3, 4, 5, 7],
      placementPrice24h: chosen?.price24h ?? null,
      basePrice24h: settings?.basePrice24h ?? 500,
      explicitPrices: explicitPricesFromSettings(settings),
      discount7dPercent: settings?.discount7dPercent ?? 0,
    });
  }, [placements, settings, bannerForm.placementCode]);

  /** Action sur une campagne (valider, refuser, activer, pause, fin…). */
  async function act(campaignId, action, note = null) {
    setBusy(true);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/banners/campaigns", {
        method: "POST",
        headers,
        body: JSON.stringify({ campaignId, action, note }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Action impossible." });
        return;
      }
      setNotice({ type: "success", text: payload.data?.message || "Campagne mise à jour." });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(patch) {
    setBusy(true);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/banners/settings", {
        method: "PATCH",
        headers,
        body: JSON.stringify(patch),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Enregistrement impossible." });
        return;
      }
      setSettings(payload.data?.settings ?? settings);
      setNotice({ type: "success", text: "Réglages enregistrés." });
    } finally {
      setBusy(false);
    }
  }

  async function savePlacement() {
    if (!placementForm) return;
    setBusy(true);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/banners/placements", {
        method: "POST",
        headers,
        body: JSON.stringify(placementForm),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Emplacement refusé." });
        return;
      }
      setNotice({ type: "success", text: "Emplacement enregistré." });
      setPlacementForm(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** L'administration crée sa propre bannière (offerte par défaut). */
  async function createBanner() {
    setBusy(true);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/banners/campaigns", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          placementCode: bannerForm.placementCode,
          days: bannerForm.days,
          startsAt: bannerForm.startsAt || null,
          title: bannerForm.title,
          subtitle: bannerForm.subtitle,
          badge: bannerForm.badge,
          objective: bannerForm.objective,
          productId: bannerForm.objective === "product" ? bannerForm.productId : null,
          targetUrl: bannerForm.objective === "url" ? bannerForm.targetUrl : null,
          ctaType: bannerForm.ctaType,
          imageUrl: bannerForm.imageUrl,
          imageKey: bannerForm.imageKey,
          price: Number(bannerPrice) || 0,
          activate: true,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({
          type: "error",
          text: payload?.error || "Bannière refusée.",
          details: payload?.details ?? null,
        });
        return;
      }
      setNotice({ type: "success", text: payload.data?.message || "Bannière créée." });
      setBannerForm({ ...EMPTY_BANNER, placementCode: bannerForm.placementCode });
      setBannerPrice(0);
      setTab("campaigns");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      {/* Onglets */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setTab(entry.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold transition-colors ${
              tab === entry.id ? "bg-orange-500 text-white" : "bg-white border border-gray-200 text-gray-600"
            }`}
          >
            <span className="material-icons text-sm" aria-hidden="true">{entry.icon}</span>
            {entry.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          className={`rounded-2xl border p-3 text-sm ${
            notice.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-green-50 border-green-200 text-green-700"
          }`}
        >
          <p className="font-semibold">{notice.text}</p>
          {Array.isArray(notice.details) && notice.details.length > 0 && (
            <ul className="list-disc list-inside mt-1 text-xs">
              {notice.details.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!ready && !loading && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          La régie publicitaire n&apos;est pas encore installée : exécutez la migration
          <span className="font-mono"> prisma/sql/82_sponsored_banners.sql</span>.
        </div>
      )}

      {loading && <p className="text-sm text-gray-400">Chargement de la régie…</p>}

      {/* ── Vue d'ensemble ───────────────────────────────────────────────── */}
      {!loading && tab === "overview" && (
        <div className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Card label="Campagnes" value={summary?.total ?? 0} icon="campaign" />
            <Card label="En diffusion" value={summary?.running ?? 0} icon="play_circle" />
            <Card label="En attente" value={summary?.queued ?? 0} icon="schedule" />
            <Card label="À valider" value={summary?.awaitingReview ?? 0} icon="pending_actions" />
            <Card label="Revenus publicitaires" value={money(summary?.revenue ?? 0)} icon="payments" />
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <h3 className="font-bold text-gray-900 mb-3">Emplacements en direct</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {placements.map((placement) => (
                <div key={placement.code} className="rounded-xl border border-gray-100 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-gray-900">{placement.label}</p>
                    <span className="text-xs font-bold text-orange-600">
                      {money(placement.price24h ?? settings?.basePrice24h ?? 0)} / 24 h
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {placement.width} × {placement.height} · capacité {placement.capacity} ·{" "}
                    {BANNER_ROTATION_LABELS[placement.rotationMode] ?? placement.rotationMode}
                  </p>
                  <div className="flex flex-wrap gap-2 mt-2 text-[11px]">
                    <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full font-bold">
                      {placement.active} active(s)
                    </span>
                    <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-bold">
                      {placement.queued} en file
                    </span>
                    <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-bold">
                      {placement.free} place(s) libre(s)
                    </span>
                  </div>
                </div>
              ))}
              {placements.length === 0 && (
                <p className="text-sm text-gray-400">Aucun emplacement enregistré.</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <h3 className="font-bold text-gray-900 mb-3">Campagnes en diffusion</h3>
            {campaigns.filter((campaign) => campaign.status === "active").length === 0 ? (
              <p className="text-sm text-gray-400">Aucune campagne ne diffuse en ce moment.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {campaigns
                  .filter((campaign) => campaign.status === "active")
                  .map((campaign) => (
                    <div
                      key={campaign.id}
                      className="flex gap-3 items-center rounded-xl border border-gray-100 p-3"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={campaign.imageUrl}
                        alt={campaign.title}
                        className="w-20 h-12 object-cover rounded-lg border border-gray-100"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900 truncate">{campaign.title}</p>
                        <p className="text-xs text-gray-500 truncate">
                          {campaign.sellerName || "IBXpress"} ·{" "}
                          {campaign.impressions.toLocaleString("fr-FR")} impressions
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(campaign.id, "pause")}
                        className="text-xs font-bold bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200"
                      >
                        Pause
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Campagnes ────────────────────────────────────────────────────── */}
      {!loading && tab === "campaigns" && (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {["", "pending_review", "scheduled", "active", "paused", "expired", "rejected"].map((status) => (
              <button
                key={status || "all"}
                type="button"
                onClick={() => setFilter(status)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  filter === status ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-600"
                }`}
              >
                {status ? BANNER_STATUS_LABELS[status] : "Toutes"}
              </button>
            ))}
          </div>

          {campaigns.length === 0 && <p className="text-sm text-gray-400">Aucune campagne.</p>}

          {campaigns.map((campaign) => (
            <div key={campaign.id} className="rounded-2xl border border-gray-100 bg-white p-4">
              <div className="flex flex-wrap items-start gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={campaign.imageUrl}
                  alt={campaign.title}
                  className="w-28 h-16 object-cover rounded-xl border border-gray-100 shrink-0"
                />

                <div className="flex-1 min-w-[220px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-gray-900">{campaign.title}</p>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        BANNER_STATUS_STYLES[campaign.status] ?? "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {BANNER_STATUS_LABELS[campaign.status] ?? campaign.status}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                      {campaign.kind === "admin" ? "IBXpress" : campaign.sellerName || "Vendeur"}
                    </span>
                    {campaign.isSandbox && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700">
                        Simulation
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-gray-500 mt-1">
                    {campaign.placementLabel || campaign.placementCode} · {campaign.days} j ·{" "}
                    {money(campaign.price)} · {shortDate(campaign.startsAt)} → {shortDate(campaign.endsAt)}
                  </p>
                  <p className="text-xs text-gray-500">
                    {campaign.impressions.toLocaleString("fr-FR")} impressions ·{" "}
                    {campaign.clicks.toLocaleString("fr-FR")} clics ·{" "}
                    {(campaign.impressions > 0 ? (campaign.clicks / campaign.impressions) * 100 : 0).toFixed(2)} %
                    de clic
                  </p>
                  {campaign.adminNote && (
                    <p className="text-xs text-amber-700 mt-1">Note : {campaign.adminNote}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {campaign.status === "pending_review" && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(campaign.id, "approve")}
                        className="text-xs font-bold bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700"
                      >
                        Valider
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(campaign.id, "reject")}
                        className="text-xs font-bold bg-red-50 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-100"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                  {campaign.status === "scheduled" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(campaign.id, "activate")}
                      className="text-xs font-bold bg-orange-500 text-white px-3 py-1.5 rounded-lg hover:bg-orange-600"
                    >
                      Activer maintenant
                    </button>
                  )}
                  {["active", "scheduled", "pending_review"].includes(campaign.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(campaign.id, "pause")}
                      className="text-xs font-bold bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200"
                    >
                      Pause
                    </button>
                  )}
                  {campaign.status === "paused" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(campaign.id, "resume")}
                      className="text-xs font-bold bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200"
                    >
                      Reprendre
                    </button>
                  )}
                  {["active", "paused", "scheduled"].includes(campaign.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(campaign.id, "end")}
                      className="text-xs font-bold bg-red-50 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-100"
                    >
                      Terminer
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Emplacements ─────────────────────────────────────────────────── */}
      {!loading && tab === "placements" && (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-gray-900">Emplacements publicitaires</h3>
            <button
              type="button"
              onClick={() =>
                setPlacementForm({
                  code: "",
                  label: "",
                  description: "",
                  page: "home",
                  width: 1200,
                  height: 400,
                  price24h: settings?.basePrice24h ?? 500,
                  capacity: 5,
                  rotationMode: "round_robin",
                  priority: 2,
                  capacityMode: "",
                  allowFutureBooking: true,
                  autoApprove: null,
                  isActive: true,
                  sortOrder: 0,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-orange-500 text-white text-sm font-bold hover:bg-orange-600"
            >
              <span className="material-icons text-base" aria-hidden="true">add</span>
              Nouvel emplacement
            </button>
          </div>

          {placements.map((placement) => (
            <div key={placement.code} className="rounded-2xl border border-gray-100 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-gray-900">
                    {placement.label}
                    {!placement.isActive && (
                      <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-200 text-gray-600">
                        Inactif
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">
                    <span className="font-mono">{placement.code}</span> · {placement.width} × {placement.height} ·
                    capacité {placement.capacity} · priorité {placement.priority}
                  </p>
                  <p className="text-xs text-gray-500">
                    {BANNER_ROTATION_LABELS[placement.rotationMode] ?? placement.rotationMode} ·{" "}
                    {placement.capacityMode ? `complet : ${placement.capacityMode}` : "complet : réglage général"} ·{" "}
                    {placement.allowFutureBooking ? "réservation à l'avance autorisée" : "immédiat uniquement"}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-orange-600">
                    {money(placement.price24h ?? settings?.basePrice24h ?? 0)} / 24 h
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlacementForm({ ...placement, capacityMode: placement.capacityMode || "" })}
                    className="text-xs font-bold bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-200"
                  >
                    Modifier
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Formulaire d'emplacement */}
          {placementForm && (
            <div className="rounded-2xl border border-orange-200 bg-orange-50/40 p-4">
              <h4 className="font-bold text-gray-900 mb-3">
                {placementForm.code && placements.some((entry) => entry.code === placementForm.code)
                  ? `Modifier « ${placementForm.code} »`
                  : "Nouveau emplacement"}
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Field label="Code (identifiant)">
                  <input
                    type="text"
                    value={placementForm.code}
                    onChange={(event) =>
                      setPlacementForm((prev) => ({ ...prev, code: event.target.value.toUpperCase() }))
                    }
                    className={INPUT_CLASS}
                    placeholder="HOME_HERO"
                  />
                </Field>
                <Field label="Nom affiché">
                  <input
                    type="text"
                    value={placementForm.label}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, label: event.target.value }))}
                    className={INPUT_CLASS}
                    placeholder="Accueil — Bannière principale"
                  />
                </Field>
                <Field label="Page">
                  <select
                    value={placementForm.page}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, page: event.target.value }))}
                    className={INPUT_CLASS}
                  >
                    <option value="home">Accueil</option>
                    <option value="product">Fiche produit</option>
                    <option value="shop">Boutique</option>
                    <option value="global">Toutes les pages</option>
                  </select>
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                <Field label="Largeur (px)">
                  <input
                    type="number"
                    value={placementForm.width}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, width: event.target.value }))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label="Hauteur (px)">
                  <input
                    type="number"
                    value={placementForm.height}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, height: event.target.value }))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label="Prix / 24 h (FCFA)">
                  <input
                    type="number"
                    value={placementForm.price24h ?? ""}
                    onChange={(event) =>
                      setPlacementForm((prev) => ({
                        ...prev,
                        price24h: event.target.value === "" ? null : event.target.value,
                      }))
                    }
                    className={INPUT_CLASS}
                    placeholder="Vide = prix général"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                <Field label="Capacité simultanée">
                  <input
                    type="number"
                    value={placementForm.capacity}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, capacity: event.target.value }))}
                    className={INPUT_CLASS}
                  />
                </Field>
                <Field label="Rotation">
                  <select
                    value={placementForm.rotationMode}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, rotationMode: event.target.value }))}
                    className={INPUT_CLASS}
                  >
                    {BANNER_ROTATION_MODES.map((mode) => (
                      <option key={mode} value={mode}>{BANNER_ROTATION_LABELS[mode]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Priorité (1-10)">
                  <input
                    type="number"
                    value={placementForm.priority}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, priority: event.target.value }))}
                    className={INPUT_CLASS}
                  />
                </Field>

                <Field label="Emplacement complet">
                  <select
                    value={placementForm.capacityMode}
                    onChange={(event) => setPlacementForm((prev) => ({ ...prev, capacityMode: event.target.value }))}
                    className={INPUT_CLASS}
                  >
                    <option value="">Réglage général</option>
                    <option value="queue">Mettre en file d&apos;attente</option>
                    <option value="refuse">Refuser l&apos;achat</option>
                  </select>
                </Field>
                <Field label="Validation">
                  <select
                    value={placementForm.autoApprove === null ? "" : placementForm.autoApprove ? "auto" : "manual"}
                    onChange={(event) =>
                      setPlacementForm((prev) => ({
                        ...prev,
                        autoApprove: event.target.value === "" ? null : event.target.value === "auto",
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">Réglage général</option>
                    <option value="auto">Automatique</option>
                    <option value="manual">Validation par IBXpress</option>
                  </select>
                </Field>
                <Field label="Réservation à l'avance">
                  <select
                    value={placementForm.allowFutureBooking ? "yes" : "no"}
                    onChange={(event) =>
                      setPlacementForm((prev) => ({ ...prev, allowFutureBooking: event.target.value === "yes" }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="yes">Autorisée</option>
                    <option value="no">Immédiat uniquement</option>
                  </select>
                </Field>
              </div>

              <div className="flex gap-2 mt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void savePlacement()}
                  className="px-5 py-2.5 rounded-full bg-orange-500 text-white text-sm font-bold hover:bg-orange-600"
                >
                  Enregistrer
                </button>
                <button
                  type="button"
                  onClick={() => setPlacementForm(null)}
                  className="px-5 py-2.5 rounded-full text-sm font-bold text-gray-600 hover:bg-gray-100"
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Réglages ─────────────────────────────────────────────────────── */}
      {!loading && tab === "settings" && settings && (
        <div className="grid grid-cols-1 gap-4">
          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <h3 className="font-bold text-gray-900 mb-1">Tarification</h3>
            <p className="text-xs text-gray-500 mb-4">
              Prix d&apos;une campagne = tarif de l&apos;emplacement (ou prix général) × nombre de jours, avec le
              tarif explicite ou la remise ci-dessous.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Prix de référence / 24 h (FCFA)">
                <input
                  type="number"
                  defaultValue={settings.basePrice24h}
                  onBlur={(event) => void saveSettings({ basePrice24h: event.target.value })}
                  className={INPUT_CLASS}
                />
              </Field>
              <Field label="Remise à partir de 7 jours (%)">
                <input
                  type="number"
                  defaultValue={settings.discount7dPercent}
                  onBlur={(event) => void saveSettings({ discount7dPercent: event.target.value })}
                  className={INPUT_CLASS}
                />
              </Field>
              <Field label="Durée maximum (jours)">
                <input
                  type="number"
                  defaultValue={settings.maxDays}
                  onBlur={(event) => void saveSettings({ maxDays: event.target.value })}
                  className={INPUT_CLASS}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
              {[1, 2, 3, 4, 5, 7].map((days) => {
                const explicit =
                  days === 1 ? settings.price1d :
                  days === 2 ? settings.price2d :
                  days === 3 ? settings.price3d :
                  days === 4 ? settings.price4d :
                  days === 5 ? settings.price5d :
                  settings.price7d;

                return (
                  <Field key={days} label={`Tarif ${days} j (FCFA)`}>
                    <input
                      type="number"
                      defaultValue={explicit ?? ""}
                      onBlur={(event) =>
                        void saveSettings({
                          [`price${days}d`]: event.target.value === "" ? null : event.target.value,
                        })
                      }
                      className={INPUT_CLASS}
                      placeholder="Calculé"
                    />
                  </Field>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <h3 className="font-bold text-gray-900 mb-4">Pilotage des campagnes</h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Validation des campagnes">
                <select
                  value={settings.autoApprove ? "auto" : "manual"}
                  onChange={(event) => void saveSettings({ autoApprove: event.target.value === "auto" })}
                  className={INPUT_CLASS}
                >
                  <option value="auto">Automatique (dès le paiement)</option>
                  <option value="manual">Validation par IBXpress</option>
                </select>
              </Field>
              <Field label="Quand un emplacement est complet">
                <select
                  value={settings.capacityMode}
                  onChange={(event) => void saveSettings({ capacityMode: event.target.value })}
                  className={INPUT_CLASS}
                >
                  <option value="queue">File d&apos;attente (encaisser et attendre)</option>
                  <option value="refuse">Refuser l&apos;achat</option>
                </select>
              </Field>
              <Field label="Réservation à l'avance">
                <select
                  value={settings.allowFutureBooking ? "yes" : "no"}
                  onChange={(event) => void saveSettings({ allowFutureBooking: event.target.value === "yes" })}
                  className={INPUT_CLASS}
                >
                  <option value="yes">Autorisée</option>
                  <option value="no">Immédiat uniquement</option>
                </select>
              </Field>
            </div>

            <div className="mt-4">
              <p className="text-xs font-semibold text-gray-500 mb-2">Durées proposées au vendeur</p>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5, 6, 7, 14, 30].map((days) => {
                  const active = (settings.offeredDays || []).includes(days);
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        const current = new Set(settings.offeredDays || []);
                        if (active) current.delete(days);
                        else current.add(days);
                        void saveSettings({ offeredDays: [...current] });
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                        active ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {days} j
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-purple-200 bg-purple-50 p-4">
              <p className="text-sm font-bold text-purple-800">Mode simulation</p>
              <p className="text-xs text-purple-700 mt-1">
                Activé, les campagnes réglées sont marquées « Simulation » : le débit est réel au registre, mais
                les données de test restent identifiables et purgables.
              </p>
              <button
                type="button"
                onClick={() => void saveSettings({ sandboxEnabled: !settings.sandboxEnabled })}
                className={`mt-3 px-4 py-2 rounded-full text-xs font-bold ${
                  settings.sandboxEnabled
                    ? "bg-purple-600 text-white"
                    : "bg-white text-purple-700 border border-purple-300"
                }`}
              >
                {settings.sandboxEnabled ? "Simulation activée" : "Simulation désactivée"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Nouvelle bannière (administration) ───────────────────────────── */}
      {!loading && tab === "create" && (
        <div className="grid grid-cols-1 gap-4">
          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <h3 className="font-bold text-gray-900 mb-1">Créer une bannière IBXpress</h3>
            <p className="text-xs text-gray-500 mb-4">
              L&apos;administration utilise le même studio que les vendeurs. Prix 0 = bannière offerte
              (aucun mouvement d&apos;argent).
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Emplacement">
                <select
                  value={bannerForm.placementCode}
                  onChange={(event) => setBannerForm((prev) => ({ ...prev, placementCode: event.target.value }))}
                  className={INPUT_CLASS}
                >
                  <option value="">— Choisir —</option>
                  {placements.map((placement) => (
                    <option key={placement.code} value={placement.code}>
                      {placement.label} ({placement.width} × {placement.height})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Cible">
                <select
                  value={bannerForm.objective}
                  onChange={(event) => setBannerForm((prev) => ({ ...prev, objective: event.target.value }))}
                  className={INPUT_CLASS}
                >
                  <option value="url">Adresse libre</option>
                  <option value="shop">Boutique</option>
                </select>
              </Field>
              <Field label="Prix facturé (FCFA)" hint="0 = offerte par IBXpress">
                <input
                  type="number"
                  value={bannerPrice}
                  onChange={(event) => setBannerPrice(event.target.value)}
                  className={INPUT_CLASS}
                />
              </Field>
            </div>

            {bannerForm.objective === "url" && (
              <div className="mt-3">
                <Field label="Adresse à ouvrir">
                  <input
                    type="url"
                    value={bannerForm.targetUrl}
                    onChange={(event) => setBannerForm((prev) => ({ ...prev, targetUrl: event.target.value }))}
                    className={INPUT_CLASS}
                    placeholder="https://…"
                  />
                </Field>
              </div>
            )}

            {bannerGrid.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-gray-500 mb-2">Durée (le prix affiché est indicatif)</p>
                <div className="flex flex-wrap gap-2">
                  {bannerGrid.map((line) => (
                    <button
                      key={line.days}
                      type="button"
                      onClick={() => setBannerForm((prev) => ({ ...prev, days: line.days }))}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                        bannerForm.days === line.days ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {line.days} j · {money(line.price)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5">
            <BannerStudio
              placement={placements.find((entry) => entry.code === bannerForm.placementCode) || null}
              value={bannerForm}
              onChange={(next) => setBannerForm((prev) => ({ ...prev, ...next }))}
            />

            <div className="flex justify-end mt-5">
              <button
                type="button"
                disabled={busy || !bannerForm.imageUrl || bannerForm.title.trim().length < 3}
                onClick={() => void createBanner()}
                className={`px-7 py-3 rounded-full text-sm font-bold text-white transition-colors ${
                  busy || !bannerForm.imageUrl || bannerForm.title.trim().length < 3
                    ? "bg-gray-300 cursor-not-allowed"
                    : "bg-orange-500 hover:bg-orange-600"
                }`}
              >
                {busy ? "Création…" : "Créer et diffuser la bannière"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── Petits éléments d'interface ─────────────────── */

const INPUT_CLASS =
  "w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400";

function Field({ label, hint = "", children }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-500 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

function Card({ label, value, icon }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4">
      <span className="material-icons text-orange-500" aria-hidden="true">{icon}</span>
      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mt-1">{label}</p>
      <p className="text-xl font-extrabold text-gray-900">
        {typeof value === "number" ? value.toLocaleString("fr-FR") : value}
      </p>
    </div>
  );
}
