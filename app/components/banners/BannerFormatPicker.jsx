"use client";

/**
 * IBXpress – Choisir un format et une taille de bannière, EN VISUEL.
 *
 * Trois pièces, utilisées par l'administration :
 *   * `FormatPresets`  : choisir un format NOMMÉ (jamais des pixels à deviner) ;
 *   * `DisplayScale`   : régler la taille d'affichage avec des BOUTONS XS → XL ;
 *   * `BannerPreview`  : voir le résultat tel qu'il apparaîtra SUR LE WEB et SUR
 *                        MOBILE, avec les dimensions réelles annoncées.
 */

import {
  BANNER_FORMATS,
  DISPLAY_SCALES,
  FORMAT_LIMITS,
  heightForScale,
  ratioLabel,
  scaleForHeight,
} from "../../lib/banners/formats";

const inputClass =
  "w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-200";

/** Choix du format : cartes lisibles + possibilité de dimensions personnalisées. */
export function FormatPresets({ width, height, onChange }) {
  const current = BANNER_FORMATS.find(
    (format) => format.width === Number(width) && format.height === Number(height),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {BANNER_FORMATS.map((format) => {
          const active = current?.id === format.id;
          return (
            <button
              key={format.id}
              type="button"
              onClick={() => onChange({ width: format.width, height: format.height })}
              className={`text-left rounded-xl border p-3 transition-colors ${
                active
                  ? "border-orange-400 bg-orange-50"
                  : "border-gray-200 bg-white hover:border-orange-300"
              }`}
            >
              <p className="text-xs font-bold text-gray-900">{format.label}</p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {format.width} × {format.height} px · rapport {ratioLabel(format.width, format.height)}
              </p>
              <p className="text-[10px] text-gray-400 mt-1">{format.usage}</p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-gray-100 pt-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-gray-600">Largeur (px)</span>
          <input
            type="number"
            className={inputClass}
            value={width}
            min={FORMAT_LIMITS.width.min}
            max={FORMAT_LIMITS.width.max}
            onChange={(event) => onChange({ width: Number(event.target.value), height })}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-gray-600">Hauteur (px)</span>
          <input
            type="number"
            className={inputClass}
            value={height}
            min={FORMAT_LIMITS.height.min}
            max={FORMAT_LIMITS.height.max}
            onChange={(event) => onChange({ width, height: Number(event.target.value) })}
          />
        </label>
        <p className="text-[11px] text-gray-500 self-end">
          {current
            ? `Format reconnu : ${current.label}`
            : "Format personnalisé : vérifiez l'aperçu ci-dessous."}
        </p>
      </div>
    </div>
  );
}

/** Taille d'affichage par boutons (XS → XL), avec un pas fin. */
export function DisplayScale({ maxHeight, onChange, hint }) {
  const currentId = scaleForHeight(maxHeight);
  const index = DISPLAY_SCALES.findIndex((scale) => scale.id === currentId);
  const step = (delta) => {
    const next = DISPLAY_SCALES[Math.min(DISPLAY_SCALES.length - 1, Math.max(0, index + delta))];
    if (next) onChange(next.height);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {DISPLAY_SCALES.map((scale) => (
          <button
            key={scale.id}
            type="button"
            onClick={() => onChange(scale.height)}
            title={`${scale.height} px de haut`}
            className={`w-11 h-9 rounded-xl text-xs font-bold border transition-colors ${
              scale.id === currentId
                ? "bg-orange-500 text-white border-orange-500"
                : "bg-white text-gray-600 border-gray-200 hover:border-orange-300"
            }`}
          >
            {scale.label}
          </button>
        ))}

        <span className="w-px h-6 bg-gray-200 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => step(-1)}
          disabled={index <= 0}
          title="Plus petite"
          className="w-9 h-9 rounded-xl border border-gray-200 text-gray-600 hover:border-orange-300 disabled:opacity-30"
        >
          <span className="material-icons text-base">remove</span>
        </button>
        <button
          type="button"
          onClick={() => step(1)}
          disabled={index >= DISPLAY_SCALES.length - 1}
          title="Plus grande"
          className="w-9 h-9 rounded-xl border border-gray-200 text-gray-600 hover:border-orange-300 disabled:opacity-30"
        >
          <span className="material-icons text-base">add</span>
        </button>

        <span className="text-[11px] text-gray-500 ml-1">
          affiché sur <b>{heightForScale(currentId)} px</b> de haut
        </span>
      </div>
      {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
    </div>
  );
}

/**
 * APERÇU VISUEL : la même bannière, telle qu'elle apparaîtra SUR LE WEB et SUR
 * MOBILE. Les deux cadres utilisent le rapport réel du format et la hauteur
 * d'affichage choisie : l'administration voit donc immédiatement l'effet d'un
 * changement de format ou de taille, sans publier quoi que ce soit.
 */
export function BannerPreview({ width, height, maxHeight, animation }) {
  const w = Number(width) || 1200;
  const h = Number(height) || 400;
  const ratio = `${w} / ${h}`;
  const bound = Number(maxHeight) || 200;

  /**
   * Hauteur réellement obtenue pour une largeur donnée : c'est la règle de la
   * vitrine (la hauteur suit le rapport, sans jamais dépasser la taille choisie).
   */
  const heightFor = (containerWidth) => Math.round(Math.min((containerWidth * h) / w, bound));

  const frame = {
    aspectRatio: ratio,
    maxHeight: `${bound}px`,
    width: "100%",
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {/* ── WEB ── */}
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-2 flex items-center gap-1">
          <span className="material-icons text-sm">desktop_windows</span>
          Sur le WEB
        </p>
        <div className="flex gap-2">
          {/* Menu latéral du site (comme dans la vraie page) */}
          <div className="w-8 rounded-lg bg-gray-200/70 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <div className="h-3 rounded bg-gray-200/70 mb-2" aria-hidden="true" />
            <div
              className="rounded-lg bg-gradient-to-r from-orange-100 to-orange-50 border border-orange-200 flex flex-col items-center justify-center text-center px-2"
              style={frame}
            >
              <span className="text-[10px] font-bold text-orange-700">
                {w} × {h} px
              </span>
              <span className="text-[10px] text-orange-600">
                affiché sur {heightFor(1150)} px de haut · rapport {ratioLabel(w, h)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── MOBILE ── */}
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-2 flex items-center gap-1">
          <span className="material-icons text-sm">smartphone</span>
          Sur MOBILE
        </p>
        <div className="mx-auto w-[190px] rounded-[20px] border-4 border-gray-300 bg-white p-2">
          <div className="h-2 w-10 mx-auto rounded bg-gray-200 mb-2" aria-hidden="true" />
          <div
            className="rounded-lg bg-gradient-to-br from-orange-100 to-orange-50 border border-orange-200 flex flex-col items-center justify-center text-center px-1"
            style={frame}
          >
            <span className="text-[9px] font-bold text-orange-700">
              {w} × {h}
            </span>
            <span className="text-[9px] text-orange-600">{heightFor(375)} px de haut</span>
          </div>
          <div className="grid grid-cols-2 gap-1 mt-2" aria-hidden="true">
            <div className="h-8 rounded bg-gray-100" />
            <div className="h-8 rounded bg-gray-100" />
          </div>
        </div>
      </div>

      <p className="lg:col-span-2 text-[11px] text-gray-500">
        La hauteur suit TOUJOURS le rapport du format, sans jamais dépasser la taille
        d&apos;affichage choisie : la photo n&apos;est donc ni déformée, ni rognée.
        {animation ? ` Animation prévue : ${animation}.` : ""}
      </p>
    </div>
  );
}

export default BannerPreview;

