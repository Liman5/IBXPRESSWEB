"use client";
import { useState } from "react";
import { uploadToStorage } from "../../lib/storage/clientUpload";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { BANNER_CTAS, BANNER_CTA_LABELS } from "../../lib/banners/constants";
import { FAMILIES, studioSvg, templates } from "../../lib/banners/studio";

const input =
  "w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm";
export function AdsStudio({
  placement,
  value,
  patch,
  photos,
  price,
  target,
  availableTemplates = templates,
}) {
  const [family, setFamily] = useState(FAMILIES[0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [guide, setGuide] = useState(false);
  const selected =
    availableTemplates.find((t) => t.id === value.templateId) ??
    availableTemplates[0] ??
    templates[0];
  const design = {
    ...value,
    showPrice: value.showPrice === true,
    templateId: selected.id,
    background: value.background || selected.background,
    accent: value.accent || selected.accent,
    ink: value.ink || selected.ink,
    offer: price,
    cta: BANNER_CTA_LABELS[value.ctaType] || "Découvrir",
    transparent: value.mode === "transparent",
  };
  const images = (
    value.mode === "transparent"
      ? [value.uploadUrl, ...photos.slice(1)]
      : photos
  ).filter(
    (src) =>
      typeof src === "string" &&
      (src.startsWith("https://") || src.startsWith("http://")),
  );
  const change = (next) => {
    setMessage("");
    patch({ ...next, imageUrl: "", imageKey: "", receipt: "" });
  };
  async function upload(file) {
    if (!file) return;
    if (
      file.size > 8 * 1024 * 1024 ||
      !(
        value.mode === "transparent"
          ? ["image/png", "image/webp"]
          : ["image/jpeg", "image/png", "image/webp"]
      ).includes(file.type)
    ) {
      setMessage("Choisissez un fichier compatible de 8 Mo maximum.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await uploadToStorage({
        file,
        scope: "banner_image",
        skipRegister: true,
      });
      if (!result.ok || !result.publicUrl)
        throw new Error(result.reason || "Import impossible.");
      change({ uploadUrl: result.publicUrl });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function prepare() {
    setBusy(true);
    setMessage("");
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Reconnectez-vous pour préparer le visuel.");
      const result = await fetch("/api/banners/studio", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({
          ...value,
          ...target,
          templateId: design.templateId,
        }),
      });
      const payload = await result.json();
      if (!result.ok || !payload.ok)
        throw new Error(payload.error || "Préparation impossible.");
      patch(payload.data);
      setMessage("Visuel final prêt pour la vérification.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  if (!placement) return null;
  const preview = (templateId, width, height) =>
    studioSvg(
      {
        ...design,
        templateId,
        ...(templateId !== design.templateId
          ? availableTemplates.find((t) => t.id === templateId)
          : {}),
      },
      images,
      width,
      height,
    );
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(210px,1fr)_minmax(320px,2fr)_minmax(205px,1fr)]">
      <div className="rounded-2xl border border-slate-200 p-3">
        <label className="text-sm font-bold">
          Famille de modèles
          <select
            className={input}
            value={family}
            onChange={(e) => setFamily(e.target.value)}
          >
            {FAMILIES.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-1">
          {availableTemplates
            .filter((t) => t.family === family)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={busy}
                aria-pressed={design.templateId === t.id}
                className={
                  "overflow-hidden rounded-xl border p-1 text-left " +
                  (design.templateId === t.id
                    ? "border-orange-500 bg-orange-50"
                    : "border-slate-200")
                }
                onClick={() =>
                  change({
                    templateId: t.id,
                    mode: "original",
                    background: "",
                    accent: "",
                    ink: "",
                    position: 1,
                  })
                }
              >
                <div
                  className="[&>svg]:h-auto [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: preview(t.id, 320, 158) }}
                />
                <span className="px-1 text-xs font-semibold">{t.name}</span>
              </button>
            ))}
        </div>
      </div>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-3">
        <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs font-bold text-slate-600">
          <span>Aperçu publicitaire</span>
          <span>
            {placement.width} × {placement.height}
          </span>
        </div>
        {value.imageUrl || (value.mode === "full" && value.uploadUrl) ? (
          <img
            src={value.imageUrl || value.uploadUrl}
            alt="Visuel publicitaire"
            className="w-full rounded-xl object-cover"
            style={{ aspectRatio: placement.width / placement.height }}
          />
        ) : (
          <div
            className="overflow-hidden rounded-xl [&>svg]:h-auto [&>svg]:w-full"
            dangerouslySetInnerHTML={{
              __html: preview(
                design.templateId,
                placement.width,
                placement.height,
              ),
            }}
          />
        )}
        <button
          type="button"
          onClick={() => setGuide(!guide)}
          className="mt-3 text-sm font-bold text-orange-800"
        >
          Conseils pour réussir votre publicité
        </button>
        {guide && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="rounded-lg border bg-white p-4 text-base font-bold text-slate-900">
                Découvrez la collection
              </div>
              <p className="mt-2">Image nette, texte court et prix exact.</p>
            </div>
            <div>
              <div
                aria-hidden="true"
                className="rounded-lg bg-fuchsia-300 p-4 text-base italic text-lime-500 blur-[0.4px]"
              >
                OFFRE ! VITE ! NOUVEAU !
              </div>
              <p className="mt-2">
                Évitez le flou, les promesses et la surcharge.
              </p>
            </div>
          </div>
        )}
        {message && (
          <p role="status" className="mt-3 text-sm text-slate-800">
            {message}
          </p>
        )}
      </div>
      <fieldset
        disabled={busy}
        className="grid content-start gap-2 rounded-2xl border border-slate-200 p-3"
      >
        <label className="text-sm">
          Titre
          <input
            className={input}
            maxLength={85}
            value={value.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <label className="text-sm">
          Sous-titre et texte commercial
          <input
            className={input}
            maxLength={130}
            value={value.subtitle}
            onChange={(e) => change({ subtitle: e.target.value })}
          />
        </label>
        <label className="text-sm">
          Bouton
          <select
            className={input}
            value={value.ctaType}
            onChange={(e) => change({ ctaType: e.target.value })}
          >
            {BANNER_CTAS.map((key) => (
              <option key={key} value={key}>
                {BANNER_CTA_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <input
            type="checkbox"
            checked={value.showPrice === true}
            onChange={(e) => change({ showPrice: e.target.checked })}
          />{" "}
          Afficher le prix catalogue
        </label>
        <div className="grid grid-cols-3 gap-1">
          {["background", "accent", "ink"].map((key, i) => (
            <label key={key} className="text-xs">
              {["Fond", "Accent", "Texte"][i]}
              <input
                type="color"
                className="block w-full"
                value={value[key] || selected[key]}
                onChange={(e) => change({ [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            change({ background: "", accent: "", ink: "", position: 1 })
          }
          className="text-left text-xs font-bold text-orange-800"
        >
          Réinitialiser les couleurs et le cadrage
        </button>
        <label className="text-sm">
          Image
          <select
            className={input}
            value={value.mode || "original"}
            onChange={(e) => change({ mode: e.target.value, uploadUrl: "" })}
          >
            <option value="original">Photo originale</option>
            <option value="transparent">
              Importer un PNG ou WebP transparent
            </option>
            <option value="full">Importer une bannière complète</option>
          </select>
        </label>
        {value.mode === "transparent" && (
          <p className="text-xs text-slate-600">
            Préparez la transparence dans votre application de retouche, puis
            importez le fichier ici.
          </p>
        )}
        {["transparent", "full"].includes(value.mode) && (
          <input
            type="file"
            accept={
              value.mode === "transparent"
                ? "image/png,image/webp"
                : "image/png,image/jpeg,image/webp"
            }
            onChange={(e) => void upload(e.target.files?.[0])}
            className="w-full text-xs"
          />
        )}
        {value.mode !== "full" && (
          <label className="text-sm">
            Position de la photo
            <select
              className={input}
              value={value.position ?? 1}
              onChange={(e) => change({ position: Number(e.target.value) })}
            >
              <option value={0}>Gauche</option>
              <option value={1}>Centre</option>
              <option value={2}>Droite</option>
            </select>
          </label>
        )}
        <button
          type="button"
          disabled={
            !value.title.trim() ||
            busy ||
            (!availableTemplates.length && value.mode !== "full")
          }
          onClick={() => void prepare()}
          className="mt-1 rounded-xl bg-orange-600 p-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "Préparation…" : "Préparer le visuel final"}
        </button>
      </fieldset>
    </div>
  );
}
