"use client";

/**
 * IBXpress – Administration : ORGANISATION DES PAGES.
 *
 * L'administration voit ici, dans l'ordre réel d'affichage :
 *   * chaque section de la page (nom, type, état, configuration) ;
 *   * l'APERÇU des bannières réellement diffusées dans l'emplacement choisi,
 *     avec leur NOM — ce que l'acheteur verra exactement ;
 *   * de quoi MONTER / DESCENDRE, ACTIVER / DÉSACTIVER, RENOMMER, CONFIGURER
 *     (emplacement publicitaire, source et nombre de produits, mise en page),
 *     AJOUTER et SUPPRIMER une section.
 *
 * Aucun ordre n'est imposé par le code : ce qui est enregistré ici est ce que la
 * page affiche (table `page_sections`, migration 84).
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SHOP_CATEGORY_OPTIONS } from "../../lib/products/categories";
import {
  BANNER_PLACEMENTS,
  BANNER_PLACEMENT_LABELS,
  LIMITS,
  PRODUCT_SOURCES,
  PRODUCT_SOURCE_LABELS,
  SECTION_KINDS,
  SECTION_KIND_LABELS,
  SECTION_LAYOUTS,
  SECTION_LAYOUT_LABELS,
  SECTION_PAGES,
  SECTION_PAGE_LABELS,
  SECTION_TEMPLATES,
  moveSection,
} from "../../lib/pages/sectionTypes";

const PAGE_TARGET = "home";

const inputClass =
  "w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-200";

function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-gray-600">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-gray-400">{hint}</span>}
    </label>
  );
}

function Select({ value, onChange, options, disabled }) {
  return (
    <select
      className={`${inputClass} ${disabled ? "opacity-50" : ""}`}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function NumberInput({ value, onChange, min, max, disabled }) {
  return (
    <input
      type="number"
      className={`${inputClass} ${disabled ? "opacity-50" : ""}`}
      value={value ?? ""}
      min={min}
      max={max}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/**
 * Bannières réellement diffusées, par emplacement (API publique du marketplace).
 * Sert à l'APERÇU : l'administration voit la photo et le nom de ce qui partira
 * en ligne, dans le bon emplacement — sans publier quoi que ce soit.
 */
function useBannerPreview() {
  const [banners, setBanners] = useState({});

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/marketplace/banners", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      setBanners(payload?.data?.banners ?? {});
    } catch {
      setBanners({});
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return banners;
}

/** Aperçu compact d'un emplacement : nom + visuel de chaque bannière diffusée. */
function PlacementPreview({ banners, placement }) {
  const list = banners?.[placement] ?? [];

  if (list.length === 0) {
    return (
      <p className="text-[11px] text-gray-400 bg-gray-50 border border-dashed border-gray-200 rounded-xl px-3 py-2">
        Aucune bannière dans cet emplacement pour le moment : la section reste masquée
        jusqu&apos;à la prochaine campagne ou bannière.
      </p>
    );
  }

  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
      {list.map((banner) => (
        <div
          key={banner.id}
          className="flex-shrink-0 w-40 border border-gray-100 rounded-xl overflow-hidden bg-white"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={banner.imageUrl}
            alt={banner.title ?? "Bannière"}
            className="w-full h-16 object-cover bg-gray-50"
          />
          <div className="p-2">
            <p className="text-[11px] font-bold text-gray-800 line-clamp-1">
              {banner.title ?? "(sans nom)"}
            </p>
            <p className="text-[10px] text-gray-500 line-clamp-1">
              {banner.kind === "admin_ad" ? "Administration" : banner.sellerName ?? "Vendeur"}
            </p>
            {banner.badge && (
              <span className="inline-block mt-1 text-[10px] font-bold bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full">
                {banner.badge}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Configuration d'une section : le formulaire s'adapte au TYPE. Rien n'est
 * enregistré avant l'appui sur « Enregistrer » (l'aperçu, lui, est immédiat).
 */
function SectionEditor({ section, banners, onSave, saving }) {
  const [draft, setDraft] = useState(section);

  useEffect(() => {
    setDraft(section);
  }, [section]);

  const kind = draft.kind;
  const settings = draft.settings ?? {};

  const setSetting = (key, value) =>
    setDraft((prev) => ({ ...prev, settings: { ...(prev.settings ?? {}), [key]: value } }));

  const placementOptions = BANNER_PLACEMENTS.map((code) => ({
    value: code,
    label: BANNER_PLACEMENT_LABELS[code] ?? code,
  }));
  const sourceOptions = PRODUCT_SOURCES.map((code) => ({
    value: code,
    label: PRODUCT_SOURCE_LABELS[code] ?? code,
  }));
  const layoutOptions = SECTION_LAYOUTS.map((code) => ({
    value: code,
    label: SECTION_LAYOUT_LABELS[code] ?? code,
  }));
  const categoryOptions = [
    { value: "", label: "— choisir une catégorie —" },
    ...SHOP_CATEGORY_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
  ];

  const showsBanner = kind === "banner" || kind === "promo";
  const showsProducts = kind === "products" || kind === "promo";

  return (
    <div className="border border-orange-100 bg-orange-50/40 rounded-2xl p-4 mt-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <Field label="Nom affiché sur la page">
          <input
            className={inputClass}
            value={draft.label}
            maxLength={80}
            onChange={(event) => setDraft((prev) => ({ ...prev, label: event.target.value }))}
          />
        </Field>

        <Field label="Type de section">
          <Select
            value={kind}
            onChange={(value) => setDraft((prev) => ({ ...prev, kind: value, settings: {} }))}
            options={SECTION_KINDS.map((code) => ({
              value: code,
              label: SECTION_KIND_LABELS[code] ?? code,
            }))}
          />
        </Field>

        {showsBanner && (
          <Field label="Emplacement publicitaire" hint="La régie publie déjà dans ces emplacements.">
            <Select
              value={settings.placement ?? "top"}
              onChange={(value) => setSetting("placement", value)}
              options={placementOptions}
            />
          </Field>
        )}

        {showsProducts && (
          <Field label="Source des produits">
            <Select
              value={settings.productSource ?? "new"}
              onChange={(value) => setSetting("productSource", value)}
              options={sourceOptions}
            />
          </Field>
        )}

        {settings.productSource === "category" && showsProducts && (
          <Field label="Catégorie">
            <Select
              value={settings.category ?? ""}
              onChange={(value) => setSetting("category", value)}
              options={categoryOptions}
            />
          </Field>
        )}

        {showsProducts && (
          <Field
            label="Nombre de produits"
            hint={`Entre ${LIMITS.productLimit.min} et ${LIMITS.productLimit.max}`}
          >
            <NumberInput
              value={settings.productLimit}
              min={LIMITS.productLimit.min}
              max={LIMITS.productLimit.max}
              onChange={(value) => setSetting("productLimit", Number(value))}
            />
          </Field>
        )}

        {showsProducts && (
          <Field label="Affichage">
            <Select
              value={settings.layout ?? "grid"}
              onChange={(value) => setSetting("layout", value)}
              options={layoutOptions}
            />
          </Field>
        )}

        {showsProducts && settings.layout === "grid" && (
          <Field label="Colonnes (grand écran)">
            <NumberInput
              value={settings.columns}
              min={LIMITS.columns.min}
              max={LIMITS.columns.max}
              onChange={(value) => setSetting("columns", Number(value))}
            />
          </Field>
        )}

        {kind === "categories" && (
          <Field label="Nombre de catégories">
            <NumberInput
              value={settings.categoryLimit}
              min={LIMITS.categoryLimit.min}
              max={LIMITS.categoryLimit.max}
              onChange={(value) => setSetting("categoryLimit", Number(value))}
            />
          </Field>
        )}

        {kind === "categories" && (
          <Field label="Visuels des catégories" hint="Décochez pour n'afficher que l'icône.">
            <label className="flex items-center gap-2 text-sm text-gray-700 py-2">
              <input
                type="checkbox"
                className="w-4 h-4 accent-orange-500"
                checked={settings.showImages !== false}
                onChange={(event) => setSetting("showImages", event.target.checked)}
              />
              Afficher les images
            </label>
          </Field>
        )}

        {kind === "shops" && (
          <Field label="Nombre de boutiques">
            <NumberInput
              value={settings.shopLimit}
              min={LIMITS.shopLimit.min}
              max={LIMITS.shopLimit.max}
              onChange={(value) => setSetting("shopLimit", Number(value))}
            />
          </Field>
        )}

        {kind === "category_rows" && (
          <Field label="Nombre de rayons">
            <NumberInput
              value={settings.rowCount}
              min={LIMITS.rowCount.min}
              max={LIMITS.rowCount.max}
              onChange={(value) => setSetting("rowCount", Number(value))}
            />
          </Field>
        )}

        {showsBanner && (
          <Field label="Hauteur maximale du bandeau (px)" hint="120 à 520 px.">
            <NumberInput
              value={settings.maxHeight}
              min={LIMITS.maxHeight.min}
              max={LIMITS.maxHeight.max}
              onChange={(value) => setSetting("maxHeight", Number(value))}
            />
          </Field>
        )}
      </div>

      {showsBanner && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-gray-600 mb-1">
            Aperçu des bannières de cet emplacement
          </p>
          <PlacementPreview banners={banners} placement={settings.placement} />
        </div>
      )}

      <div className="flex items-center gap-2 mt-4">
        <button
          type="button"
          onClick={() => onSave(draft)}
          disabled={saving}
          className="px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
        >
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </div>
  );
}

/**
 * Gestionnaire d'organisation des pages.
 *
 * Tout ce qui est enregistré ici s'applique IMMÉDIATEMENT à la page publique :
 * ordre, noms, activation, emplacement publicitaire, produits affichés.
 */
export default function AdminPagesPanel() {
  const [page, setPage] = useState(PAGE_TARGET);
  const [ref, setRef] = useState("");
  const [sections, setSections] = useState([]);
  const [state, setState] = useState({ loading: true, available: true, notice: null });
  const [notice, setNotice] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const banners = useBannerPreview();

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const query = `?page=${encodeURIComponent(page)}&ref=${encodeURIComponent(ref)}`;
      const response = await fetch(`/api/admin/pages${query}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setNotice({ type: "error", text: payload?.error ?? "Lecture impossible." });
        setSections([]);
        setState({ loading: false, available: false, notice: null });
        return;
      }

      setSections(payload?.data?.sections ?? []);
      setState({
        loading: false,
        available: payload?.data?.available !== false,
        notice: payload?.data?.notice ?? null,
      });
    } catch {
      setNotice({ type: "error", text: "Réseau indisponible : la page est conservée telle quelle." });
      setState({ loading: false, available: false, notice: null });
    }
  }, [page, ref]);

  useEffect(() => {
    load();
  }, [load]);

  /** Enregistre une section (nom, type, activation, configuration). */
  const saveSection = async (draft) => {
    setSavingId(draft.id);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/pages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          label: draft.label,
          kind: draft.kind,
          isEnabled: draft.isEnabled,
          settings: draft.settings,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Enregistrement impossible.");

      setSections((prev) => prev.map((item) => (item.id === draft.id ? payload.data.section : item)));
      setEditingId(null);
      setNotice({ type: "success", text: payload?.data?.message ?? "Section enregistrée." });
    } catch (error) {
      setNotice({ type: "error", text: error.message });
    } finally {
      setSavingId(null);
    }
  };

  /** Active / désactive une section sans ouvrir le formulaire. */
  const toggleEnabled = async (section) => {
    setSections((prev) =>
      prev.map((item) => (item.id === section.id ? { ...item, isEnabled: !item.isEnabled } : item)),
    );
    await saveSection({ ...section, isEnabled: !section.isEnabled });
    setEditingId(null);
  };

  /** Monte / descend une section, puis enregistre l'ordre complet. */
  const move = async (id, delta) => {
    const next = moveSection(sections, id, delta);
    setSections(next);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reorder", page, ref, ids: next.map((item) => item.id) }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Ordre non enregistré.");
      setNotice({ type: "success", text: "Nouvel ordre appliqué à la page." });
    } catch (error) {
      setNotice({ type: "error", text: error.message });
      load();
    }
  };

  /** Supprime une section. */
  const remove = async (section) => {
    if (!window.confirm(`Supprimer la section « ${section.label} » ?`)) return;
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/pages?id=${encodeURIComponent(section.id)}`, {
        method: "DELETE",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Suppression impossible.");
      setSections((prev) => prev.filter((item) => item.id !== section.id));
      setNotice({ type: "success", text: "Section supprimée." });
    } catch (error) {
      setNotice({ type: "error", text: error.message });
    }
  };

  /** Ajoute une section à partir d'un modèle. */
  const add = async (template) => {
    setAdding(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          page,
          ref,
          key: `${template.kind}_${Date.now().toString(36)}`,
          label: template.label,
          kind: template.kind,
          settings: template.settings,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Ajout impossible.");
      setSections((prev) => [...prev, payload.data.section]);
      setEditingId(payload.data.section.id);
      setNotice({ type: "success", text: payload?.data?.message ?? "Section ajoutée." });
    } catch (error) {
      setNotice({ type: "error", text: error.message });
    } finally {
      setAdding(false);
    }
  };

  const countFor = (placement) => (banners?.[placement] ?? []).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <span aria-hidden="true" className="material-icons text-orange-500">view_quilt</span>
            Organisation des pages
          </h2>
          <p className="text-xs text-gray-500 mt-1 max-w-xl">
            L&apos;ordre, les noms, la visibilité et l&apos;emplacement publicitaire de chaque
            section. Ce qui est enregistré ici est exactement ce que la page affiche — sans
            modification du code.
          </p>
        </div>
        <Link
          href="/dashboard"
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:border-orange-300 hover:text-orange-600"
        >
          Voir la page
        </Link>
      </div>

      {!state.available && (
        <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 mb-4">
          {state.notice ??
            "La table « page_sections » n'existe pas encore : exécutez la migration 84 dans Supabase. La page utilise sa composition par défaut en attendant."}
        </p>
      )}

      {notice && (
        <p
          className={`text-xs rounded-xl px-3 py-2 mb-4 border ${
            notice.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-green-50 border-green-200 text-green-700"
          }`}
        >
          {notice.text}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        <Field label="Page organisée">
          <Select
            value={page}
            onChange={(value) => setPage(value)}
            options={SECTION_PAGES.map((code) => ({
              value: code,
              label: SECTION_PAGE_LABELS[code] ?? code,
            }))}
          />
        </Field>
        <Field
          label="Ciblage (facultatif)"
          hint="Vide = la page entière. Sinon : slug de catégorie, identifiant de produit ou de boutique."
        >
          <input
            className={inputClass}
            value={ref}
            placeholder="electronics, 8f12…, boutique…"
            onChange={(event) => setRef(event.target.value)}
          />
        </Field>
      </div>

      {state.loading && <p className="text-sm text-gray-500">Chargement de la composition…</p>}

      {!state.loading && sections.length === 0 && (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-xl px-4 py-3">
          Cette page n&apos;a aucune section : ajoutez-en une ci-dessous, ou rétablissez la
          composition en réexécutant la migration 84.
        </p>
      )}

      {sections.map((section, index) => {
        const placement = section.settings?.placement;
        const isOpen = editingId === section.id;

        return (
          <div
            key={section.id}
            className={`border rounded-2xl mb-2 ${
              section.isEnabled ? "border-gray-100" : "border-dashed border-gray-200 bg-gray-50/60"
            }`}
          >
            <div className="flex flex-wrap items-center gap-3 p-3">
              <span className="w-7 h-7 flex-shrink-0 rounded-lg bg-orange-100 text-orange-700 text-xs font-bold flex items-center justify-center">
                {index + 1}
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-gray-900 truncate">
                  {section.label}
                  {!section.isEnabled && (
                    <span className="ml-2 text-[10px] font-bold text-gray-500 bg-gray-200 px-1.5 py-0.5 rounded-full">
                      désactivée
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-gray-500 truncate">
                  {SECTION_KIND_LABELS[section.kind] ?? section.kind}
                  {placement && ` · ${BANNER_PLACEMENT_LABELS[placement] ?? placement}`}
                  {placement && ` · ${countFor(placement)} bannière(s) diffusée(s)`}
                  {section.settings?.productSource &&
                    ` · ${PRODUCT_SOURCE_LABELS[section.settings.productSource] ?? ""}`}
                </p>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => move(section.id, -1)}
                  disabled={index === 0}
                  title="Monter"
                  className="w-8 h-8 rounded-lg border border-gray-200 text-gray-600 hover:border-orange-300 disabled:opacity-30"
                >
                  <span className="material-icons text-base">arrow_upward</span>
                </button>
                <button
                  type="button"
                  onClick={() => move(section.id, 1)}
                  disabled={index === sections.length - 1}
                  title="Descendre"
                  className="w-8 h-8 rounded-lg border border-gray-200 text-gray-600 hover:border-orange-300 disabled:opacity-30"
                >
                  <span className="material-icons text-base">arrow_downward</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleEnabled(section)}
                  title={section.isEnabled ? "Désactiver" : "Activer"}
                  className={`w-8 h-8 rounded-lg border ${
                    section.isEnabled
                      ? "border-green-200 text-green-600"
                      : "border-gray-200 text-gray-400"
                  }`}
                >
                  <span className="material-icons text-base">
                    {section.isEnabled ? "visibility" : "visibility_off"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(isOpen ? null : section.id)}
                  className="px-3 h-8 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:border-orange-300 hover:text-orange-600"
                >
                  {isOpen ? "Fermer" : "Configurer"}
                </button>
                <button
                  type="button"
                  onClick={() => remove(section)}
                  title="Supprimer"
                  className="w-8 h-8 rounded-lg border border-red-100 text-red-500 hover:bg-red-50"
                >
                  <span className="material-icons text-base">delete</span>
                </button>
              </div>
            </div>

            {isOpen && (
              <div className="px-3 pb-3">
                <SectionEditor
                  section={section}
                  banners={banners}
                  onSave={saveSection}
                  saving={savingId === section.id}
                />
              </div>
            )}
          </div>
        );
      })}

      <div className="mt-5 pt-4 border-t border-gray-100">
        <p className="text-xs font-semibold text-gray-600 mb-2">
          Ajouter une section {adding && "…"}
        </p>
        <div className="flex flex-wrap gap-2">
          {SECTION_TEMPLATES.map((template) => (
            <button
              key={`${template.kind}-${template.label}`}
              type="button"
              disabled={adding}
              onClick={() => add(template)}
              className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:border-orange-300 hover:text-orange-600 disabled:opacity-50"
            >
              + {template.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}


