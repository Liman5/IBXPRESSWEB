"use client";

/**
 * IBXpress – Administration : APPARENCE DE LA PAGE INTERNATIONALE.
 *
 *   · trois couleurs de dégradé, avec aperçu immédiat ;
 *   · la GRANDE bannière : son bord se fond dans le dégradé côté application
 *     (aucun cadre visible) ;
 *   · les petites bannières qui défilent, ajoutées / retirées.
 *
 * Le visuel est déposé dans le stockage depuis le navigateur (scope
 * `blog_image`, réservé à l'administration) ; cette page n'envoie qu'une URL.
 * Erreurs génériques : aucun nom de fournisseur de stockage n'est affiché.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { uploadToStorage } from "../../lib/storage/clientUpload";

const UPLOAD_ERROR = "Impossible d'envoyer l'image. Réessayez.";
const SAVE_ERROR = "Enregistrement impossible. Réessayez dans un instant.";
const EMPTY_BANNER = { title: "", subtitle: "", image: "", cta: "", link: "", tone: "#F97316" };

export default function AdminInternationalPanel() {
  const [gradient, setGradient] = useState(["#f7c7c7", "#fbdddd", "#ffffff"]);
  const [hero, setHero] = useState(null);
  const [strips, setStrips] = useState([]);
  const [draftHero, setDraftHero] = useState(EMPTY_BANNER);
  const [draftStrip, setDraftStrip] = useState(EMPTY_BANNER);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const apply = (theme) => {
    if (!theme) return;
    setGradient(theme.gradient ?? ["#f7c7c7", "#fbdddd", "#ffffff"]);
    setHero(theme.hero ?? null);
    setStrips(Array.isArray(theme.strips) ? theme.strips : []);
  };

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/international");
    if (!result.ok) setError(result.error ?? "Thème illisible.");
    else {
      apply(result.data?.theme);
      setError("");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (message) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 2500);
  };

  const save = async (body, message) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/international", { method: "PATCH", body });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? SAVE_ERROR);
      return false;
    }
    apply(result.data?.theme);
    setError("");
    flash(message);
    return true;
  };

  const pickImage = async (file, apply2) => {
    if (!file) return;
    setBusy(true);
    const uploaded = await uploadToStorage({ file, scope: "blog_image" });
    setBusy(false);
    if (!uploaded.ok || !uploaded.publicUrl) {
      setError(UPLOAD_ERROR);
      return;
    }
    apply2(uploaded.publicUrl);
  };


  const bannerFields = (draft, setDraft, onSave) => (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          placeholder="Titre"
          className="flex-1 min-w-[160px] rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
        />
        <input
          value={draft.subtitle}
          onChange={(event) => setDraft({ ...draft, subtitle: event.target.value })}
          placeholder="Sous-titre"
          className="flex-1 min-w-[160px] rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
        />
        <input
          value={draft.cta}
          onChange={(event) => setDraft({ ...draft, cta: event.target.value })}
          placeholder="Bouton"
          className="w-32 rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
        />
        <input
          value={draft.link}
          onChange={(event) => setDraft({ ...draft, link: event.target.value })}
          placeholder="Lien (/category/all)"
          className="w-44 rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
        />
        <input
          type="color"
          value={draft.tone}
          onChange={(event) => setDraft({ ...draft, tone: event.target.value })}
          className="h-9 w-12 rounded-lg border border-gray-200"
        />
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <label className="text-xs font-bold text-gray-600 border border-gray-200 px-3 py-1.5 rounded-xl cursor-pointer hover:bg-gray-50">
          Image
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void pickImage(file, (url) => setDraft({ ...draft, image: url }));
            }}
          />
        </label>
        {draft.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={draft.image} alt="" className="h-10 w-16 rounded-lg object-cover" />
        ) : (
          <span className="text-[11px] text-gray-400">Aucune image</span>
        )}
        <button
          onClick={onSave}
          disabled={busy || !draft.title || !draft.image}
          className="text-xs font-bold bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white px-3 py-1.5 rounded-lg"
        >
          Enregistrer
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="font-bold text-gray-900">Dégradé — page International</h2>
        <p className="text-xs text-gray-500 mt-1">
          Trois teintes, du haut de l&apos;écran vers le bas. Le dégradé occupe presque la moitié de
          l&apos;écran sur l&apos;onglet International.
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          {["Haut", "Milieu", "Bas"].map((label, index) => (
            <div key={label}>
              <label className="text-[11px] font-bold text-gray-500 uppercase">{label}</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={gradient[index]}
                  onChange={(event) => {
                    const next = [...gradient];
                    next[index] = event.target.value;
                    setGradient(next);
                  }}
                  className="h-9 w-12 rounded-lg border border-gray-200"
                />
                <input
                  value={gradient[index]}
                  onChange={(event) => {
                    const next = [...gradient];
                    next[index] = event.target.value;
                    setGradient(next);
                  }}
                  className="w-24 rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                />
              </div>
            </div>
          ))}
          <button
            onClick={() => void save({ gradient }, "Dégradé enregistré.")}
            disabled={busy}
            className="bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white text-sm font-bold px-4 py-2 rounded-xl"
          >
            Enregistrer
          </button>
          <button
            onClick={() => setGradient(["#f7c7c7", "#fbdddd", "#ffffff"])}
            className="text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50"
          >
            Réinitialiser
          </button>
        </div>

        <div
          className="mt-3 h-40 rounded-2xl border border-gray-100"
          style={{
            background: `linear-gradient(180deg, ${gradient[0]} 0%, ${gradient[1]} 45%, ${gradient[2]} 100%)`,
          }}
        />
      </div>

      {/* GRANDE BANNIÈRE : bords fondus dans le dégradé (aucun cadre visible). */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="font-bold text-gray-900">Grande bannière</h2>
          {hero ? (
            <button
              onClick={() => void save({ hero: null }, "Bannière retirée.")}
              className="text-xs font-bold text-red-600 hover:underline"
            >
              Retirer
            </button>
          ) : null}
        </div>
        <p className="text-xs text-gray-500 mt-1">
          Elle se fond dans le dégradé : côté application, son bord haut est transparent.
        </p>

        <div className="mt-3">
          {bannerFields(draftHero, setDraftHero, () =>
            void save({ hero: draftHero }, "Bannière enregistrée."),
          )}
        </div>

        {hero ? (
          <div className="mt-3 overflow-hidden rounded-xl">
            <div className="relative h-32 w-full bg-gray-100">
              {hero.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={hero.image} alt="" className="h-full w-full object-cover" />
              ) : null}
              <div
                className="absolute inset-0"
                style={{
                  background: `linear-gradient(180deg, ${gradient[0]} 0%, ${gradient[1]} 35%, rgba(255,255,255,0) 100%)`,
                }}
              />
              <div className="absolute bottom-2 left-3 right-3">
                <p className="text-sm font-extrabold text-gray-900">{hero.title}</p>
                {hero.subtitle ? (
                  <p className="text-[11px] text-gray-700">{hero.subtitle}</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* PETITES BANNIÈRES DÉFILANTES */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="font-bold text-gray-900">Petites bannières (défilantes)</h2>
        <p className="text-xs text-gray-500 mt-1">
          {strips.length} vignette(s) — elles défilent horizontalement sous la grande bannière.
        </p>

        <div className="mt-3 flex flex-col gap-2">
          {strips.map((strip) => (
            <div key={strip.id} className="flex items-center gap-2 flex-wrap">
              {strip.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={strip.image} alt="" className="h-9 w-14 rounded-lg object-cover" />
              ) : (
                <div className="h-9 w-14 rounded-lg bg-gray-100" />
              )}
              <span className="text-sm text-gray-800 flex-1 min-w-[120px]">{strip.title}</span>
              <button
                onClick={() =>
                  void save(
                    { strips: strips.filter((entry) => entry.id !== strip.id) },
                    "Vignette retirée.",
                  )
                }
                className="text-[11px] font-bold text-red-600 hover:underline"
              >
                Retirer
              </button>
            </div>
          ))}
        </div>

        <div className="mt-4">
          {bannerFields(draftStrip, setDraftStrip, async () => {
            const ok = await save({ strips: [...strips, { ...draftStrip }] }, "Vignette ajoutée.");
            if (ok) setDraftStrip(EMPTY_BANNER);
          })}
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
          {notice}
        </p>
      )}

      {loading ? <p className="text-sm text-gray-500">Chargement…</p> : null}
    </div>
  );
}
