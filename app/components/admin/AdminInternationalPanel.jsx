"use client";

/**
 * IBXpress – Administration : STUDIO de la page INTERNATIONALE.
 *
 * On ne pose pas une « bannière » : on compose une SCÈNE dans le dégradé.
 *   · stickers (PNG détourés), textes et boutons, déplacés À LA SOURIS ou AU
 *     DOIGT directement sur l'aperçu ;
 *   · positions en POURCENTAGE → rendu identique sur téléphone et ordinateur ;
 *   · brouillon enregistré à part, puis « Publier » (les applications ne voient
 *     que la version publiée) ;
 *   · sous-bannières défilantes gérées dans la même scène.
 *
 * Les images sont déposées dans le stockage (scope `blog_image`, admin) ; cette
 * page ne reçoit qu'une URL. Erreurs génériques : aucun fournisseur affiché.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";

const UPLOAD_ERROR = "Impossible d'envoyer l'image. Réessayez.";
const SAVE_ERROR = "Enregistrement impossible. Réessayez dans un instant.";
const EMPTY_SCENE = { layers: [], strips: [] };
const DEFAULT_GRADIENT = ["#f7c7c7", "#fbdddd", "#ffffff"];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value) => Math.round(value * 10) / 10;

/**
 * N'affiche que des images dont l'URL est EXPLOITABLE (absolue ou data URL).
 * Une valeur cassée provoquait `net::ERR_INVALID_URL` sur la page admin.
 */
const usableImage = (value) =>
  typeof value === "string" &&
  (/^https?:\/\/\S+$/i.test(value) || /^data:image\//i.test(value));

/**
 * Réduit une image dans le navigateur et renvoie une data URL.
 * Aucun envoi réseau : plus de dépendance au stockage pour la scène, donc plus
 * d'échec d'upload (400/403) et un rendu identique mobile / web.
 */
function resizeToDataUrl(file, maxSize, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("lecture"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("image"));
      image.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * ratio));
        const height = Math.max(1, Math.round(image.height * ratio));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("canvas"));
        context.drawImage(image, 0, 0, width, height);
        /* JPEG : plus léger qu'un PNG pour les photos ; le PNG garde la transparence. */
        const isPng = file.type === "image/png";
        resolve(canvas.toDataURL(isPng ? "image/png" : "image/jpeg", quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Calque neuf. */
function newLayer(type, patch = {}) {
  return {
    id: `l${Date.now().toString(36)}`,
    type,
    x: 8,
    y: 30,
    w: type === "image" ? 28 : 62,
    rot: 0,
    opacity: 1,
    z: 10,
    image: null,
    text: type === "text" ? "Achetez Malin, Vivez Mieux !" : "Découvrir",
    size: type === "text" ? 22 : 12,
    weight: "800",
    color: "#111827",
    align: "left",
    bg: "#f97316",
    shadow: type === "image",
    animation: "none",
    link: null,
    ...patch,
  };
}

export default function AdminInternationalPanel() {
  const [gradient, setGradient] = useState(DEFAULT_GRADIENT);
  const [scene, setScene] = useState(EMPTY_SCENE);
  const [selectedId, setSelectedId] = useState(null);
  const [canvasWidth, setCanvasWidth] = useState(360);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const canvasRef = useRef(null);
  const dragRef = useRef(null);

  const apply = useCallback((theme) => {
    if (!theme) return;
    setGradient(theme.gradient ?? DEFAULT_GRADIENT);
    setScene(theme.draft ?? EMPTY_SCENE);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/international");
    if (!result.ok) setError(result.error ?? "Thème illisible.");
    else {
      apply(result.data?.theme);
      setError("");
    }
    setLoading(false);
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (message) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 2500);
  };

  const save = async (body, message) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/international", {
      method: "PATCH",
      /*
       * `deliveryApiFetch` transmet `body` TEL QUEL à fetch : sans
       * `JSON.stringify`, le serveur reçoit « [object Object] » et répond
       * 400 « Corps de requête JSON invalide ». C'était la cause de l'échec
       * d'enregistrement du dégradé et de la publication.
       */
      body: JSON.stringify(body),
    });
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

  const patchLayer = (id, changes) =>
    setScene((current) => ({
      ...current,
      layers: current.layers.map((layer) => (layer.id === id ? { ...layer, ...changes } : layer)),
    }));

  const addLayer = (layer) => {
    setScene((current) => ({ ...current, layers: [...current.layers, layer] }));
    setSelectedId(layer.id);
  };

  /* ── GLISSER-DÉPOSER : souris ET doigt (événements pointeur) ───────────── */
  const startDrag = (event, layer) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(layer.id);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: layer.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: layer.x,
      originY: layer.y,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = ((event.clientX - drag.startX) / drag.width) * 100;
    const dy = ((event.clientY - drag.startY) / drag.height) * 100;
    patchLayer(drag.id, {
      x: round(clamp(drag.originX + dx, -20, 110)),
      y: round(clamp(drag.originY + dy, -20, 110)),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  /**
   * IMAGE : réduite DANS LE NAVIGATEUR puis stockée directement dans la scène
   * (data URL). Aucun appel réseau, aucun échec d'upload possible, et le rendu
   * est identique sur mobile et sur web.
   */
  const uploadImage = async (target) => {
    const file = target?.file;
    if (!file) return;
    try {
      const dataUrl = await resizeToDataUrl(file, target.maxSize ?? 720, 0.85);
      /* Le fichier part VRAIMENT dans le stockage (R2) : le serveur renvoie une
         URL normale, affichable partout (y compris sur mobile). */
      const uploaded = await deliveryApiFetch("/api/admin/international/asset", {
        method: "POST",
        body: JSON.stringify({ dataUrl }),
      });
      if (!uploaded.ok || !uploaded.data?.url) {
        setError(UPLOAD_ERROR);
        return;
      }
      const url = uploaded.data.url;
      if (target.layerId) patchLayer(target.layerId, { image: url });
      else if (target.stripId) {
        setScene((current) => ({
          ...current,
          strips: current.strips.map((strip) =>
            strip.id === target.stripId ? { ...strip, image: url } : strip,
          ),
        }));
      } else addLayer(newLayer("image", { image: url }));
      setError("");
    } catch {
      setError(UPLOAD_ERROR);
    }
  };

  const selected = scene.layers.find((layer) => layer.id === selectedId) ?? null;
  const scale = canvasWidth / 360;

  return (
    <div className="flex flex-col gap-4">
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

      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <div className="flex flex-wrap items-end gap-3">
          {["Haut", "Milieu", "Bas"].map((label, index) => (
            <div key={label}>
              <label className="text-[11px] font-bold text-gray-500 uppercase">{label}</label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="color"
                  value={gradient[index]}
                  onChange={(event) => {
                    const next = [...gradient];
                    next[index] = event.target.value;
                    setGradient(next);
                  }}
                  className="h-8 w-10 rounded-lg border border-gray-200"
                />
                <input
                  value={gradient[index]}
                  onChange={(event) => {
                    const next = [...gradient];
                    next[index] = event.target.value;
                    setGradient(next);
                  }}
                  className="w-20 rounded-lg border border-gray-200 px-1.5 py-1 text-[11px]"
                />
              </div>
            </div>
          ))}
          <button
            onClick={() => void save({ gradient }, "Dégradé enregistré.")}
            disabled={busy}
            className="text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50"
          >
            Enregistrer le dégradé
          </button>
          <div className="ml-auto flex items-center gap-1">
            {[360, 720].map((width) => (
              <button
                key={width}
                onClick={() => setCanvasWidth(width)}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border ${
                  canvasWidth === width
                    ? "bg-gray-900 text-white border-gray-900"
                    : "border-gray-200 text-gray-600"
                }`}
              >
                {width === 360 ? "Aperçu mobile" : "Aperçu web"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={() => addLayer(newLayer("text"))}
            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-gray-900 text-white"
          >
            + Texte
          </button>
          <button
            onClick={() => addLayer(newLayer("badge"))}
            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-orange-500 text-white"
          >
            + Bouton
          </button>
          <label className="text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-200 cursor-pointer hover:bg-gray-50">
            + Sticker / image
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void uploadImage({ file });
              }}
            />
          </label>
          <button
            onClick={() => void save({ scene }, "Brouillon enregistré (invisible du public).")}
            disabled={busy}
            className="text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-300 hover:bg-gray-50"
          >
            Enregistrer le brouillon
          </button>
          <button
            onClick={() => void save({ scene, publish: true }, "Publié : la page est à jour.")}
            disabled={busy}
            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-green-600 text-white hover:bg-green-700"
          >
            Publier
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <div
          ref={canvasRef}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerDown={() => setSelectedId(null)}
          style={{
            position: "relative",
            width: canvasWidth,
            maxWidth: "100%",
            height: Math.round(canvasWidth * 0.62),
            touchAction: "none",
            background: `linear-gradient(180deg, ${gradient[0]} 0%, ${gradient[1]} 45%, ${gradient[2]} 100%)`,
          }}
          className="overflow-hidden rounded-xl border border-gray-200 select-none"
        >
          {[...scene.layers]
            .sort((a, b) => a.z - b.z)
            .map((layer) => (
              <div
                key={layer.id}
                onPointerDown={(event) => startDrag(event, layer)}
                style={{
                  position: "absolute",
                  left: `${layer.x}%`,
                  top: `${layer.y}%`,
                  width: `${layer.w}%`,
                  transform: `rotate(${layer.rot}deg)`,
                  opacity: layer.opacity,
                  zIndex: layer.z,
                  cursor: "grab",
                  outline: selectedId === layer.id ? "2px dashed #f97316" : "none",
                }}
              >
                {layer.type === "image" && usableImage(layer.image) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={layer.image}
                    alt=""
                    draggable={false}
                    style={{
                      width: "100%",
                      display: "block",
                      filter: layer.shadow ? "drop-shadow(0 10px 18px rgba(0,0,0,0.28))" : "none",
                    }}
                  />
                ) : null}
                {layer.type === "text" ? (
                  <p
                    style={{
                      margin: 0,
                      fontSize: `${Math.round(layer.size * scale)}px`,
                      fontWeight: layer.weight,
                      color: layer.color,
                      textAlign: layer.align,
                      textShadow: layer.shadow ? "0 4px 10px rgba(0,0,0,0.25)" : "none",
                    }}
                  >
                    {layer.text}
                  </p>
                ) : null}
                {layer.type === "badge" ? (
                  <span
                    style={{
                      display: "inline-block",
                      background: layer.bg,
                      color: "#fff",
                      fontSize: `${Math.round(layer.size * scale)}px`,
                      fontWeight: 800,
                      borderRadius: 999,
                      padding: `${Math.round(6 * scale)}px ${Math.round(12 * scale)}px`,
                    }}
                  >
                    {layer.text}
                  </span>
                ) : null}
              </div>
            ))}
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          Glissez un élément à la souris ou au doigt. Positions en % : rendu identique mobile / web.
        </p>

        <div className="mt-3 flex flex-wrap gap-1">
          {[...scene.layers]
            .sort((a, b) => b.z - a.z)
            .map((layer) => (
              <button
                key={layer.id}
                onClick={() => setSelectedId(layer.id)}
                className={`text-[11px] font-bold px-2 py-1 rounded-lg border ${
                  selectedId === layer.id
                    ? "bg-orange-500 text-white border-orange-500"
                    : "border-gray-200"
                }`}
              >
                {layer.type === "image" ? "Sticker" : layer.type === "badge" ? "Bouton" : "Texte"}
                {layer.text ? ` · ${layer.text.slice(0, 12)}` : ""}
              </button>
            ))}
        </div>

        {selected ? (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {["x", "y", "w", "rot", "opacity", "size"].map((field) => (
              <label key={field} className="text-[10px] font-bold text-gray-500 uppercase">
                {field}
                <input
                  type="number"
                  step={field === "opacity" ? "0.1" : "1"}
                  value={selected[field]}
                  onChange={(event) => patchLayer(selected.id, { [field]: Number(event.target.value) })}
                  className="mt-0.5 w-full rounded-lg border border-gray-200 px-2 py-1 text-sm"
                />
              </label>
            ))}

            {selected.type !== "image" ? (
              <div className="col-span-3 flex flex-wrap gap-1">
                {[
                  { label: "Choc", size: 26, weight: "900", color: "#111827", shadow: false },
                  { label: "Promo", size: 24, weight: "800", color: "#dc2626", shadow: false },
                  { label: "Néon", size: 22, weight: "900", color: "#ffffff", shadow: true },
                  { label: "Discret", size: 14, weight: "600", color: "#374151", shadow: false },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => patchLayer(selected.id, preset)}
                    className="text-[10px] font-bold px-2 py-1 rounded-lg border border-gray-200 hover:bg-gray-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : null}
            {selected.type !== "image" ? (
              <div className="col-span-3">
                <label className="text-[10px] font-bold text-gray-500 uppercase">texte</label>
                <input
                  value={selected.text}
                  onChange={(event) => patchLayer(selected.id, { text: event.target.value })}
                  className="mt-0.5 w-full rounded-lg border border-gray-200 px-2 py-1 text-sm"
                />
              </div>
            ) : (
              <div className="col-span-3">
                <label className="text-[10px] font-bold text-gray-500 uppercase">image</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void uploadImage({ file, layerId: selected.id });
                  }}
                  className="mt-0.5 w-full text-xs"
                />
              </div>
            )}

            <label className="text-[10px] font-bold text-gray-500 uppercase">
              couleur
              <input
                type="color"
                value={selected.type === "badge" ? selected.bg : selected.color}
                onChange={(event) =>
                  patchLayer(
                    selected.id,
                    selected.type === "badge"
                      ? { bg: event.target.value }
                      : { color: event.target.value },
                  )
                }
                className="mt-0.5 h-8 w-full rounded-lg border border-gray-200"
              />
            </label>
            <label className="col-span-2 text-[10px] font-bold text-gray-500 uppercase">
              lien au clic
              <input
                value={selected.link ?? ""}
                onChange={(event) => patchLayer(selected.id, { link: event.target.value })}
                placeholder="/category/all"
                className="mt-0.5 w-full rounded-lg border border-gray-200 px-2 py-1 text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-[11px] font-bold text-gray-600">
              <input
                type="checkbox"
                checked={selected.shadow}
                onChange={(event) => patchLayer(selected.id, { shadow: event.target.checked })}
              />
              ombre
            </label>
            <button
              onClick={() =>
                setScene((current) => ({
                  ...current,
                  layers: current.layers.filter((entry) => entry.id !== selected.id),
                }))
              }
              className="col-span-2 text-left text-[11px] font-bold text-red-600"
            >
              Supprimer ce calque
            </button>
          </div>
        ) : (
          <p className="mt-3 text-[11px] text-gray-500">
            Cliquez un élément de la scène pour régler sa position, sa taille ou son texte.
          </p>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h2 className="font-bold text-gray-900">Sous-bannières ({scene.strips.length})</h2>
        <p className="text-xs text-gray-500 mt-1">
          Elles défilent horizontalement dans le bas du dégradé.
        </p>

        <div className="mt-2 flex flex-col gap-2">
          {scene.strips.map((strip) => (
            <div key={strip.id} className="flex items-center gap-2 flex-wrap">
              <input
                type="color"
                value={strip.tone}
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.map((entry) =>
                      entry.id === strip.id ? { ...entry, tone: event.target.value } : entry,
                    ),
                  }))
                }
                className="h-7 w-9 rounded border border-gray-200"
              />
              <input
                value={strip.title}
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.map((entry) =>
                      entry.id === strip.id ? { ...entry, title: event.target.value } : entry,
                    ),
                  }))
                }
                className="flex-1 min-w-[120px] rounded-lg border border-gray-200 px-2 py-1 text-xs"
              />
              <label className="text-[11px] font-bold text-gray-600 border border-gray-200 px-2 py-1 rounded-lg cursor-pointer">
                Image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void uploadImage({ file, stripId: strip.id });
                  }}
                />
              </label>
              <button
                onClick={() =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.filter((entry) => entry.id !== strip.id),
                  }))
                }
                className="text-[11px] font-bold text-red-600"
              >
                Retirer
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              setScene((current) => ({
                ...current,
                strips: [
                  ...current.strips,
                  {
                    id: `s${Date.now().toString(36)}`,
                    title: "Nouvelle offre",
                    subtitle: "",
                    image: null,
                    tone: "#2563eb",
                    link: null,
                    cta: "Découvrir",
                  },
                ],
              }))
            }
            className="self-start text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-200 hover:bg-gray-50"
          >
            + Sous-bannière
          </button>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          « Enregistrer le brouillon » puis « Publier » pour rendre la scène visible.
        </p>
      </div>
    </div>
  );
}
