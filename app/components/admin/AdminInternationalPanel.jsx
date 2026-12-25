"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – STUDIO de la page INTERNATIONALE.
 *
 * Vrai éditeur de calques :
 *   · déplacer / REDIMENSIONNER / TOURNER à la souris ou au doigt (poignées) ;
 *   · DÉTOURAGE (chroma key) : on choisit la couleur du fond, la tolérance, et
 *     l'image devient un PNG transparent — l'image finale est « gravée » pour
 *     s'afficher à l'identique sur mobile ;
 *   · BORDS ADOUCIS : fondu en bas (et en haut) pour que la personne « sorte »
 *     de l'écran sans coupure nette ;
 *   · calques : ajouter, dupliquer, remplacer l'image, monter/descendre, supprimer ;
 *   · vignettes : aperçu de l'image envoyée, remplacer / retirer ;
 *   · aperçu des CARTES PRODUITS (promotions) telles qu'elles s'afficheront ;
 *   · brouillon puis PUBLIER (les applis ne voient que le publié).
 */

import {templates,defaults} from "../../lib/products/campaigns";
import { useCallback, useEffect, useRef, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { useMarketplaceCatalog } from "../../lib/products/useMarketplaceCatalog";

const EMPTY_SCENE = { layers: [], strips: [], display: "replace" };
const DEFAULT_GRADIENT = ["#f7c7c7", "#fbdddd", "#ffffff"];

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const round = (v) => Math.round(v * 10) / 10;
const usableImage = (v) =>
  typeof v === "string" && (/^https?:\/\/\S+$/i.test(v) || /^data:image\//i.test(v));

/* ─────────────────────────── Outils image (canvas) ─────────────────────────── */

/** Charge un fichier OU une data URL en <img> prêt pour le canvas. */
function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error("image"));
    image.onload = () => resolve(image);

    if (typeof source === "string") {
      /* Réapplication des effets : on repart de la data URL d'origine. */
      image.src = source;
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("lecture"));
    reader.onload = () => {
      image.src = String(reader.result);
    };
    reader.readAsDataURL(source);
  });
}

/** Distance entre deux couleurs (0 → 441). */
function colorDistance(r1, g1, b1, r2, g2, b2) {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Prépare le visuel : réduction, DÉTOURAGE par couleur (chroma key) avec
 * tolérance et contour progressif, puis FONDU DES BORDS (haut/bas).
 * Résultat : une data URL PNG (transparence conservée) — gravée une fois,
 * donc identique partout.
 */
async function bakeImage(file, options) {
  const {
    maxSize = 900,
    mode = "light",
    keyColor = null,
    tolerance = 40,
    lightThreshold = 82,
    feather = 20,
    fadeBottom = 0,
  } = options;
  const img = await loadImage(file);

  const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * ratio));
  const height = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(img, 0, 0, width, height);

  const data = ctx.getImageData(0, 0, width, height);
  const pixels = data.data;

  if (mode === "light") {
    /*
     * FOND CLAIR : un studio produit n'a presque jamais UNE couleur unie, mais
     * un blanc/gris dégradé. On supprime donc tout pixel CLAIR et PEU SATURÉ
     * (luminance haute, écart de saturation faible) avec un contour progressif.
     */
    const high = (lightThreshold / 100) * 255;
    const low = Math.max(0, high - 28);
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const saturation = Math.max(r, g, b) - Math.min(r, g, b);
      if (luminance >= high && saturation < 42) {
        pixels[i + 3] = 0;
      } else if (luminance >= low && saturation < 42) {
        /* Zone d'atténuation : évite l'escalier sur les cheveux et les contours. */
        const t = (luminance - low) / (high - low);
        pixels[i + 3] = Math.round(pixels[i + 3] * (1 - t));
      }
    }
  } else if (keyColor) {
    const target = keyColor.replace("#", "");
    const kr = parseInt(target.slice(0, 2), 16);
    const kg = parseInt(target.slice(2, 4), 16);
    const kb = parseInt(target.slice(4, 6), 16);
    const limit = (tolerance / 100) * 441;

    for (let i = 0; i < pixels.length; i += 4) {
      const distance = colorDistance(pixels[i], pixels[i + 1], pixels[i + 2], kr, kg, kb);
      if (distance <= limit) {
        const soft = feather > 0 ? clamp(1 - distance / (limit || 1), 0, 1) : 1;
        pixels[i + 3] = Math.round(pixels[i + 3] * (1 - soft));
      }
    }
  }
  ctx.putImageData(data, 0, 0);

  if (fadeBottom > 0) {
    /* Fondu vers le bas : la personne « sort » de l'écran sans coupure. */
    const zone = Math.round((height * clamp(fadeBottom, 0, 60)) / 100);
    const gradient = ctx.createLinearGradient(0, height - zone, 0, height);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = gradient;
    ctx.fillRect(0, height - zone, width, zone);
    ctx.globalCompositeOperation = "source-over";
  }

  return canvas.toDataURL("image/png");
}

function newLayer(type, patch = {}) {
  return {
    id: `l${Date.now().toString(36)}`,
    type,
    x: 8,
    y: 30,
    w: type === "image" ? 26 : 62,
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
  const patchStrip=(id,patch)=>setScene(c=>({...c,strips:c.strips.map(s=>s.id===id?{...s,...patch}:s)}));
  const [scene, setScene] = useState(EMPTY_SCENE);
  const [selectedId, setSelectedId] = useState(null);
  const [canvasWidth, setCanvasWidth] = useState(360);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /* Préparation d'image : détourage + adoucissement des bords. */
  const [mode, setMode] = useState("light");
  const [drafts, setDrafts] = useState([]);
  /* Catalogue de la plateforme : permet d'épingler n'importe quel produit. */
  const catalog = useMarketplaceCatalog();
  const [productSearch, setProductSearch] = useState("");
  const [keyColor, setKeyColor] = useState("#ffffff");
  const [tolerance, setTolerance] = useState(40);
  const [lightThreshold, setLightThreshold] = useState(82);
  const [feather, setFeather] = useState(20);
  const [fadeBottom, setFadeBottom] = useState(0);
  /** Sources ORIGINALES (avant détourage) : permettent de réappliquer les effets. */
  const [sources, setSources] = useState({});
  /** Superpositions d'aperçu sur le canevas (voir où passent les éléments). */
  const [showStrips, setShowStrips] = useState(true);
  const [showProducts, setShowProducts] = useState(true);

  const canvasRef = useRef(null);
  const dragRef = useRef(null);

  const apply = useCallback((theme) => {
    if (!theme) return;
    setGradient(theme.gradient ?? DEFAULT_GRADIENT);
    setScene(theme.draft ?? EMPTY_SCENE);
    setDrafts(Array.isArray(theme.drafts) ? theme.drafts : []);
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
    setTimeout(() => setNotice(""), 2600);
  };

  const save = async (body, message) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/international", {
      method: "PATCH",
      /* Obligatoire : `deliveryApiFetch` ne sérialise pas lui-même. */
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Enregistrement impossible.");
      return false;
    }
    apply(result.data?.theme);
    setError("");
    flash(message);notifyAdminResult(message);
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

  const removeLayer = (id) =>
    setScene((current) => {
      const rest = current.layers.filter((layer) => layer.id !== id);
      return { ...current, layers: rest };
    });

  const duplicateLayer = (layer) =>
    addLayer({
      ...layer,
      id: `l${Date.now().toString(36)}`,
      x: layer.x + 4,
      y: layer.y + 4,
      z: layer.z + 1,
    });

  const moveLayer = (id, direction) =>
    setScene((current) => {
      const sorted = [...current.layers].sort((a, b) => a.z - b.z);
      const index = sorted.findIndex((layer) => layer.id === id);
      const swap = direction === "up" ? index + 1 : index - 1;
      if (index < 0 || swap < 0 || swap >= sorted.length) return current;
      const a = sorted[index];
      const b = sorted[swap];
      return {
        ...current,
        layers: current.layers.map((layer) => {
          if (layer.id === a.id) return { ...layer, z: b.z };
          if (layer.id === b.id) return { ...layer, z: a.z };
          return layer;
        }),
      };
    });

  /* ── IMAGE : détourage + bords adoucis, puis écriture dans le stockage ── */
  const uploadImage = async (target) => {
    const file = target?.file;
    if (!file) return;
    setBusy(true);
    try {
      /* On GARDE l'original : c'est lui qui permettra de réappliquer les effets
         plus tard (nouveau seuil, nouveau contour…) sans re-téléverser. */
      const original = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("lecture"));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });

      const url = await processImage(original, target.chroma !== false);

      let id = target.layerId ?? target.stripId ?? null;

      if (target.stripId) {
        const nextScene = {
          ...sceneRef.current,
          strips: sceneRef.current.strips.map((strip) =>
            strip.id === target.stripId ? { ...strip, image: url } : strip,
          ),
        };
        setScene(nextScene);
        /* ENREGISTREMENT AUTOMATIQUE : plus besoin d'un second clic. */
        if (target.autoSave) {
          await save({ scene: nextScene }, "Vignette enregistrée.");
        }
      } else if (target.layerId) {
        patchLayer(target.layerId, { image: url });
      } else {
        id = `l${Date.now().toString(36)}`;
        addLayer(newLayer("image", { id, image: url }));
      }

      if (id) {
        setSources((previous) => ({ ...previous, [id]: original }));
        try {
          window.localStorage.setItem(`ibx-intl-src-${id}`, original);
        } catch {
          /* stockage local plein : les effets resteront modifiables dans la session */
        }
      }

      setError("");
      flash("Image prête.");
    } catch {
      setError("Impossible de préparer cette image.");
    } finally {
      setBusy(false);
    }
  };

  /** Prépare une image (détourage optionnel + bords) et l'envoie au stockage. */
  const processImage = async (source, chroma) => {
    const dataUrl = await bakeImage(source, {
      maxSize: 900,
      mode,
      keyColor: chroma ? keyColor : null,
      tolerance,
      lightThreshold,
      feather,
      fadeBottom,
    });
    const uploaded = await deliveryApiFetch("/api/admin/international/asset", {
      method: "POST",
      body: JSON.stringify({ dataUrl }),
    });
    if (!uploaded.ok || !uploaded.data?.url) throw new Error("upload");
    return uploaded.data.url;
  };

  /** Envoie une image DÉJÀ préparée (data URL) vers le stockage. */
  const uploadBaked = async (dataUrl) => {
    const uploaded = await deliveryApiFetch("/api/admin/international/asset", {
      method: "POST",
      body: JSON.stringify({ dataUrl }),
    });
    if (!uploaded.ok || !uploaded.data?.url) throw new Error("upload");
    return uploaded.data.url;
  };

  /**
   * RÉAPPLIQUER les effets à un calque ou une vignette DÉJÀ enregistré :
   * on repart de l'image d'origine (conservée) et on applique les réglages
   * actuels du panneau (seuil, contour, fondu) puis on remplace l'image.
   */
  const reapplyImage = async (id, kind) => {
    const source = sources[id] ?? readStoredSource(id);
    if (!source) {
      setError(
        "Image d'origine indisponible pour cet élément : remplace-la (bouton « Remplacer ») pour pouvoir régler les effets.",
      );
      return;
    }
    setBusy(true);
    try {
      /*
       * 1) APERÇU LOCAL IMMÉDIAT : le détourage est calculé dans le navigateur et
       *    affiché tout de suite (aucun aller-retour réseau) → réglage fluide.
       * 2) L'envoi vers le stockage se fait ensuite et remplace l'aperçu par
       *    l'URL définitive.
       */
      const preview = await bakeImage(source, {
        maxSize: 900,
        mode,
        keyColor,
        tolerance,
        lightThreshold,
        feather,
        fadeBottom,
      });

      if (kind === "strip") {
        setScene((current) => ({
          ...current,
          strips: current.strips.map((strip) =>
            strip.id === id ? { ...strip, image: preview } : strip,
          ),
        }));
      } else {
        patchLayer(id, { image: preview });
      }

      const url = await uploadBaked(preview);
      if (kind === "strip") {
        setScene((current) => ({
          ...current,
          strips: current.strips.map((strip) =>
            strip.id === id ? { ...strip, image: url } : strip,
          ),
        }));
      } else {
        patchLayer(id, { image: url });
      }
      setError("");
      flash("Effets appliqués. Pense à Publier.");
    } catch {
      setError("Impossible de réappliquer les effets.");
    } finally {
      setBusy(false);
    }
  };

  const readStoredSource = (id) => {
    try {
      return window.localStorage.getItem(`ibx-intl-src-${id}`);
    } catch {
      return null;
    }
  };

  /* ── POIGNÉES : déplacer / REDIMENSIONNER / TOURNER (souris et doigt) ── */
  const startDrag = (event, layer, mode) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(layer.id);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: layer.id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      originX: layer.x,
      originY: layer.y,
      originW: layer.w,
      width: rect.width,
      height: rect.height,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === "move") {
      const dx = ((event.clientX - drag.startX) / drag.width) * 100;
      const dy = ((event.clientY - drag.startY) / drag.height) * 100;
      patchLayer(drag.id, {
        x: round(clamp(drag.originX + dx, -30, 120)),
        y: round(clamp(drag.originY + dy, -30, 120)),
      });
      return;
    }

    if (drag.mode === "resize") {
      const dx = ((event.clientX - drag.startX) / drag.width) * 100;
      patchLayer(drag.id, { w: round(clamp(drag.originW + dx, 3, 180)) });
      return;
    }

    /* Rotation : angle entre le centre du canevas et le pointeur. */
    const angle =
      (Math.atan2(event.clientY - drag.centerY, event.clientX - drag.centerX) * 180) / Math.PI;
    patchLayer(drag.id, { rot: Math.round(angle + 90) });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const selected = scene.layers.find((layer) => layer.id === selectedId) ?? null;
  const scale = canvasWidth / 360;

  /* APPLICATION AUTOMATIQUE : 900 ms après le dernier réglage, le calque image
     sélectionné est retraité et remplacé — AUCUN bouton à presser. */
  const sceneRef = useRef(scene);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  useEffect(() => {
    if (!selectedId || busy) return;
    const layer = sceneRef.current.layers.find((entry) => entry.id === selectedId);
    if (!layer || layer.type !== "image") return;
    if (!(sources[selectedId] ?? readStoredSource(selectedId))) return;
    const timer = setTimeout(() => void reapplyImage(selectedId, "layer"), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, keyColor, tolerance, lightThreshold, feather, fadeBottom, selectedId]);

  return (
    <div className="flex flex-col gap-4">
      {/* Zone de messages à HAUTEUR FIXE : sans cela, chaque message affiché
          puis retiré décalait toute la page (l'écran « sautait »). */}
      <div className="min-h-[40px]">
        {error ? (
          <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {error}
          </p>
        ) : notice ? (
          <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
            {notice}
          </p>
        ) : null}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-3">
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
          <label className="text-[11px] font-bold text-gray-500 uppercase">
            Cartes produits
            <select
              value={scene.display ?? "replace"}
              onChange={(event) =>
                setScene((current) => ({ ...current, display: event.target.value }))
              }
              className="ml-2 rounded-lg border border-gray-200 px-2 py-1 text-xs normal-case"
            >
              <option value="replace">À la place des vignettes</option>
              <option value="above">Au-dessus des vignettes</option>
              <option value="after">Après les vignettes</option>
            </select>
          </label>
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
                {width === 360 ? "Mobile" : "Web"}
              </button>
            ))}
          </div>
        </div>

        {/* PRÉPARATION D'IMAGE : détourage + bords adoucis */}
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-3">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Détourage</label>
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value)}
            className="rounded-lg border border-gray-200 px-2 py-1 text-xs"
          >
            <option value="light">Fond clair (studio)</option>
            <option value="chroma">Couleur précise</option>
          </select>
          {mode === "light" ? (
            <label className="text-[11px] text-gray-600 flex items-center gap-2">
              seuil
              <input
                type="range"
                min="55"
                max="99"
                value={lightThreshold}
                onChange={(event) => setLightThreshold(Number(event.target.value))}
                className="w-24"
              />
              <span className="font-bold">{lightThreshold}</span>
            </label>
          ) : (
            <input
              type="color"
              value={keyColor}
              onChange={(event) => setKeyColor(event.target.value)}
              className="h-8 w-10 rounded-lg border border-gray-200"
              title="Couleur du fond à supprimer"
            />
          )}
          <label className="text-[11px] text-gray-600 flex items-center gap-2">
            tolérance
            <input
              type="range"
              min="0"
              max="100"
              value={tolerance}
              onChange={(event) => setTolerance(Number(event.target.value))}
              className="w-24"
            />
            <span className="font-bold">{tolerance}</span>
          </label>
          <label className="text-[11px] text-gray-600 flex items-center gap-2">
            contour
            <input
              type="range"
              min="0"
              max="60"
              value={feather}
              onChange={(event) => setFeather(Number(event.target.value))}
              className="w-20"
            />
            <span className="font-bold">{feather}</span>
          </label>
          <label className="text-[11px] text-gray-600 flex items-center gap-2">
            fondu bas
            <input
              type="range"
              min="0"
              max="50"
              value={fadeBottom}
              onChange={(event) => setFadeBottom(Number(event.target.value))}
              className="w-20"
            />
            <span className="font-bold">{fadeBottom}%</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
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
            + Sticker (détouré)
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void uploadImage({ file, chroma: true });
              }}
            />
          </label>
          <label className="text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-200 cursor-pointer hover:bg-gray-50">
            + Image (fond gardé)
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void uploadImage({ file, chroma: false });
              }}
            />
          </label>
          <button
            onClick={() => void save({ scene, pushDraft: true }, "Brouillon enregistré (ajouté à l'historique).")}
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

      {/* CANEVAS : glisser / redimensionner / tourner */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <div
          ref={canvasRef}
          onPointerMove={onDrag}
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
          {/* APERÇU SUPERPOSÉ : vignettes et cartes produits (comme dans l'app),
              pour voir si un calque passe dessus ou à côté. */}
          {showStrips && scene.strips.length > 0 ? (
            <div
              style={{
                position: "absolute",
                left: 10,
                right: 10,
                bottom: 10,
                display: "flex",
                gap: 8,
                overflow: "hidden",
                opacity: 0.9,
                zIndex: 0,
              }}
            >
              {scene.strips.slice(0, 4).map((strip) => (
                <div
                  key={`pv-${strip.id}`}
                  style={{
                    width: 104,
                    height: 58,
                    borderRadius: 10,
                    background: strip.tone,
                    color: "#fff",
                    padding: 6,
                    fontSize: 9,
                    fontWeight: 800,
                    position: "relative",
                    overflow: "hidden",
                  }}
                >
                  {strip.title}
                  {strip.image && usableImage(strip.image) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={strip.image}
                      alt=""
                      style={{
                        position: "absolute",
                        right: -4,
                        bottom: -4,
                        width: 38,
                        height: 38,
                        borderRadius: 8,
                        objectFit: "cover",
                      }}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {showProducts ? (
            <div
              style={{
                position: "absolute",
                left: 10,
                right: 10,
                bottom: 74,
                display: "flex",
                gap: 6,
                opacity: 0.75,
                zIndex: 0,
              }}
            >
              {[1, 2, 3].map((sample) => (
                <div
                  key={`pc-${sample}`}
                  style={{
                    width: 58,
                    borderRadius: 8,
                    background: "#fff",
                    padding: 4,
                    fontSize: 7,
                    fontWeight: 800,
                    color: "#dc2626",
                    boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
                  }}
                >
                  <div style={{ height: 30, background: "#F3F4F6", borderRadius: 6 }} />
                  {new Intl.NumberFormat("fr-FR").format(sample * 12500)}
                </div>
              ))}
            </div>
          ) : null}

          {[...scene.layers]
            .sort((a, b) => a.z - b.z)
            .map((layer) => {
              const isImage = layer.type === "image";
              const isSelected = selectedId === layer.id;
              return (
                <div
                  key={layer.id}
                  onPointerDown={(event) => startDrag(event, layer, "move")}
                  style={{
                    position: "absolute",
                    left: `${layer.x}%`,
                    top: `${layer.y}%`,
                    width: `${layer.w}%`,
                    ...(isImage ? { height: `${layer.w}%` } : null),
                    transform: `rotate(${layer.rot}deg)`,
                    opacity: layer.opacity,
                    zIndex: layer.z,
                    cursor: "move",
                    outline: isSelected ? "2px solid #f97316" : "none",
                  }}
                >
                  {isImage && usableImage(layer.image) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={layer.image}
                      alt=""
                      draggable={false}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        pointerEvents: "none",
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

                  {/* POIGNÉES */}
                  {isSelected ? (
                    <>
                      <div
                        onPointerDown={(event) => startDrag(event, layer, "resize")}
                        title="Agrandir / réduire"
                        style={{
                          position: "absolute",
                          right: -8,
                          bottom: -8,
                          width: 18,
                          height: 18,
                          borderRadius: 9,
                          background: "#f97316",
                          border: "2px solid #fff",
                          cursor: "nwse-resize",
                        }}
                      />
                      <div
                        onPointerDown={(event) => startDrag(event, layer, "rotate")}
                        title="Tourner"
                        style={{
                          position: "absolute",
                          left: "50%",
                          top: -22,
                          marginLeft: -9,
                          width: 18,
                          height: 18,
                          borderRadius: 9,
                          background: "#111827",
                          border: "2px solid #fff",
                          cursor: "grab",
                        }}
                      />
                    </>
                  ) : null}
                </div>
              );
            })}
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-3 text-[11px] font-bold text-gray-600">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={showStrips}
              onChange={(event) => setShowStrips(event.target.checked)}
            />
            Afficher les vignettes
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={showProducts}
              onChange={(event) => setShowProducts(event.target.checked)}
            />
            Afficher les cartes produits
          </label>
          <span className="text-gray-400">(aperçu seulement — rien n&apos;est enregistré)</span>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          Glissez pour déplacer • poignée orange (coin) pour redimensionner • poignée noire (haut)
          pour tourner.
        </p>

        {/* CALQUES */}
        <div className="mt-4 border-t border-gray-100 pt-3">
          <p className="text-[11px] font-bold uppercase text-gray-500">
            Calques ({scene.layers.length})
          </p>
          <div className="mt-2 flex flex-col gap-1">
            {scene.layers.length === 0 ? (
              <p className="text-xs text-gray-500">Ajoutez un texte, un bouton ou une image.</p>
            ) : null}
            {[...scene.layers]
              .sort((a, b) => b.z - a.z)
              .map((layer) => (
                <div
                  key={layer.id}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${
                    selectedId === layer.id ? "bg-orange-50" : "hover:bg-gray-50"
                  }`}
                >
                  {layer.type === "image" && usableImage(layer.image) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={layer.image} alt="" className="h-7 w-7 rounded object-cover" />
                  ) : (
                    <span className="h-7 w-7 rounded bg-gray-100 text-center text-[10px] leading-7 text-gray-500">
                      {layer.type === "text" ? "T" : layer.type === "badge" ? "B" : "?"}
                    </span>
                  )}
                  <button onClick={() => setSelectedId(layer.id)} className="flex-1 text-left text-xs">
                    <span className="font-bold text-gray-800">
                      {layer.type === "image" ? "Image" : layer.type === "badge" ? "Bouton" : "Texte"}
                    </span>
                    <span className="ml-2 text-gray-500">{layer.text || ""}</span>
                  </button>
                  <button
                    onClick={() => moveLayer(layer.id, "up")}
                    className="text-[11px] px-1.5 rounded border border-gray-200"
                    title="Monter"
                  >
                    ▲
                  </button>
                  <button
                    onClick={() => moveLayer(layer.id, "down")}
                    className="text-[11px] px-1.5 rounded border border-gray-200"
                    title="Descendre"
                  >
                    ▼
                  </button>
                  <button
                    onClick={() => duplicateLayer(layer)}
                    className="text-[11px] px-1.5 rounded border border-gray-200"
                    title="Dupliquer"
                  >
                    ⧉
                  </button>
                  <button
                    onClick={() => removeLayer(layer.id)}
                    className="text-[11px] font-bold text-red-600"
                  >
                    Suppr.
                  </button>
                </div>
              ))}
          </div>
        </div>

        {/* PROPRIÉTÉS DU CALQUE SÉLECTIONNÉ */}
        {selected ? (
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-100 pt-3">
            {[
              ["x", -20, 110, 1],
              ["y", -20, 110, 1],
              ["w", 3, 180, 1],
              ["rot", -180, 180, 1],
              ["opacity", 0.1, 1, 0.05],
              ["size", 8, 64, 1],
            ].map(([field, min, max, step]) => (
              <label key={field} className="col-span-3 text-[10px] font-bold text-gray-500 uppercase">
                {field} <span className="text-orange-500">{selected[field]}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={selected[field]}
                  onChange={(event) => patchLayer(selected.id, { [field]: Number(event.target.value) })}
                  className="mt-0.5 w-full"
                />
              </label>
            ))}

            {selected.type === "image" ? (
              <div className="col-span-3">
                <label className="text-[10px] font-bold text-gray-500 uppercase">
                  remplacer l&apos;image
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void uploadImage({ file, layerId: selected.id, chroma: true });
                  }}
                  className="mt-0.5 w-full text-xs"
                />
                <button
                  onClick={() => void reapplyImage(selected.id, "layer")}
                  disabled={busy}
                  className="mt-1 w-full text-[11px] font-bold px-2 py-1 rounded-lg bg-orange-500 text-white disabled:bg-gray-200"
                >
                  Réappliquer les effets (seuil, contour, fondu)
                </button>
              </div>
            ) : (
              <>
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
                <div className="col-span-3">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">texte</label>
                  <input
                    value={selected.text}
                    onChange={(event) => patchLayer(selected.id, { text: event.target.value })}
                    className="mt-0.5 w-full rounded-lg border border-gray-200 px-2 py-1 text-sm"
                  />
                </div>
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
              </>
            )}

            <label className="col-span-2 text-[10px] font-bold text-gray-500 uppercase">
              lien au clic
              <input
                value={selected.link ?? ""}
                onChange={(event) => patchLayer(selected.id, { link: event.target.value })}
                placeholder="/promotion ou /product/…"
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
          </div>
        ) : null}
      </div>

      {/* HISTORIQUE DES BROUILLONS */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h2 className="font-bold text-gray-900">Historique des brouillons ({drafts.length})</h2>
        <p className="text-xs text-gray-500 mt-1">
          Chaque « Enregistrer le brouillon » ajoute une version datée (10 maximum). Restaure-la pour
          la modifier, ou publie-la directement.
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {drafts.length === 0 ? (
            <p className="text-xs text-gray-400">Aucune version enregistrée pour l&apos;instant.</p>
          ) : null}
          {drafts.map((entry, index) => (
            <div
              key={`${entry.at}-${index}`}
              className="flex items-center gap-2 flex-wrap rounded-xl border border-gray-100 p-2"
            >
              <span className="text-xs font-bold text-gray-800">
                {new Date(entry.at).toLocaleString("fr-FR")}
              </span>
              <span className="text-[11px] text-gray-500">
                {(entry.scene?.layers?.length ?? 0)} calque(s) · {(entry.scene?.strips?.length ?? 0)}{" "}
                vignette(s)
              </span>
              <button
                onClick={() => {
                  setScene(entry.scene);
                  flash("Version restaurée dans l'éditeur.");
                }}
                className="ml-auto text-[11px] font-bold px-2 py-1 rounded-lg border border-gray-200 hover:bg-gray-50"
              >
                Restaurer
              </button>
              <button
                onClick={() => void save({ publishScene: entry.scene }, "Cette version est publiée.")}
                disabled={busy}
                className="text-[11px] font-bold px-2 py-1 rounded-lg bg-green-600 text-white disabled:bg-gray-200"
              >
                Publier
              </button>
              <button
                onClick={() => void save({ removeDraftAt: index }, "Version supprimée de l'historique.")}
                disabled={busy}
                className="text-[11px] font-bold text-red-600 hover:underline"
                title="Supprimer cette version"
              >
                Supprimer
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ═════════ ZONE 2 : CARTES PRODUITS & VIGNETTES ═════════ */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h2 className="font-bold text-gray-900">Cartes produits</h2>
        <p className="text-xs text-gray-500 mt-1">
          « Automatique » = produits en promotion. « Épinglés » = produits choisis ci-dessous.
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            value={scene.cardsSource ?? "auto"}
            onChange={(event) =>
              setScene((current) => ({ ...current, cardsSource: event.target.value }))
            }
            className="rounded-lg border border-gray-200 px-2 py-1 text-xs"
          >
            <option value="auto">Automatique (promotions)</option>
            <option value="manual">Produits épinglés</option>
          </select>
          <input
            value={productSearch}
            onChange={(event) => setProductSearch(event.target.value)}
            placeholder="Rechercher un produit de la plateforme…"
            className="flex-1 min-w-[200px] rounded-lg border border-gray-200 px-2 py-1 text-xs"
          />
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-600">
            <input
              type="checkbox"
              checked={scene.demoCards === true}
              onChange={(event) =>
                setScene((current) => ({ ...current, demoCards: event.target.checked }))
              }
            />
            Cartes d&apos;exemple
          </label>
        </div>

        {productSearch.trim().length >= 2 ? (
          <div className="mt-2 flex max-h-56 flex-col gap-1 overflow-auto">
            {(catalog.products ?? [])
              .filter((product) =>
                String(product.name ?? "")
                  .toLowerCase()
                  .includes(productSearch.trim().toLowerCase()),
              )
              .slice(0, 8)
              .map((product) => (
                <div
                  key={product.id}
                  className="flex items-center gap-2 rounded-lg border border-gray-100 p-1.5"
                >
                  {product.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={product.image} alt="" className="h-8 w-8 rounded object-cover" />
                  ) : null}
                  <span className="flex-1 truncate text-xs">{product.name}</span>
                  <button
                    onClick={() => {
                      setScene((current) => ({
                        ...current,
                        cardsSource: "manual",
                        cards: [
                          ...(current.cards ?? []),
                          {
                            id: `c${Date.now().toString(36)}`,
                            productId: product.id,
                            name: product.name,
                            price: Number(product.price) || 0,
                            originalPrice: Number(product.oldPrice ?? product.price) || 0,
                            image: product.image ?? null,
                            border: "#ffffff",
                          },
                        ],
                      }));
                      flash("Produit épinglé.");
                    }}
                    className="text-[11px] font-bold bg-gray-900 text-white px-2 py-1 rounded-lg"
                  >
                    Épingler
                  </button>
                </div>
              ))}
          </div>
        ) : null}

        <div className="mt-3 flex flex-col gap-2">
          {(scene.cards ?? []).length === 0 ? (
            <p className="text-xs text-gray-400">Aucun produit épinglé pour l&apos;instant.</p>
          ) : null}
          {(scene.cards ?? []).map((card, index) => (
            <div
              key={card.id}
              className="flex items-center gap-2 flex-wrap rounded-xl border border-gray-100 p-2"
            >
              <input
                type="color"
                value={card.border}
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    cards: current.cards.map((entry) =>
                      entry.id === card.id ? { ...entry, border: event.target.value } : entry,
                    ),
                  }))
                }
                className="h-7 w-9 rounded border border-gray-200"
                title="Couleur de la bordure"
              />
              {card.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={card.image} alt="" className="h-8 w-8 rounded object-cover" />
              ) : null}
              <span className="flex-1 min-w-[120px] text-xs font-bold">{card.name}</span>
              <button
                onClick={() =>
                  setScene((current) => {
                    const list = [...(current.cards ?? [])];
                    if (index > 0) [list[index - 1], list[index]] = [list[index], list[index - 1]];
                    return { ...current, cards: list };
                  })
                }
                className="text-[11px] border border-gray-200 px-1.5 rounded"
                title="Monter"
              >
                ▲
              </button>
              <button
                onClick={() =>
                  setScene((current) => {
                    const list = [...(current.cards ?? [])];
                    if (index < list.length - 1)
                      [list[index + 1], list[index]] = [list[index], list[index + 1]];
                    return { ...current, cards: list };
                  })
                }
                className="text-[11px] border border-gray-200 px-1.5 rounded"
                title="Descendre"
              >
                ▼
              </button>
              <button
                onClick={() =>
                  setScene((current) => ({
                    ...current,
                    cards: (current.cards ?? []).filter((entry) => entry.id !== card.id),
                  }))
                }
                className="text-[11px] font-bold text-red-600"
              >
                Retirer
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* VIGNETTES (petites bannières) */}

      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <div className="flex items-center justify-between">
          <button className="text-xs font-bold text-orange-700" type="button" onClick={()=>setScene(c=>({...c,strips:[...c.strips,...defaults.filter(t=>!c.strips.some(s=>s.kind===t.kind))]}))}>Ajouter les modèles manquants</button><h2 className="font-bold text-gray-900">Vignettes ({scene.strips.length})</h2>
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
            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-gray-900 text-white"
          >
            + Vignette
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-2">
          {scene.strips.map((strip) => (
            <div key={strip.id} className="flex items-center gap-2 flex-wrap rounded-xl border border-gray-100 p-2"><div className="w-full flex flex-wrap gap-2 items-center text-xs">
<select aria-label="Sélection" value={strip.kind||""} onChange={e=>patchStrip(strip.id,{kind:e.target.value})}><option value="">Lien personnalisé</option>{Object.entries(templates).map(([key,[label]])=><option key={key} value={key}>{label}</option>)}</select>
{[["enabled","Active"],["autoScroll","Défilement"],["animate","Animation"],["manual","Produits manuels"]].map(([key,label])=><label key={key}><input type="checkbox" checked={key==="manual"?!!strip.manual:strip[key]!==false} onChange={e=>patchStrip(strip.id,{[key]:e.target.checked})}/> {label}</label>)}
{["starts","ends"].map(k=><label key={k}>{k==="starts"?"Début":"Fin"} UTC <input type="datetime-local" value={strip[k]?.slice(0,16)||""} onChange={e=>patchStrip(strip.id,{[k]:e.target.value?e.target.value+":00Z":""})}/></label>)}
{strip.manual&&<label>Produits éligibles<select className="block max-w-xs rounded border p-1" multiple value={strip.productIds??[]} onChange={e=>patchStrip(strip.id,{productIds:Array.from(e.target.selectedOptions,o=>o.value)})}>{catalog.products.filter(p=>!p.isDemo).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
{[-1,1].map(direction=><button key={direction} type="button" aria-label={direction<0?"Monter":"Descendre"} onClick={()=>setScene(c=>{const strips=c.strips.slice();const i=strips.findIndex(s=>s.id===strip.id);if(strips[i+direction]){[strips[i],strips[i+direction]]=[strips[i+direction],strips[i]]}return {...c,strips}})}>{direction<0?"↑":"↓"}</button>)}
</div>
              {strip.image && usableImage(strip.image) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={strip.image} alt="" className="h-12 w-16 rounded-lg object-cover" />
              ) : (
                <span className="h-12 w-16 rounded-lg bg-gray-100 grid place-items-center text-[10px] text-gray-400">
                  pas d&apos;image
                </span>
              )}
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
                className="h-8 w-9 rounded border border-gray-200"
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
              <input
                value={strip.link ?? ""}
                placeholder="/promotion"
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.map((entry) =>
                      entry.id === strip.id ? { ...entry, link: event.target.value } : entry,
                    ),
                  }))
                }
                className="w-40 rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
              />
              <input
                value={strip.cta ?? ""}
                placeholder="Bouton (facultatif)"
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.map((entry) =>
                      entry.id === strip.id ? { ...entry, cta: event.target.value } : entry,
                    ),
                  }))
                }
                className="w-32 rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
              />
              <label className="text-[10px] font-bold text-gray-600 flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={strip.showName !== false}
                  onChange={(event) =>
                    setScene((current) => ({
                      ...current,
                      strips: current.strips.map((entry) =>
                        entry.id === strip.id
                          ? { ...entry, showName: event.target.checked }
                          : entry,
                      ),
                    }))
                  }
                />
                nom
              </label>
              <label className="text-[10px] font-bold text-gray-600 flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={strip.showCta !== false}
                  onChange={(event) =>
                    setScene((current) => ({
                      ...current,
                      strips: current.strips.map((entry) =>
                        entry.id === strip.id ? { ...entry, showCta: event.target.checked } : entry,
                      ),
                    }))
                  }
                />
                bouton
              </label>
              <input
                type="color"
                value={strip.border ?? "#ffffff"}
                onChange={(event) =>
                  setScene((current) => ({
                    ...current,
                    strips: current.strips.map((entry) =>
                      entry.id === strip.id ? { ...entry, border: event.target.value } : entry,
                    ),
                  }))
                }
                className="h-7 w-9 rounded border border-gray-200"
                title="Bordure de la vignette"
              />
              <label className="text-[11px] font-bold text-white bg-gray-900 px-2 py-1 rounded-lg cursor-pointer">
                {strip.image ? "Remplacer" : "Ajouter une image"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    /* VIGNETTE : on GARDE le fond (pas de détourage) et on
                       enregistre tout de suite — aucun bouton supplémentaire. */
                    void uploadImage({ file, stripId: strip.id, chroma: false, autoSave: true });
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
        </div>
      </div>

      {/* APERÇU DES CARTES PRODUITS (promotions) */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h2 className="font-bold text-gray-900">Cartes produits (aperçu)</h2>
        <p className="text-xs text-gray-500 mt-1">
          Dès qu&apos;un produit a un prix barré, ces cartes remplacent les vignettes dans la
          bannière. Un appui ouvre la fiche du produit.
        </p>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {[1, 2, 3].map((sample) => (
            <div key={sample} className="w-[104px] rounded-xl border border-gray-100 p-1.5">
              <div className="h-16 w-full rounded-lg bg-gray-100" />
              <p className="mt-1 text-[11px] font-extrabold text-red-600">
                {new Intl.NumberFormat("fr-FR").format(sample * 12500)} FCFA
              </p>
              <p className="text-[10px] text-gray-500 line-through">
                {new Intl.NumberFormat("fr-FR").format(sample * 18500)} FCFA
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
