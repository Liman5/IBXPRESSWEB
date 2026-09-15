"use client";

/**
 * IBXpress – Gestion des bandeaux dynamiques (vendeur).
 *
 * Le vendeur voit tous les modèles, ceux qui s'activent AUTOMATIQUEMENT, et peut
 * pour chacun : l'activer/désactiver, le cibler (tous ses produits ou un seul),
 * et le personnaliser (texte, emoji, animation). Les modèles viennent du serveur
 * (`/api/seller/badges`) : rien n'est inventé côté interface.
 */

import { useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

const ANIMATIONS = [
  { value: "", label: "Animation par défaut" },
  { value: "none", label: "Aucune" },
  { value: "pulse", label: "Pulsation" },
  { value: "shine", label: "Reflet" },
  { value: "bounce", label: "Rebond" },
  { value: "countdown", label: "Compte à rebours" },
];

const AUTOMATION_LABEL = {
  active_promo: "Automatique : promotion active",
  free_shipping: "Automatique : livraison gratuite",
  low_stock: "Automatique : stock faible",
  new_product: "Automatique : produit récent",
  out_of_stock: "Automatique : stock épuisé",
};

/**
 * Appel authentifié : la route `/api/seller/badges` exige le jeton du vendeur.
 * Sans lui, le serveur répond « Authentification requise » — c'est exactement ce
 * qui se produisait lorsque la requête partait de façon anonyme.
 */
async function jsonFetch(url, options = {}) {
  const token = await getAccessToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      payload: { error: "Connectez-vous avec votre compte vendeur." },
    };
  }

  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => null);
  return { ok: response.ok && payload?.ok === true, payload, status: response.status };
}

export default function SellerBadgesPanel({ products = [], onNotice }) {
  const [presets, setPresets] = useState([]);
  const [settings, setSettings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [openFor, setOpenFor] = useState(null);
  const [draft, setDraft] = useState({ customText: "", emoji: "", animation: "" });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const result = await jsonFetch("/api/seller/badges");
      if (!result.ok) {
        setError(result.payload?.error || `Lecture impossible (HTTP ${result.status}).`);
        return;
      }
      setPresets(result.payload.data?.presets ?? []);
      setSettings(result.payload.data?.settings ?? []);
    } catch {
      setError("Serveur injoignable.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function settingFor(presetId) {
    return settings.find((row) => row.preset_id === presetId) ?? null;
  }

  async function save(presetId, patch) {
    setBusy(presetId);
    setError("");
    const current = settingFor(presetId);
    const body = {
      presetId,
      scope: patch.scope ?? current?.scope ?? "all",
      productId: patch.productId !== undefined ? patch.productId : (current?.product_id ?? null),
      customText: patch.customText !== undefined ? patch.customText : (current?.custom_text ?? null),
      emoji: patch.emoji !== undefined ? patch.emoji : (current?.emoji ?? null),
      animation: patch.animation !== undefined ? patch.animation : (current?.animation ?? null),
      enabled: patch.enabled !== undefined ? patch.enabled : (current?.enabled ?? true),
    };

    const result = await jsonFetch("/api/seller/badges", {
      method: "POST",
      body: JSON.stringify(body),
    });
    setBusy("");

    if (!result.ok) {
      setError(result.payload?.error || "Enregistrement impossible.");
      if (onNotice) onNotice("Bandeau non enregistré.", "error");
      return;
    }
    if (onNotice) onNotice("Bandeau mis à jour.", "success");
    await load();
  }

  async function remove(presetId) {
    const current = settingFor(presetId);
    if (!current) return;
    setBusy(presetId);
    const query =
      current.scope === "product"
        ? `?presetId=${encodeURIComponent(presetId)}&scope=product&productId=${current.product_id}`
        : `?presetId=${encodeURIComponent(presetId)}&scope=all`;
    const result = await jsonFetch(`/api/seller/badges${query}`, { method: "DELETE" });
    setBusy("");
    if (!result.ok) {
      setError(result.payload?.error || "Suppression impossible.");
      return;
    }
    if (onNotice) onNotice("Réglage retiré : le comportement par défaut revient.", "info");
    await load();
  }

  if (loading) return <p className="text-sm text-gray-400">Chargement des bandeaux…</p>;


  return (
    <div className="flex flex-col gap-4">
      <div className="bg-orange-50 border border-orange-100 rounded-xl p-4">
        <p className="text-xs text-orange-900 font-semibold mb-1">
          Bandeaux animés pour attirer l&apos;attention
        </p>
        <p className="text-[11px] text-orange-800/80">
          Certains s&apos;activent <strong>automatiquement</strong> : « Vente flash » dès qu&apos;une
          promotion est active, « Livraison offerte » sur les produits concernés, « Plus que N » quand
          le stock est faible, « Nouveau » pour un produit récent. Vous pouvez tout personnaliser ou
          désactiver.
        </p>
      </div>

      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {presets.map((preset) => {
          const own = settingFor(preset.id);
          const enabled = own ? own.enabled !== false : preset.auto !== null;
          const isOpen = openFor === preset.id;

          return (
            <div key={preset.id} className="border border-gray-100 rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-gray-900">{preset.title}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${preset.colorClass} ${
                        preset.animation === "pulse" || preset.animation === "countdown"
                          ? "animate-pulse"
                          : ""
                      }`}
                    >
                      {own?.emoji ?? preset.emoji} {own?.custom_text || preset.defaultText}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">{preset.description}</p>
                  {preset.auto && (
                    <p className="text-[10px] font-semibold text-blue-600 mt-1">
                      {AUTOMATION_LABEL[preset.auto] ?? "Automatique"}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy === preset.id}
                  onClick={() => void save(preset.id, { enabled: !enabled })}
                  className={`w-11 h-6 rounded-full transition-colors disabled:opacity-50 shrink-0 ${
                    enabled ? "bg-orange-500" : "bg-gray-200"
                  } relative`}
                  aria-label={enabled ? "Désactiver" : "Activer"}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      enabled ? "translate-x-5" : ""
                    }`}
                  />
                </button>
              </div>

              {enabled && (
                <div className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <select
                      value={own?.scope ?? "all"}
                      onChange={(e) =>
                        void save(preset.id, {
                          scope: e.target.value,
                          productId: e.target.value === "all" ? null : (own?.product_id ?? null),
                        })
                      }
                      className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                    >
                      <option value="all">Tous mes produits</option>
                      <option value="product">Un produit précis</option>
                    </select>
                    {(own?.scope ?? "all") === "product" && (
                      <select
                        value={own?.product_id ?? ""}
                        onChange={(e) =>
                          void save(preset.id, { scope: "product", productId: e.target.value })
                        }
                        className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                      >
                        <option value="">— choisir un produit —</option>
                        {products.map((product) => (
                          <option key={product.id} value={product.realId ?? product.id}>
                            {product.title ?? product.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {isOpen ? (
                    <div className="flex flex-col gap-2 border border-gray-100 rounded-lg p-2">
                      <input
                        type="text"
                        value={draft.customText}
                        onChange={(e) => setDraft({ ...draft, customText: e.target.value })}
                        placeholder={`Texte (défaut : ${preset.defaultText})`}
                        className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={draft.emoji}
                          onChange={(e) => setDraft({ ...draft, emoji: e.target.value.slice(0, 4) })}
                          placeholder="Emoji (vide = aucun)"
                          className="w-32 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                        />
                        <select
                          value={draft.animation}
                          onChange={(e) => setDraft({ ...draft, animation: e.target.value })}
                          className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                        >
                          {ANIMATIONS.map((animation) => (
                            <option key={animation.value} value={animation.value}>
                              {animation.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void save(preset.id, {
                              customText: draft.customText.trim() || null,
                              emoji: draft.emoji,
                              animation: draft.animation || null,
                            });
                            setOpenFor(null);
                          }}
                          className="flex-1 py-2 bg-orange-500 text-white text-[11px] font-bold rounded-lg hover:bg-orange-600"
                        >
                          Enregistrer ce bandeau
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenFor(null)}
                          className="px-3 py-2 border border-gray-200 text-gray-600 text-[11px] font-semibold rounded-lg"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenFor(preset.id);
                          setDraft({
                            customText: own?.custom_text ?? "",
                            emoji: own?.emoji ?? "",
                            animation: own?.animation ?? "",
                          });
                        }}
                        className="text-[11px] font-bold text-orange-600 hover:text-orange-700"
                      >
                        Personnaliser (texte, emoji, animation)
                      </button>
                      {own && (
                        <button
                          type="button"
                          onClick={() => void remove(preset.id)}
                          className="text-[11px] font-semibold text-gray-400 hover:text-red-500"
                        >
                          Réinitialiser
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
