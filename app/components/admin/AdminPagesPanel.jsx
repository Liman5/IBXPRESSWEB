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
import { getAccessToken } from "../../lib/delivery/clientApi";
import { CATEGORIES } from "../../lib/mockMarketplace";
import { CATEGORY_IMAGES, CATEGORY_IMAGES_ARE_MOCK } from "../../lib/marketplace/categoryImages";
import { SHOP_CATEGORY_OPTIONS } from "../../lib/products/categories";
import MarketplaceBanner from "../marketplace/MarketplaceBanner";
import { HeroBento } from "../marketplace/HomeSections";
import { BannerPreview, DisplayScale } from "../banners/BannerFormatPicker";
import SectionSketch, { SECTION_KIND_HINTS } from "./SectionKindPreview";
import {
  BANNER_ANIMATIONS,
  BANNER_ANIMATION_LABELS,
  BANNER_PLACEMENTS,
  BANNER_PLACEMENT_LABELS,
  HERO_SLOTS,
  HERO_SLOT_DEFAULT_PLACEMENT,
  HERO_SLOT_LABELS,
  LIMITS,
  PRODUCT_SOURCES,
  PRODUCT_SOURCE_LABELS,
  ROTATION_MS,
  SECTION_KINDS,
  SECTION_KIND_LABELS,
  SECTION_LAYOUTS,
  SECTION_LAYOUT_LABELS,
  SECTION_PAGES,
  SECTION_PAGE_LABELS,
  SECTION_SLOTS,
  SECTION_SLOT_LABELS,
  SECTION_TEMPLATES,
  TILE_STYLES,
  TILE_STYLE_LABELS,
  moveSection,
  regieCodesForSection,
  sanitizeSettings,
  sectionForPlacementCode,
} from "../../lib/pages/sectionTypes";

const PAGE_TARGET = "home";

/**
 * Onglets de l'écran. Tout était empilé dans un seul long défilement (guide,
 * emplacements, plan, sections, visuels) : on sépare maintenant les usages pour
 * que chaque chose soit à sa place.
 */
const VIEWS = [
  { id: "layout", label: "Organisation", icon: "view_quilt" },
  { id: "images", label: "Visuels de catégories", icon: "image" },
  { id: "help", label: "Guide & emplacements", icon: "help_outline" },
];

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

/**
 * Étiquette compacte (« bannière », « Animation : Fondu »…). Remplace les longues
 * phrases descriptives qui rendaient chaque ligne difficile à lire.
 */
function Chip({ children, tone = "gray" }) {
  const tones = {
    gray: "bg-gray-100 text-gray-600",
    orange: "bg-orange-100 text-orange-700",
    muted: "bg-gray-200 text-gray-500",
    green: "bg-green-100 text-green-700",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
        tones[tone] ?? tones.gray
      }`}
    >
      {children}
    </span>
  );
}

/** Titre de groupe dans un formulaire : occupe toute la largeur de la grille et
 * sépare les réglages en blocs lisibles (« Emplacement & animation », « Contenu
 * affiché »…). Sans cela, tous les champs se ressemblaient.
 */
function FieldGroupTitle({ icon, title, hint }) {
  return (
    <div className="col-span-full flex items-center gap-2 mt-2 mb-1 border-b border-orange-100 pb-1.5">
      {icon && (
        <span className="material-icons text-orange-500 text-base" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="text-[11px] font-bold uppercase tracking-wide text-orange-700">
        {title}
      </span>
      {hint && <span className="text-[11px] text-gray-400">— {hint}</span>}
    </div>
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
            {/*
             * PROVENANCE : l'ancien système (migration 42 : annonces de
             * l'administration et parrainages de vendeurs validés) et la régie
             * (migration 82 : campagnes payées) alimentent LES MÊMES
             * emplacements. On le dit, pour que l'administration sache toujours
             * d'où vient ce qu'elle voit.
             */}
            <p className="text-[10px] text-gray-500 line-clamp-1">
              {banner.bannerCampaignId
                ? `Régie · ${banner.placementCode ?? "?"}`
                : banner.kind === "admin_ad"
                  ? "Administration (annonce)"
                  : "Vendeur (parrainage validé)"}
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
 * APERÇU RÉEL : on affiche la bannière avec LE MÊME composant que la vitrine
 * (`MarketplaceBanner`). Ce que l'administration voit ici est donc exactement ce
 * que l'acheteur verra — rotation, fondu, pastille, bouton et textes compris.
 */
function BannerLivePreview({ banners, placement, settings, kind, products = [] }) {
  /*
   * COMPOSITION VEDETTE : on assemble ses 4 cases comme le fait la vitrine et on
   * réutilise le MÊME composant (`HeroBento`) — l'aperçu ne peut donc pas
   * diverger de la page réelle, y compris sur la disparition d'une case vide.
   */
  if (kind === "hero") {
    const cells = HERO_SLOTS.map((slot) => ({
      slot,
      banners: banners?.[settings?.[slot] ?? HERO_SLOT_DEFAULT_PLACEMENT[slot]] ?? [],
    })).filter((cell) => cell.banners.length > 0);

    if (cells.length === 0) {
      return (
        <p className="text-[11px] text-gray-400 bg-white border border-dashed border-gray-200 rounded-xl px-3 py-3">
          Aperçu indisponible : aucune campagne ne diffuse dans les emplacements de
          cette composition. Créez une bannière dans « Bannières &amp; pub ».
        </p>
      );
    }

    const main = cells.find((cell) => cell.slot === "main") ?? cells[0];

    /* Les DEUX vues, comme sur la page : grand écran et téléphone. L'aperçu ne
       compte aucune impression (elles sont réservées aux vrais affichages). */
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-2xl p-3 space-y-3">
        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
          Aperçu réel — composition vedette ({cells.length} case(s) alimentée(s))
        </p>

        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1 flex items-center gap-1">
            <span className="material-icons text-sm">desktop_windows</span>
            Vue GRAND ÉCRAN
          </p>
          <HeroBento
            id={`apercu-web-${placement}`}
            cells={cells}
            rowPx={settings?.maxHeight}
            rotationMs={settings?.rotationMs}
            animation={settings?.animation}
            products={products}
            layout="desktop"
            track={false}
          />
        </div>

        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1 flex items-center gap-1">
            <span className="material-icons text-sm">smartphone</span>
            Vue TÉLÉPHONE — carrousel + fiche produit carrée
          </p>
          <div className="max-w-[380px]">
            <HeroBento
              id={`apercu-mobile-${placement}`}
              cells={cells}
              rowPx={settings?.maxHeight}
              rotationMs={settings?.rotationMs}
              animation={settings?.animation}
              products={products}
              layout="mobile"
              track={false}
            />
          </div>
        </div>

        <BannerPreview
          width={main.banners[0]?.width ?? 1200}
          height={main.banners[0]?.height ?? 400}
          maxHeight={settings?.maxHeight}
          animation={settings?.animation}
        />
      </div>
    );
  }

  const list = banners?.[placement] ?? [];

  if (list.length === 0) {
    return (
      <p className="text-[11px] text-gray-400 bg-white border border-dashed border-gray-200 rounded-xl px-3 py-3">
        Aperçu indisponible : aucune bannière n&apos;est diffusée dans cet emplacement.
        Créez-en une dans « Bannières &amp; pub » (onglet « Nouvelle bannière »), ou
        attendez la validation d&apos;une campagne vendeur.
      </p>
    );
  }

  return (
    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-3 space-y-3">
      <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
        Aperçu réel — {list.length} bannière(s)
      </p>
      <MarketplaceBanner
        banners={list}
        maxHeight={settings?.maxHeight}
        rotationMs={settings?.rotationMs}
        animation={settings?.animation}
        track={false}
      />

      {/*
       * APERÇU DE FORMAT : on reprend le FORMAT RÉEL de la bannière diffusée
       * (largeur × hauteur de l'emplacement) pour montrer, chiffres à l'appui,
       * ce que donne la taille choisie sur le web et sur mobile. Si aucune
       * bannière n'est diffusée, on montre le format de référence 1200 × 400.
       */}
      <BannerPreview
        width={list[0]?.width ?? 1200}
        height={list[0]?.height ?? 400}
        maxHeight={settings?.maxHeight}
        animation={settings?.animation}
      />
    </div>
  );
}

/**
 * Configuration d'une section : le formulaire s'adapte au TYPE. Rien n'est
 * enregistré avant l'appui sur « Enregistrer » (l'aperçu, lui, est immédiat).
 */
/**
 * Section prête pour le formulaire : sa configuration est COMPLÉTÉE par les
 * valeurs par défaut de son type. Les champs ne peuvent donc jamais afficher
 * « vide » (ce qui donnait l'impression d'un formulaire cassé), et une section
 * créée avant qu'une option existe reste modifiable.
 */
function withDefaults(section) {
  return {
    ...section,
    settings: sanitizeSettings(section.kind, section.settings),
  };
}

function SectionEditor({ section, banners, products = [], page = "home", onSave, saving }) {
  const [draft, setDraft] = useState(() => withDefaults(section));
  const [search, setSearch] = useState("");

  useEffect(() => {
    setDraft(withDefaults(section));
  }, [section]);

  const kind = draft.kind;
  const settings = draft.settings ?? {};

  const setSetting = (key, value) =>
    setDraft((prev) => ({ ...prev, settings: { ...(prev.settings ?? {}), [key]: value } }));

  /** Critères de la sélection automatique (note, remise, prix, stock). */
  const setCriteria = (key, value) =>
    setDraft((prev) => ({
      ...prev,
      settings: {
        ...(prev.settings ?? {}),
        criteria: { ...(prev.settings?.criteria ?? {}), [key]: value },
      },
    }));

  /** Sélection MANUELLE : l'ordre d'appui est l'ordre d'affichage. */
  const chosen = Array.isArray(settings.productIds) ? settings.productIds : [];
  const toggleProduct = (id) => {
    const next = chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id];
    setSetting("productIds", next);
  };

  /** Liste affichée dans le choix manuel (recherche par nom ou catégorie). */
  const needle = search.trim().toLowerCase();
  const visibleProducts = (products ?? [])
    .filter((product) =>
      needle ? `${product.name} ${product.category}`.toLowerCase().includes(needle) : true,
    )
    .slice(0, 40);

  const placementOptions = BANNER_PLACEMENTS.map((code) => {
    // On nomme AUSSI les emplacements de la régie qui aboutissent ici : le lien
    // entre « Bannières & pub » (régie) et cet écran devient ainsi explicite.
    const codes = regieCodesForSection(code);
    // Combien de bannières sont réellement diffusées : l'administration sait donc
    // ce qui va s'afficher AVANT d'enregistrer.
    const count = (banners?.[code] ?? []).length;
    return {
      value: code,
      label: `${BANNER_PLACEMENT_LABELS[code] ?? code}${codes.length > 0 ? ` — ${codes.join(", ")}` : ""}${
        count > 0 ? ` — ${count} bannière(s)` : " — vide"
      }`,
    };
  });
  /*
   * Cases de la COMPOSITION VEDETTE : la première option permet de laisser une
   * case VIDE. Sans elle, l'administration était obligée de replacer une bannière
   * déjà affichée ailleurs — alors qu'une composition peut très bien n'avoir que
   * deux ou trois bannières.
   */
  const heroSlotOptions = [
    { value: "", label: "Aucune (case vide)" },
    ...placementOptions,
  ];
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
  const showsProducts = kind === "products" || kind === "promo" || kind === "deals";

  return (
    <div className="border border-orange-100 bg-orange-50/40 rounded-2xl p-4 mt-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <FieldGroupTitle icon="badge" title="Identité" hint="ce que voit l'acheteur" />

        <Field label="Nom affiché sur la page">
          <input
            className={inputClass}
            value={draft.label}
            maxLength={80}
            onChange={(event) => setDraft((prev) => ({ ...prev, label: event.target.value }))}
          />
        </Field>
        <Field
          label="Type de section"
          hint="La configuration compatible est conservée (l'emplacement d'une bannière, sa hauteur, son animation)."
        >
          <Select
            value={kind}
            /*

             * CHANGER DE TYPE NE DOIT RIEN EFFACER.
             *
             * Avant, on repartait de `settings: {}` : le formulaire affichait
             * alors des champs vides (nombre de produits, colonnes… non définis)
             * et surtout la bannière PERDAIT son emplacement — elle disparaissait
             * donc de la page, même après enregistrement.
             *
             * `sanitizeSettings` remplit les valeurs par défaut du NOUVEAU type
             * tout en CONSERVANT celles qui restent valables (pour une bannière :
             * emplacement, hauteur, animation, délai). La base applique la même
             * règle à l'enregistrement : les deux ne peuvent pas diverger.
             */
            onChange={(value) =>
              setDraft((prev) => ({
                ...prev,
                kind: value,
                settings: sanitizeSettings(value, prev.settings),
              }))
            }
            options={SECTION_KINDS.map((code) => ({
              value: code,
              label: SECTION_KIND_LABELS[code] ?? code,
            }))}
          />
        </Field>

        {/* VISUEL DÉMONSTRATIF : à quoi ressemble ce type de section. On montre la
            disposition réelle des blocs, donc plus besoin de l'imaginer. */}
        <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-gray-200 bg-white p-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="sm:w-48 flex-shrink-0 rounded-lg bg-gray-50 p-2">
              <SectionSketch kind={kind} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900">
                {SECTION_KIND_LABELS[kind] ?? kind}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {SECTION_KIND_HINTS[kind] ?? ""}
              </p>
            </div>
          </div>
        </div>

        {/* OÙ la section s'insère dans la page.
            Sur une page qui contient déjà une grille (catégorie, boutique), ce
            réglage décide si elle passe AVANT, ENTRE ou APRÈS la grille.
            Sur l'accueil, « Entre les produits » insère la bannière APRÈS les
            « produits avant » de la section de produits qui la précède : c'est
            ce qui ESPACE deux bannières. */}
        <Field
          label="Position dans la page"
          hint={
            page === "home"
              ? "« Entre deux grilles de produits » place la bannière au milieu de la section de produits précédente."
              : "Avant / entre / après la grille de produits de la page."
          }
        >
          <Select
            value={settings.slot ?? "after"}
            onChange={(value) => setSetting("slot", value)}
            options={SECTION_SLOTS.map((code) => ({
              value: code,
              label: SECTION_SLOT_LABELS[code] ?? code,
            }))}
          />
        </Field>

        {showsBanner && (
          <>
            <FieldGroupTitle
              icon="campaign"
              title="Emplacement & animation"
              hint="où la bannière s'affiche et comment elle tourne"
            />
            <Field
              label="Emplacement publicitaire"
              hint="La régie ET les annonces/parrainages existants publient dans ces emplacements."
            >
              <Select
                value={settings.placement ?? "top"}
                onChange={(value) => setSetting("placement", value)}
                options={placementOptions}
              />
            </Field>
            {/* La TAILLE se règle par boutons : personne ne connaît de pixels. */}
            <div className="sm:col-span-2 lg:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">
                Taille d&apos;affichage du bandeau
              </span>
              <DisplayScale
                maxHeight={settings.maxHeight}
                onChange={(value) => setSetting("maxHeight", value)}
                hint="XS → XL, puis − / + pour affiner. La photo n'est jamais déformée : seule la hauteur du bandeau change."
              />
            </div>
            <Field
              label="Animation des bannières"
              hint="Utilisée quand plusieurs bannières se partagent l'emplacement."
            >
              <Select
                value={settings.animation ?? "slide"}
                onChange={(value) => setSetting("animation", value)}
                options={BANNER_ANIMATIONS.map((code) => ({
                  value: code,
                  label: BANNER_ANIMATION_LABELS[code] ?? code,
                }))}
              />
            </Field>
            <Field
              label="Délai entre deux bannières (secondes)"
              hint={`${ROTATION_MS.min / 1000} à ${ROTATION_MS.max / 1000} s. Sans effet si l'animation est « Aucune ».`}
            >
              <NumberInput
                value={Math.round((settings.rotationMs ?? ROTATION_MS.fallback) / 1000)}
                min={ROTATION_MS.min / 1000}
                max={ROTATION_MS.max / 1000}
                onChange={(value) => setSetting("rotationMs", Number(value) * 1000)}
              />
            </Field>
          </>
        )}

        {kind === "hero" && (
          <>
            <FieldGroupTitle
              icon="dashboard_customize"
              title="Composition vedette"
              hint="une case = un emplacement de la régie"
            />
            {/* Les 4 cases de la composition. Chacune lit un emplacement :
                une case vide disparaît et la mise en page se réorganise seule. */}
            {HERO_SLOTS.map((slot) => (
              <Field
                key={slot}
                label={HERO_SLOT_LABELS[slot]}
                hint="« Aucune » laisse la case vide : la composition s'ajuste sans réutiliser une bannière déjà affichée ailleurs."
              >
                <Select
                  value={settings[slot] ?? HERO_SLOT_DEFAULT_PLACEMENT[slot]}
                  onChange={(value) => setSetting(slot, value)}
                  options={heroSlotOptions}
                />
              </Field>
            ))}

            <div className="sm:col-span-2 lg:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold text-gray-600">
                Taille de la grande bannière
              </span>
              <DisplayScale
                maxHeight={settings.maxHeight}
                onChange={(value) => setSetting("maxHeight", value)}
                hint="Les trois autres cases en dérivent : les cases d'une même ligne restent alignées."
              />
            </div>

            <Field
              label="Fiche produit à côté du carrousel"
              hint="Sur téléphone uniquement. La fiche est la première du catalogue de la page ; s'il n'y a aucun produit, le carrousel prend toute la largeur."
            >
              <label className="flex items-center gap-2 text-sm text-gray-700 py-2">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-orange-500"
                  checked={settings.showProductTile !== false}
                  onChange={(event) => setSetting("showProductTile", event.target.checked)}
                />
                Afficher la fiche carrée
              </label>
            </Field>

            <Field
              label="Animation des bannières"
              hint="Utilisée quand plusieurs bannières se partagent un même emplacement."
            >
              <Select
                value={settings.animation ?? "slide"}
                onChange={(value) => setSetting("animation", value)}
                options={BANNER_ANIMATIONS.map((code) => ({
                  value: code,
                  label: BANNER_ANIMATION_LABELS[code] ?? code,
                }))}
              />
            </Field>
            <Field
              label="Délai entre deux bannières (secondes)"
              hint={`${ROTATION_MS.min / 1000} à ${ROTATION_MS.max / 1000} s. Sans effet si l'animation est « Aucune ».`}
            >
              <NumberInput
                value={Math.round((settings.rotationMs ?? ROTATION_MS.fallback) / 1000)}
                min={ROTATION_MS.min / 1000}
                max={ROTATION_MS.max / 1000}
                onChange={(value) => setSetting("rotationMs", Number(value) * 1000)}
              />
            </Field>
          </>
        )}

        {showsProducts && (
          <>
            <FieldGroupTitle
              icon="inventory_2"
              title="Contenu affiché"
              hint="quels produits, combien, et comment les présenter"
            />
            <Field label="Source des produits">
            <Select
              value={settings.productSource ?? "new"}
              onChange={(value) => setSetting("productSource", value)}
              options={sourceOptions}
            />
          </Field>
          </>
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

        {showsProducts && settings.productSource === "auto" && (
          <>
            <Field label="Note minimale" hint="0 = aucune exigence.">
              <NumberInput
                value={settings.criteria?.minRating}
                min={0}
                max={5}
                onChange={(value) => setCriteria("minRating", Number(value))}
              />
            </Field>
            <Field label="Remise minimale (%)" hint="Calculée sur les prix réels.">
              <NumberInput
                value={settings.criteria?.minDiscount}
                min={0}
                max={90}
                onChange={(value) => setCriteria("minDiscount", Number(value))}
              />
            </Field>
            <Field label="Prix maximum (FCFA)" hint="0 = aucun plafond.">
              <NumberInput
                value={settings.criteria?.maxPrice}
                min={0}
                max={1000000}
                onChange={(value) => setCriteria("maxPrice", Number(value))}
              />
            </Field>
            <Field label="Disponibilité">
              <label className="flex items-center gap-2 text-sm text-gray-700 py-2">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-orange-500"
                  checked={settings.criteria?.onlyInStock !== false}
                  onChange={(event) => setCriteria("onlyInStock", event.target.checked)}
                />
                Uniquement les produits en stock
              </label>
            </Field>
          </>
        )}

        {/* Sélection MANUELLE : l'administration désigne les articles exacts,
            avec leur photo et leur prix. L'ordre des appuis = l'ordre affiché. */}
        {showsProducts && settings.productSource === "manual" && (
          <div className="lg:col-span-3 border border-gray-200 rounded-xl p-3 bg-white">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-xs font-semibold text-gray-600">
                Produits choisis ({chosen.length})
              </p>
              {chosen.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSetting("productIds", [])}
                  className="text-[11px] font-semibold text-gray-500 hover:text-red-600"
                >
                  Tout retirer
                </button>
              )}
            </div>

            <input
              className={inputClass}
              value={search}
              placeholder="Rechercher un produit (nom, catégorie)…"
              onChange={(event) => setSearch(event.target.value)}
            />

            {products.length === 0 && (
              <p className="text-[11px] text-gray-400 mt-2">
                Aucun produit publié pour le moment : cette liste se remplira dès la première
                publication d&apos;un vendeur.
              </p>
            )}

            <div className="max-h-56 overflow-y-auto mt-2 divide-y divide-gray-50">
              {visibleProducts.map((product) => {
                const rank = chosen.indexOf(product.id);
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => toggleProduct(product.id)}
                    className={`w-full flex items-center gap-3 p-2 text-left rounded-lg ${
                      rank >= 0 ? "bg-orange-50" : "hover:bg-gray-50"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={product.imageUrl}
                      alt=""
                      className="w-9 h-9 rounded-lg object-cover bg-gray-100 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-gray-800 truncate">
                        {product.name}
                      </span>
                      <span className="block text-[11px] text-gray-500">
                        {product.category} · {product.price} FCFA
                      </span>
                    </span>
                    {rank >= 0 && (
                      <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                        {rank + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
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

        {kind === "categories" && (
          <Field
            label="Présentation des catégories"
            hint="« Carte photo » = grande image carrée avec le nom lisible par-dessus, comme les grands marketplaces."
          >
            <Select
              value={settings.tileStyle ?? "card"}
              onChange={(value) => setSetting("tileStyle", value)}
              options={TILE_STYLES.map((code) => ({
                value: code,
                label: TILE_STYLE_LABELS[code] ?? code,
              }))}
            />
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

        {/* Fin de la promotion : alimente le COMPTE À REBOURS affiché aux acheteurs.
            Heure LOCALE du navigateur. Vide = aucun décompte (jamais de faux minuteur). */}
        {kind === "deals" && (
          <Field
            label="Fin de la promotion"
            hint="Le compte à rebours s'affiche tant que cette date n'est pas passée. Laissez vide pour l'enlever."
          >
            <input
              type="datetime-local"
              className={inputClass}
              value={settings.endsAt ? String(settings.endsAt).slice(0, 16) : ""}
              onChange={(event) => setSetting("endsAt", event.target.value || null)}
            />
          </Field>
        )}

        {/* ESPACEMENT : combien de produits avant cette section.
            C'est le réglage qui SÉPARE deux bannières : entre elles, il y a
            exactement ce nombre de produits. Il agit sur toutes les pages :
            sur une catégorie ou une boutique la grille est coupée en deux, sur
            l'accueil la découpe se fait dans la section de produits précédente. */}
        <Field
          label="Produits avant cette section"
          hint={
            page === "home"
              ? "La section de produits précédente est coupée : ce nombre d'articles, puis la bannière, puis le reste."
              : "La grille de la page est coupée : ce nombre d'articles, puis la section, puis le reste."
          }
        >
          <NumberInput
            value={settings.productsBefore}
            min={2}
            max={24}
            onChange={(value) => setSetting("productsBefore", Number(value))}
          />
        </Field>
      </div>

      {(showsBanner || kind === "hero") && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold text-gray-600">
            {kind === "hero"
              ? "Aperçu de la composition vedette"
              : "Aperçu des bannières de cet emplacement"}
          </p>
          {/* Le MÊME composant que la vitrine : ce qui est vu ici est vu par l'acheteur. */}
          <BannerLivePreview
            banners={banners}
            placement={settings.placement}
            settings={settings}
            kind={kind}
            products={products}
          />
          {kind !== "hero" && (
            <PlacementPreview banners={banners} placement={settings.placement} />
          )}
          <p className="text-[10px] text-gray-400">
            {kind === "hero"
              ? "Chaque case lit un emplacement de la régie ; une case sans campagne disparaît."
              : "Les vignettes ci-dessus détaillent chaque bannière, son nom et sa provenance."}
          </p>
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
 * Visuels des catégories : les vignettes utilisent d'abord des images de TEST
 * (voir `lib/marketplace/categoryImages.js`). Ici, l'administration colle
 * l'adresse de l'image DÉFINITIVE d'une catégorie : dès qu'elle est enregistrée,
 * elle s'affiche partout (barre des catégories et page d'accueil), sans
 * modification du code. Vider le champ = retour à la maquette.
 */
function CategoryImagesEditor({ images = {}, authHeaders, onSaved, onError }) {
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState("");

  const list = (CATEGORIES ?? []).filter(
    (category) => category.slug && category.slug !== "all" && category.value !== "All",
  );

  const valueOf = (slug) => (draft[slug] !== undefined ? draft[slug] : images[slug] ?? "");
  const mockOf = (slug) => CATEGORY_IMAGES[slug] ?? "";
  const preview = (slug) => valueOf(slug) || mockOf(slug) || "";

  const save = async (category) => {
    setSaving(category.slug);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/pages", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "categoryImage",
          slug: category.slug,
          label: category.label,
          imageUrl: valueOf(category.slug),
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "Enregistrement impossible.");

      setDraft((prev) => {
        const next = { ...prev };
        delete next[category.slug];
        return next;
      });
      onSaved(category.slug, payload?.data?.imageUrl ?? "");
    } catch (error) {
      onError(error.message);
    } finally {
      setSaving("");
    }
  };

  return (
    <div className="border border-gray-100 rounded-2xl divide-y divide-gray-50">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <p className="text-[11px] text-gray-500">
          <b>{Object.keys(images).length}</b> catégorie(s) avec un visuel définitif — les autres
          affichent la maquette de test.
        </p>
      </div>

      {CATEGORY_IMAGES_ARE_MOCK && (
        <p className="text-[11px] text-amber-700 bg-amber-50 px-3 py-2">
          Maquette de test en cours : les images affichées ne sont pas encore celles de la
          plateforme. Enregistrez une adresse pour passer au visuel définitif.
        </p>
      )}

      {list.map((category) => {
        const url = valueOf(category.slug);
        const changed = draft[category.slug] !== undefined;

        return (
          <div key={category.slug} className="flex flex-wrap items-center gap-3 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview(category.slug)}
              alt=""
              className="w-12 h-12 rounded-full object-cover bg-gray-100 shrink-0 ring-1 ring-gray-200"
            />

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-gray-800">
                {category.label}
                <span className="ml-2 font-normal text-gray-400">/category/{category.slug}</span>
              </p>
              <input
                className={`${inputClass} mt-1`}
                value={url}
                placeholder="Adresse de l'image définitive (https://…)"
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, [category.slug]: event.target.value }))
                }
              />
              {images[category.slug] ? (
                <p className="text-[10px] text-green-600 mt-1">Visuel définitif enregistré.</p>
              ) : (
                <p className="text-[10px] text-gray-400 mt-1">
                  Aucun visuel définitif : la maquette de test est affichée.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => save(category)}
              disabled={saving === category.slug || !changed}
              className="px-3 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-40"
            >
              {saving === category.slug ? "…" : "Enregistrer"}
            </button>
          </div>
        );
      })}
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
  const [products, setProducts] = useState([]);
  const [categoryImages, setCategoryImages] = useState({});
  /** Emplacements de la RÉGIE : sert à montrer où chacun atterrit sur la page. */
  const [regiePlacements, setRegiePlacements] = useState([]);
  const [state, setState] = useState({ loading: true, available: true, notice: null });
  const [notice, setNotice] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [adding, setAdding] = useState(false);
  /** Onglet affiché : Organisation (défaut), Visuels de catégories, Guide. */
  const [view, setView] = useState("layout");
  const banners = useBannerPreview();

  /**
   * Jeton d'administration. Sans cet en-tête, TOUTES les routes
   * `/api/admin/...` répondent 401 « Authentification requise » et l'écran
   * affichait un message trompeur sur la migration. On s'aligne donc sur le
   * même mécanisme que les autres panneaux d'administration.
   */
  const authHeaders = useCallback(async () => {
    const token = await getAccessToken();
    return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  }, []);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const headers = await authHeaders();
      const query = `?page=${encodeURIComponent(page)}&ref=${encodeURIComponent(ref)}&withProducts=1`;
      const response = await fetch(`/api/admin/pages${query}`, { headers, cache: "no-store" });
      const payload = await response.json().catch(() => null);

      // Emplacements de la régie : chargés en parallèle, sans bloquer l'écran
      // (ils ne servent qu'à MONTRER où chaque emplacement atterrit).
      void fetch("/api/admin/banners/placements", { headers, cache: "no-store" })
        .then((res) => res.json())
        .then((data) => setRegiePlacements(data?.data?.placements ?? []))
        .catch(() => setRegiePlacements([]));

      if (!response.ok) {
        // Message HONNÊTE : on distingue un problème de session d'un problème de
        // base de données, et on affiche le diagnostic réel de la base.
        const diagnostic = payload?.details ?? payload?.data?.diagnostic ?? null;
        setNotice({
          type: "error",
          text:
            response.status === 401 || response.status === 403
              ? "Session d'administration expirée : rechargez la page et reconnectez-vous."
              : `${payload?.error ?? "Lecture impossible."}${
                  diagnostic ? ` (${diagnostic})` : ""
                }`,
        });
        setSections([]);
        setProducts([]);
        setState({ loading: false, available: response.status === 404, notice: null });
        return;
      }

      setSections(payload?.data?.sections ?? []);
      setProducts(payload?.data?.products ?? []);
      setCategoryImages(payload?.data?.categoryImages ?? {});
      setState({
        loading: false,
        available: payload?.data?.available !== false,
        notice: payload?.data?.notice ?? null,
      });
    } catch {
      setNotice({ type: "error", text: "Réseau indisponible : la page est conservée telle quelle." });
      setState({ loading: false, available: false, notice: null });
    }
  }, [page, ref, authHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  /** Enregistre une section (nom, type, activation, configuration). */
  const saveSection = async (draft) => {
    setSavingId(draft.id);
    setNotice(null);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/admin/pages", {
        method: "PATCH",
        headers,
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
      /*
       * On GARDE le formulaire ouvert après l'enregistrement : l'administrateur
       * voit immédiatement le résultat (type, configuration, aperçu). Le fermer
       * donnait l'impression que rien n'avait été pris en compte.
       */
      setEditingId(draft.id);
      setNotice({
        type: "success",
        text: `${payload?.data?.message ?? "Section enregistrée."} Type : ${
          SECTION_KIND_LABELS[draft.kind] ?? draft.kind
        }.`,
      });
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
      const headers = await authHeaders();
      const response = await fetch("/api/admin/pages", {
        method: "POST",
        headers,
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
      const headers = await authHeaders();
      const response = await fetch(`/api/admin/pages?id=${encodeURIComponent(section.id)}`, {
        method: "DELETE",
        headers,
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
      const headers = await authHeaders();
      const response = await fetch("/api/admin/pages", {
        method: "POST",
        headers,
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
        <div className="flex items-center gap-2">
          {/* La base contient encore peu de produits : ce raccourci remplit la
              page avec la vitrine de démonstration (photos réelles), pour juger
              la mise en page. Rien n'y est commandable. */}
          <Link
            href="/dashboard?demo=1"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl border border-dashed border-orange-300 text-xs font-bold text-orange-700 hover:bg-orange-50"
          >
            Vitrine de démonstration
          </Link>
          <Link
            href="/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:border-orange-300 hover:text-orange-600"
          >
            Voir la page
          </Link>
        </div>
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

      {/* ── ONGLETS ── */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-100 pb-3 mb-4">
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setView(entry.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
              view === entry.id
                ? "bg-orange-500 text-white shadow-sm"
                : "bg-gray-50 text-gray-600 hover:bg-orange-50 hover:text-orange-600"
            }`}
          >
            <span className="material-icons text-base" aria-hidden="true">
              {entry.icon}
            </span>
            {entry.label}
          </button>
        ))}
      </div>

      {/* ── GUIDE & EMPLACEMENTS ── */}
      {view === "help" && (
        <>
      {/* ── GUIDE D'USAGE : à quoi sert cet écran et dans quel ordre faire les choses ── */}
      <details open className="bg-blue-50 border border-blue-100 rounded-2xl px-4 py-3 mb-4 text-xs text-blue-900">
        <summary className="cursor-pointer font-bold">
          Comment ça marche ? — guide en 5 étapes
        </summary>
        <ol className="list-decimal list-inside space-y-1 mt-2 leading-relaxed">
          <li>
            <b>Créez un emplacement</b> dans « Bannières &amp; pub » → onglet{" "}
            <b>Emplacements</b> : choisissez un <b>format proposé</b> (Bannière principale,
            Bandeau compact, Bannière de catégorie…) — inutile de connaître un nombre de
            pixels —, la <b>page</b> (Accueil, Catégories, Fiche produit, Boutique),{" "}
            <b>où la bannière s&apos;affiche</b> sur cette page, la <b>taille d&apos;affichage</b>{" "}
            (XS → XL), le prix par 24 h et la capacité. Un <b>aperçu WEB et MOBILE</b> montre
            le résultat pendant que vous réglez.
          </li>
          <li>
            <b>Placez-le sur une page</b> ici : ajoutez une section « Bannière », choisissez{" "}
            <b>la page</b> (Accueil, Catégories, Fiche produit, Boutique), l&apos;emplacement,
            l&apos;ordre, l&apos;animation, le délai entre deux bannières et le nombre de
            produits qui précèdent. Vous pouvez mettre <b>plusieurs bannières</b> sur une même
            page : chacune a sa position.
          </li>
          <li>
            <b>Ajoutez une bannière</b> : « Bannières &amp; pub » → onglet{" "}
            <b>Nouvelle bannière</b>. Le Studio importe votre photo, la recadre au format exact
            de l&apos;emplacement et l&apos;envoie.
          </li>
          <li>
            <b>Les vendeurs achètent</b> un emplacement depuis « Promouvoir » : après paiement, la
            campagne est programmée puis diffusée toute seule (rotation, file d&apos;attente,
            expiration).
          </li>
          <li>
            <b>Suivez les résultats</b> : impressions, clics et CTR réels dans « Bannières &amp;
            pub » → onglet Campagnes.
          </li>
        </ol>
        <p className="mt-2 leading-relaxed">
          <b>Où apparaissent les bannières ?</b> Sur l&apos;accueil, les sections
          s&apos;enchaînent dans l&apos;ordre affiché ci-dessous. Sur une catégorie ou une
          boutique, vous choisissez <b>avant / entre / après</b> la grille de produits, et{" "}
          <b>combien de produits</b> la précèdent. Vous pouvez mettre <b>plusieurs
          emplacements</b> sur une même page : il suffit d&apos;ajouter une section « Bannière »
          à l&apos;endroit voulu. Un emplacement <b>désactivé</b> n&apos;est plus proposé aux
          vendeurs, mais les campagnes <b>déjà payées</b> continuent jusqu&apos;à leur terme.
        </p>
      </details>

      {/* ── EMPLACEMENTS DE LA RÉGIE : le LIEN entre « Bannières & pub » (sponsoring 42 + régie 82) et cet écran ── */}
      {regiePlacements.length > 0 && (
        <details className="bg-white border border-gray-100 rounded-2xl px-4 py-3 mb-4 text-xs text-gray-700">
          <summary className="cursor-pointer font-bold">
            Emplacements de la régie et où ils s&apos;affichent ({regiePlacements.length})
          </summary>
          <table className="w-full mt-2 text-left">
            <thead className="text-[10px] uppercase text-gray-400">
              <tr>
                <th className="py-1">Emplacement (régie)</th>
                <th className="py-1">Format</th>
                <th className="py-1">Page prévue</th>
                <th className="py-1">Où il s&apos;affiche sur la page</th>
                <th className="py-1">État</th>
              </tr>
            </thead>
            <tbody>
              {regiePlacements.map((placement) => (
                <tr key={placement.code} className="border-t border-gray-50">
                  <td className="py-1 font-semibold">
                    {placement.label}
                    <span className="block text-[10px] font-normal text-gray-400">
                      {placement.code}
                    </span>
                  </td>
                  <td className="py-1 text-gray-500">
                    {placement.width} × {placement.height}
                  </td>
                  <td className="py-1 text-gray-500">{placement.page ?? "—"}</td>
                  <td className="py-1 text-gray-500">
                    {BANNER_PLACEMENT_LABELS[sectionForPlacementCode(placement.code)] ?? "—"}
                  </td>
                  <td className="py-1">
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        placement.isActive === false
                          ? "bg-gray-100 text-gray-500"
                          : "bg-green-100 text-green-700"
                      }`}
                    >
                      {placement.isActive === false ? "désactivé" : "actif"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[10px] text-gray-400 mt-2">
            Créez ou modifiez ces emplacements dans « Bannières &amp; pub » → onglet
            Emplacements (format, prix par 24 h, capacité, rotation).
          </p>
        </details>
      )}
        </>
      )}

      {/* ── ORGANISATION DE LA PAGE ── */}
      {view === "layout" && (
        <>
      {state.loading && <p className="text-sm text-gray-500">Chargement de la composition…</p>}

      {!state.loading && sections.length === 0 && (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-xl px-4 py-3">
          Cette page n&apos;a aucune section : ajoutez-en une ci-dessous, ou rétablissez la
          composition en réexécutant la migration 84.
        </p>
      )}

      {/* ── PLAN DE LA PAGE : où tombe chaque section, dans l'ordre réel ── */}
      {!state.loading && sections.length > 0 && (
        <div className="border border-gray-100 rounded-2xl p-3 mb-3">
          <p className="text-xs font-semibold text-gray-600 mb-2">
            Plan de la page — {SECTION_PAGE_LABELS[page] ?? page}
            {ref ? ` · ${ref}` : ""}
          </p>
          <ol className="space-y-1">
            {sections.map((section, index) => (
              <li key={`plan-${section.id}`} className="text-[11px] text-gray-600 flex flex-wrap items-center gap-2">
                <span className="w-5 h-5 rounded bg-gray-100 text-gray-600 text-[10px] font-bold flex items-center justify-center">
                  {index + 1}
                </span>
                <span
                  className={`font-semibold ${
                    section.isEnabled ? "text-gray-800" : "text-gray-400 line-through"
                  }`}
                >
                  {section.label}
                </span>
                <span className="flex items-center gap-1.5 flex-wrap">
                  <Chip>{SECTION_KIND_LABELS[section.kind] ?? section.kind}</Chip>
                  {/* Le réglage d'insertion vaut sur TOUTES les pages : on le
                      montre donc aussi sur l'accueil, pour l'espacement des
                      bannières entre les rangées de produits. */}
                  {section.settings?.slot && (
                    <Chip>
                      {SECTION_SLOT_LABELS[section.settings.slot] ?? section.settings.slot}
                    </Chip>
                  )}
                  {section.settings?.placement && (
                    <Chip tone="orange">
                      {BANNER_PLACEMENT_LABELS[section.settings.placement] ??
                        section.settings.placement}
                    </Chip>
                  )}
                  {section.settings?.animation && (
                    <Chip>
                      {BANNER_ANIMATION_LABELS[section.settings.animation]?.split(" ")[0] ??
                        section.settings.animation}
                    </Chip>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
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
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-bold text-gray-900 truncate">{section.label}</p>
                  {!section.isEnabled && <Chip tone="muted">désactivée</Chip>}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                  <Chip>{SECTION_KIND_LABELS[section.kind] ?? section.kind}</Chip>
                  {placement && (
                    <Chip tone="orange">
                      {BANNER_PLACEMENT_LABELS[placement] ?? placement} ·{" "}
                      {countFor(placement)} bannière(s)
                    </Chip>
                  )}
                  {placement && section.settings?.animation && (
                    <Chip>
                      {BANNER_ANIMATION_LABELS[section.settings.animation]?.split(" ")[0] ??
                        section.settings.animation}
                    </Chip>
                  )}
                  {section.settings?.productSource && (
                    <Chip>
                      {PRODUCT_SOURCE_LABELS[section.settings.productSource] ??
                        section.settings.productSource}
                    </Chip>
                  )}
                  {section.settings?.slot && (
                    <Chip>{SECTION_SLOT_LABELS[section.settings.slot] ?? section.settings.slot}</Chip>
                  )}
                  {section.settings?.productsBefore ? (
                    <Chip>{section.settings.productsBefore} produits avant</Chip>
                  ) : null}
                </div>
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
                  products={products}
                  page={page}
                  onSave={saveSection}
                  saving={savingId === section.id}
                />
              </div>
            )}
          </div>
        );
      })}

      <div className="mt-5 pt-4 border-t border-gray-100">
        <div className="flex items-center gap-2 mb-2">
          <span className="material-icons text-orange-500 text-base" aria-hidden="true">
            add_circle
          </span>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
            Ajouter une section {adding && "…"}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {SECTION_TEMPLATES.map((template) => (
            <button
              key={`${template.kind}-${template.label}`}
              type="button"
              disabled={adding}
              onClick={() => add(template)}
              title={SECTION_KIND_HINTS[template.kind] ?? template.label}
              className="text-left rounded-xl bg-white border border-gray-200 p-2 hover:border-orange-300 hover:bg-orange-50 disabled:opacity-50 transition-colors"
            >
              {/* Le VISUEL d'abord : on reconnaît la section d'un coup d'œil. */}
              <div className="rounded-lg bg-gray-50 p-1.5 mb-1.5">
                <SectionSketch kind={template.kind} />
              </div>
              <span className="block text-[11px] font-semibold text-gray-700 leading-tight">
                + {template.label}
              </span>
            </button>
          ))}
        </div>
      </div>
        </>
      )}

      {/* ── VISUELS DES CATÉGORIES ── */}
      {view === "images" && (
      <div className="pt-1">
        <p className="text-xs font-semibold text-gray-600 mb-1">Visuels des catégories</p>
        <p className="text-[11px] text-gray-500 mb-3">
          Une image enregistrée ici remplace la maquette partout : barre des catégories et
          page d&apos;accueil. Videz le champ pour revenir à la maquette.
        </p>
        <CategoryImagesEditor
          images={categoryImages}
          authHeaders={authHeaders}
          onSaved={(slug, imageUrl) => {
            setCategoryImages((prev) => ({ ...prev, [slug]: imageUrl }));
            setNotice({
              type: "success",
              text: imageUrl
                ? "Visuel de catégorie enregistré."
                : "Visuel retiré : la maquette de test reprend.",
            });
          }}
          onError={(message) => setNotice({ type: "error", text: message })}
        />
      </div>
      )}
    </div>
  );
}


