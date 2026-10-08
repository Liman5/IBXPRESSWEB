"use client";

/**
 * IBXpress – Banner Studio.
 *
 * Le vendeur importe SA photo ; IBXpress s'occupe du reste :
 *   * le FORMAT est imposé par l'emplacement (« Votre image doit être au format
 *     1200 × 400 ») et rappelé à l'écran ;
 *   * un éditeur permet de recadrer, zoomer et déplacer ;
 *   * l'aperçu bureau ET mobile est affiché en direct ;
 *   * « Recadrer et envoyer » produit la version FINALE au format exact (canvas)
 *     puis la téléverse.
 *
 * Le texte (titre, sous-titre, pastille, bouton) reste du TEXTE : le site le
 * rend par-dessus l'image. Une promotion reste donc modifiable sans réimporter
 * un visuel, et la bannière peut suivre le produit si son prix change.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { uploadToStorage } from "../../lib/storage/clientUpload";
import { cropBannerToBlob } from "../../lib/banners/clientImage";
import { BANNER_CTA_LABELS, BANNER_CTAS } from "../../lib/banners/constants";

export default function BannerStudio({ placement, value, onChange, showToast }) {
  const inputRef = useRef(null);
  const previewRef = useRef(null);

  const [file, setFile] = useState(null);
  const [previewSource, setPreviewSource] = useState(value?.imageUrl || "");
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null);

  // Changer d'emplacement change le format : on remet le cadrage à zéro, sinon
  // l'export serait calculé avec les réglages d'un autre format.
  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [placement?.code]);

  const notify = useCallback(
    (type, text) => {
      setState({ type, text });
      if (showToast) showToast(type === "error" ? "error" : "success", text);
    },
    [showToast],
  );

  function pickFile(nextFile) {
    setState(null);
    setFile(nextFile);
    setPreviewSource(URL.createObjectURL(nextFile));
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }

  /** Produit la version finale au format de l'emplacement, puis la téléverse. */
  async function prepareAndUpload() {
    if (!file) {
      notify("error", "Importez d'abord une image.");
      return;
    }
    if (!placement) {
      notify("error", "Choisissez un emplacement.");
      return;
    }

    setBusy(true);
    try {
      const box = previewRef.current?.getBoundingClientRect();
      const previewWidth = box?.width || placement.width;

      const blob = await cropBannerToBlob(file, {
        width: placement.width,
        height: placement.height,
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
        previewWidth,
      });

      const extension = blob.type === "image/webp" ? "webp" : "jpg";
      const finalFile = new File([blob], `banniere-${placement.code.toLowerCase()}.${extension}`, {
        type: blob.type,
      });

      const result = await uploadToStorage({
        file: finalFile,
        scope: "banner_image",
        skipRegister: true,
      });

      if (!result.ok) {
        notify("error", result.reason || "Téléversement impossible.");
        return;
      }

      onChange({
        imageUrl: result.publicUrl || "",
        imageKey: result.objectKey || "",
      });

      setPreviewSource(result.publicUrl || previewSource);
      setFile(null);
      notify("info", `Image prête au format ${placement.width} × ${placement.height}.`);
    } catch (error) {
      notify("error", error?.message || "Préparation de l'image impossible.");
    } finally {
      setBusy(false);
    }
  }

  const ratio = placement ? `${placement.width} / ${placement.height}` : "3 / 1";
  const ctaLabel = BANNER_CTA_LABELS[value?.ctaType] || BANNER_CTA_LABELS.discover;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* ── Éditeur ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-dashed border-gray-300 p-4 bg-gray-50">
          <p className="text-sm font-semibold text-gray-800 mb-1">
            {placement
              ? `Votre image doit être au format ${placement.width} × ${placement.height}`
              : "Choisissez d'abord un emplacement"}
          </p>
          <p className="text-xs text-gray-500 mb-3">
            Importez votre photo : recadrez-la juste après, IBXpress produit la version finale.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = "";
              if (picked) pickFile(picked);
            }}
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-gray-200 text-sm font-semibold text-gray-700 hover:border-orange-300 hover:text-orange-600 transition-colors"
            >
              <span className="material-icons text-base" aria-hidden="true">add_photo_alternate</span>
              Importer une image
            </button>

            <button
              type="button"
              disabled={!file || busy}
              onClick={() => void prepareAndUpload()}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white transition-colors ${
                !file || busy ? "bg-gray-300 cursor-not-allowed" : "bg-orange-500 hover:bg-orange-600"
              }`}
            >
              <span className="material-icons text-base" aria-hidden="true">
                {busy ? "hourglass_top" : "crop"}
              </span>
              {busy ? "Préparation…" : "Recadrer et envoyer"}
            </button>
          </div>

          {state && (
            <p className={`mt-2 text-xs ${state.type === "error" ? "text-red-600" : "text-green-600"}`}>
              {state.text}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-gray-100 p-4">
          <h4 className="text-sm font-bold text-gray-800 mb-3">Cadrage</h4>

          <label className="block text-xs font-semibold text-gray-500 mb-1">
            Zoom ({Math.round(zoom * 100)} %)
          </label>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            className="w-full accent-orange-500"
          />

          <label className="block text-xs font-semibold text-gray-500 mt-3 mb-1">Déplacer</label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="range"
              min="-200"
              max="200"
              value={offset.x}
              onChange={(event) => setOffset((prev) => ({ ...prev, x: Number(event.target.value) }))}
              className="w-full accent-orange-500"
              aria-label="Déplacement horizontal"
            />
            <input
              type="range"
              min="-200"
              max="200"
              value={offset.y}
              onChange={(event) => setOffset((prev) => ({ ...prev, y: Number(event.target.value) }))}
              className="w-full accent-orange-500"
              aria-label="Déplacement vertical"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="mt-3 text-xs font-semibold text-gray-500 hover:text-orange-600"
          >
            Réinitialiser le cadrage
          </button>
        </div>

        <div className="rounded-2xl border border-gray-100 p-4 grid grid-cols-1 gap-3">
          <h4 className="text-sm font-bold text-gray-800">Texte de la publicité</h4>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Titre *</label>
            <input
              type="text"
              value={value?.title || ""}
              maxLength={120}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder="iPhone 15 Pro"
              className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Sous-titre</label>
            <input
              type="text"
              value={value?.subtitle || ""}
              maxLength={200}
              onChange={(event) => onChange({ subtitle: event.target.value })}
              placeholder="Livraison offerte cette semaine"
              className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Pastille</label>
              <input
                type="text"
                value={value?.badge || ""}
                maxLength={20}
                onChange={(event) => onChange({ badge: event.target.value })}
                placeholder="-20 %"
                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Bouton</label>
              <select
                value={value?.ctaType || "discover"}
                onChange={(event) => onChange({ ctaType: event.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {BANNER_CTAS.map((cta) => (
                  <option key={cta} value={cta}>{BANNER_CTA_LABELS[cta]}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* ── Aperçu ──────────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Aperçu bureau</p>
          <div
            ref={previewRef}
            className="relative w-full overflow-hidden rounded-2xl bg-gray-100 border border-gray-100"
            style={{ aspectRatio: ratio }}
          >
            {previewSource ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewSource}
                  alt="Aperçu de la bannière"
                  className="absolute inset-0 w-full h-full object-cover"
                  style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-gray-900/75 via-gray-900/10 to-transparent" />

                {value?.badge && (
                  <span className="absolute top-3 left-3 bg-red-500 text-white text-xs font-bold px-2.5 py-1 rounded-full">
                    {value.badge}
                  </span>
                )}

                <div className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    {value?.title && (
                      <p className="text-white font-extrabold text-lg leading-tight truncate">{value.title}</p>
                    )}
                    {value?.subtitle && (
                      <p className="text-white/85 text-xs truncate">{value.subtitle}</p>
                    )}
                  </div>
                  <span className="shrink-0 bg-orange-500 text-white text-xs font-bold px-3 py-1.5 rounded-full">
                    {ctaLabel}
                  </span>
                </div>
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400">
                <span className="material-icons text-3xl" aria-hidden="true">image</span>
                <p className="text-xs mt-1">Aucune image pour l&apos;instant</p>
              </div>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Aperçu mobile</p>
          <div className="rounded-2xl border border-gray-100 bg-white p-3">
            <div
              className="relative w-full max-w-[240px] mx-auto overflow-hidden rounded-xl bg-gray-100"
              style={{ aspectRatio: `${placement?.width || 750} / ${placement?.height || 400}` }}
            >
              {previewSource ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewSource}
                    alt="Aperçu mobile"
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ transform: `translate(${offset.x / 2}px, ${offset.y / 2}px) scale(${zoom})` }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-gray-900/75 to-transparent" />
                  {value?.title && (
                    <p className="absolute bottom-2 left-2 right-2 text-white font-bold text-xs truncate">
                      {value.title}
                    </p>
                  )}
                </>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-gray-300">
                  <span className="material-icons text-2xl" aria-hidden="true">smartphone</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
