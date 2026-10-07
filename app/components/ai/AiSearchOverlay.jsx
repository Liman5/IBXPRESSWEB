"use client";

/**
 * IBXpress – RECHERCHE IA : la fenêtre qui montre RÉELLEMENT la recherche.
 *
 * CE QU'ELLE FAIT
 *   * une recherche par TEXTE (une phrase passe par l'IA, des mots-clés non : cela
 *     évite un appel payant inutile) ;
 *   * une recherche par PHOTO (l'IA regarde l'image) ;
 *   * pendant l'analyse : les étapes réelles s'affichent, avec la demande visible ;
 *   * à la fin : les produits du CATALOGUE RÉEL ;
 *   * si rien ne correspond : on le dit franchement, et on propose des produits
 *     similaires ou d'autres produits — jamais une liste inventée.
 *
 * L'image envoyée pour analyse n'est JAMAIS enregistrée.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../lib/AuthContext";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";
import { looksLikeNaturalLanguageQuery, searchPhaseAt } from "../../lib/ai/searchAssist";
import { AiStatusDot, useAiStatus } from "./AiStatusPill";

/** Côté le plus grand de la photo APRES réduction (payload léger, analyse rapide). */
const MAX_SIDE = 1024;
const JPEG_QUALITY = 0.85;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Durée minimale de l'écran de recherche : une animation ne doit pas « clignoter ». */
const MIN_BUSY_MS = 900;

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Cette image n'a pas pu être ouverte."));
    image.src = src;
  });
}

async function prepareImage(file) {
  const dataUrl = await readAsDataUrl(file);
  const image = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, width, height);

  const shrunk = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  return { previewUrl: shrunk, mimeType: "image/jpeg", dataBase64: shrunk.split(",")[1] || "" };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Carte produit compacte : mêmes informations que le catalogue, rien de plus. */
function ProductTile({ product, money, onPick, compact = false }) {
  return (
    <Link
      href={`/marketplace/product/${product.id}`}
      onClick={() => onPick?.()}
      className="group rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md hover:-translate-y-0.5 transition-all"
    >
      <span className="block aspect-square bg-gray-50 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={product.imageUrl || "https://placehold.co/300x300/f3f4f6/9ca3af?text=IBXpress"}
          alt={product.name}
          loading="lazy"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
        />
      </span>
      <span className="block p-2">
        <span
          className={`block font-semibold text-gray-900 line-clamp-2 ${
            compact ? "text-[10px]" : "text-[11px]"
          }`}
        >
          {product.name}
        </span>
        <span className="block mt-1 text-xs font-extrabold text-gray-900">
          {money(product.price, product.currency)}
        </span>
        {product.shopName && (
          <span className="block text-[10px] text-gray-400 truncate">{product.shopName}</span>
        )}
      </span>
    </Link>
  );
}

export default function AiSearchOverlay({ open, initialQuery = "", focus = "text", onClose }) {
  const { user } = useAuth() || {};
  const { status } = useAiStatus();
  const { money } = useDisplayCurrency();

  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  /** La demande RÉELLEMENT lancée : c'est elle qu'on réaffiche avec les résultats. */
  const [searched, setSearched] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [fallback, setFallback] = useState([]);

  const fileRef = useRef(null);
  const inputRef = useRef(null);

  /** Lance la recherche : mots-clés (sans IA, gratuit) ou phrase (IA), ou photo. */
  async function run({ query: rawQuery, image = null }) {
    const text = String(rawQuery ?? "").trim();
    if (!image && text.length === 0) return;

    const startedAt = Date.now();
    setBusy(true);
    setError("");
    setResult(null);
    setFallback([]);
    setSearched(text);

    try {
      const token = await getAccessToken();
      const headers = {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      let data = null;
      let failure = "";
      let response;

      if (image) {
        response = await fetch("/api/ai/search", {
          method: "POST",
          headers,
          body: JSON.stringify({
            surface: "web",
            image: { mimeType: image.mimeType, dataBase64: image.dataBase64 },
          }),
        });
      } else if (looksLikeNaturalLanguageQuery(text)) {
        response = await fetch("/api/ai/search", {
          method: "POST",
          headers,
          body: JSON.stringify({ query: text, surface: "web" }),
        });
      } else {
        // Mots-clés : la recherche du catalogue suffit — aucun appel payant.
        response = await fetch(`/api/products/search?q=${encodeURIComponent(text)}&limit=24`);
      }

      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        failure = payload?.error || `Recherche impossible (code ${response.status}).`;
      } else {
        data = payload.data;
      }

      if (failure) {
        setError(failure);
        return;
      }

      const products = Array.isArray(data?.products) ? data.products : [];
      setResult({ ...data, products });

      // Rien trouvé : on propose AUTRE CHOSE plutôt qu'une page vide.
      if (products.length === 0) {
        const more = await fetch("/api/products/search?limit=8&sort=recent");
        const morePayload = await more.json().catch(() => null);
        setFallback(Array.isArray(morePayload?.data?.products) ? morePayload.data.products : []);
      }
    } catch {
      setError("Réseau indisponible : la recherche n'a pas pu aboutir.");
    } finally {
      const remaining = MIN_BUSY_MS - (Date.now() - startedAt);
      if (remaining > 0) await delay(remaining);
      setBusy(false);
    }
  }

  /* Ouverture : on remet tout à zéro, puis on part de la demande fournie. */
  useEffect(() => {
    if (!open) return undefined;

    setQuery(initialQuery || "");
    setPreview(null);
    setError("");
    setResult(null);
    setFallback([]);
    setSearched("");
    setElapsed(0);
    setBusy(false);

    if (focus === "photo") {
      fileRef.current?.click();
    } else if ((initialQuery || "").trim().length > 0) {
      void run({ query: initialQuery });
    } else {
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }

    return undefined;
    // La recherche ne doit partir qu'à l'OUVERTURE (ou si la demande change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery, focus]);

  /* Échap ferme la fenêtre. */
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  /* Compteur de temps : pilote l'étape affichée pendant la recherche. */
  useEffect(() => {
    if (!busy) return undefined;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Date.now() - started), 200);
    return () => clearInterval(timer);
  }, [busy]);

  function onSubmit(event) {
    event.preventDefault();
    const value = query.trim();
    if (value.length === 0) return;
    void run({ query: value });
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Choisissez une photo (JPEG, PNG ou WebP).");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Photo trop volumineuse (15 Mo maximum).");
      return;
    }

    setError("");
    try {
      const prepared = await prepareImage(file);
      setPreview(prepared);
      await run({ query: "", image: prepared });
    } catch (readError) {
      setError(readError?.message || "Cette photo n'a pas pu être préparée.");
    }
  }

  if (!open) return null;

  const products = Array.isArray(result?.products) ? result.products : [];
  const aiUsed = result?.ai?.used === true;
  const modeReason = typeof result?.modeReason === "string" ? result.modeReason : "";
  const resultReason = typeof result?.reason === "string" ? result.reason : "";
  const phase = searchPhaseAt(elapsed);
  const catalogueHref = searched
    ? `/dashboard?q=${encodeURIComponent(searched)}`
    : "/dashboard";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-0 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche IBXpress"
        className="w-full sm:max-w-3xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* En-tête */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
          <span className="flex items-center justify-center w-10 h-10 rounded-2xl bg-orange-50 text-orange-500">
            <span className="ai-star material-icons" aria-hidden="true">auto_awesome</span>
          </span>
          <div className="min-w-0">
            <h2 className="font-extrabold text-gray-900 leading-tight">Recherche IBXpress</h2>
            <p className="text-[11px] text-gray-500 leading-tight">
              Décrivez ce que vous cherchez, ou envoyez une photo. Les résultats viennent du catalogue réel.
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <AiStatusDot status={status} task="search" />
            <button
              type="button"
              onClick={() => onClose?.()}
              className="p-2 rounded-xl hover:bg-gray-100 transition-colors"
              aria-label="Fermer"
            >
              <span className="material-icons text-gray-500">close</span>
            </button>
          </div>
        </div>

        {/* Barre de recherche */}
        <div className="px-5 pt-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onFile}
            className="hidden"
          />
          <form onSubmit={onSubmit} className="flex items-center gap-2">
            <div className="flex flex-1 items-center bg-gray-50 border-2 border-gray-200 rounded-xl focus-within:border-orange-400 transition-colors overflow-hidden">
              <span className="material-icons text-gray-400 ml-3 text-xl" aria-hidden="true">search</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ex. : chaussures noires homme moins de 30 000"
                className="flex-1 bg-transparent px-3 py-2.5 text-sm text-gray-800 placeholder-gray-400 outline-none min-w-0"
              />
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="p-2.5 rounded-xl border border-gray-200 text-gray-600 hover:text-orange-500 hover:border-orange-300 transition-colors disabled:opacity-50"
              title="Chercher avec une photo"
              aria-label="Chercher avec une photo"
            >
              <span className="material-icons" aria-hidden="true">photo_camera</span>
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600 transition-colors disabled:opacity-50"
            >
              Chercher
            </button>
          </form>

          {!busy && !result && !error && (
            <p className="mt-2 text-[11px] text-gray-500">
              Tapez votre recherche ci-dessus, ou utilisez la photo. Les résultats viennent
              toujours du catalogue IBXpress — rien n&apos;est inventé.
            </p>
          )}
        </div>

        {/* Corps : recherche en cours, ou résultats */}
        <div className="p-5 overflow-y-auto">
          {busy && (
            <div className="rounded-2xl border border-orange-100 bg-orange-50/60 p-5 text-center">
              {preview ? (
                <div className="relative mx-auto max-w-xs rounded-2xl overflow-hidden border border-orange-100 bg-white ai-glass">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview.previewUrl} alt="Photo analysée" className="w-full h-40 object-contain" />
                  <span className="ai-shimmer" aria-hidden="true" />
                </div>
              ) : (
                <span className="ai-star material-icons text-orange-500" style={{ fontSize: "34px" }} aria-hidden="true">
                  auto_awesome
                </span>
              )}

              <p className="mt-3 text-sm font-bold text-gray-800">
                {preview ? "L'IA observe votre photo…" : `Recherche : « ${searched} »`}
              </p>
              <p className="mt-1 text-xs text-gray-600">{phase}</p>
              <div className="ai-search-track mt-4 mx-auto max-w-xs" aria-hidden="true" />
            </div>
          )}

          {!busy && error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
          )}

          {!busy && result && (
            <div className="ai-search-results">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-gray-900 text-sm">
                  {products.length > 0 ? `${products.length} résultat(s)` : "Aucun résultat"}
                  {searched ? ` pour « ${searched} »` : preview ? " pour cette photo" : ""}
                </h3>
                <span className="text-[10px] text-gray-400">
                  {result.searchMode === "vectors" ? "similarité" : "mots-clés"}
                </span>
              </div>

              {products.length === 0 && (
                <p className="mt-2 text-sm text-gray-600">
                  {resultReason ||
                    "Aucun produit du catalogue IBXpress ne correspond exactement à votre recherche."}
                </p>
              )}

              {products.length > 0 && (
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {products.map((product) => (
                    <ProductTile key={product.id} product={product} money={money} onPick={onClose} />
                  ))}
                </div>
              )}

              {products.length > 0 && (
                <div className="mt-4">
                  <Link
                    href={catalogueHref}
                    onClick={() => onClose?.()}
                    className="text-xs font-bold text-orange-600 hover:text-orange-700"
                  >
                    Voir tous les résultats dans le catalogue →
                  </Link>
                </div>
              )}

              {/* Ce que l'IA a réellement fait : jamais présenté comme magique. */}
              <p className="mt-3 text-[11px] text-gray-500">
                {aiUsed ? `Analyse par IA${result?.ai?.provider ? ` (${result.ai.provider})` : ""}. ` : ""}
                {modeReason}
              </p>

              {products.length === 0 && fallback.length > 0 && (
                <div className="mt-5 border-t border-gray-100 pt-4">
                  <h4 className="font-bold text-gray-800 text-sm">Vous aimerez peut-être</h4>
                  <p className="text-[11px] text-gray-500">
                    D&apos;autres produits du catalogue IBXpress — jamais une réponse inventée.
                  </p>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {fallback.map((product) => (
                      <ProductTile key={product.id} product={product} money={money} onPick={onClose} compact />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}




