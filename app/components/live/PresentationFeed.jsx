"use client";

/**
 * IBXpress – PRÉSENTATIONS PRODUIT (web).
 *
 * Flux des vidéos ENREGISTRÉES publiées par les vendeurs (`/api/live/presentations`).
 * Elles occupent la section Live quand aucun vendeur ne diffuse réellement.
 *
 * AUCUNE COPIE : la vidéo est lue depuis son URL d'origine (stockage R2).
 * `preload="none"` + affiche : aucune bande passante avant un appui sur Lecture.
 * Le badge dit « Présentation produit » — jamais « En direct ».
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

function priceLabel(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${Math.round(amount).toLocaleString("fr-FR")} FCFA` : "";
}

export default function PresentationFeed() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/live/presentations?limit=20", { cache: "no-store" });
      if (!response.ok) throw new Error("Présentations indisponibles.");
      const body = await response.json();
      setItems(Array.isArray(body?.items) ? body.items : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chargement impossible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (loading) {
    return <p className="py-10 text-center text-xs text-gray-400">Chargement des présentations…</p>;
  }

  if (items.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm font-extrabold text-gray-900">Aucune présentation pour le moment</p>
        <p className="mt-1 text-[12px] text-gray-500">
          Les vendeurs préparent leurs vidéos produit. Revenez bientôt.
        </p>
        {error ? <p className="mt-2 text-[11px] text-red-600">{error}</p> : null}
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 rounded-full border border-gray-200 px-4 py-2 text-[12px] font-bold text-gray-700 hover:bg-gray-50"
        >
          Actualiser
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-3 py-4">
      <p className="mb-3 text-[12px] font-semibold text-gray-500">
        {items.length} présentation(s) produit — vidéos enregistrées par les vendeurs
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const promo = item.oldPrice !== null && item.oldPrice > item.price;
          return (
            <article
              key={item.productId}
              className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm"
            >
              <div className="relative bg-black">
                <video
                  src={item.videoUrl}
                  poster={item.imageUrl ?? undefined}
                  controls
                  playsInline
                  preload="none"
                  autoPlay
                  muted
                  loop
                  className="h-56 w-full object-cover"
                />
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[10px] font-extrabold text-white">
                  <span className="material-icons text-[12px]" aria-hidden="true">
                    slideshow
                  </span>
                  Présentation produit
                </span>
              </div>
              <div className="space-y-1 px-3 py-3">
                <p className="truncate text-[11px] font-semibold text-gray-500">
                  {item.sellerVerified ? "✓ " : ""}
                  {item.sellerName}
                </p>
                <h3 className="line-clamp-2 text-[13px] font-extrabold text-gray-900">
                  {item.name}
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-extrabold text-red-600">
                    {priceLabel(item.price)}
                  </span>
                  {promo ? (
                    <span className="text-[11px] text-gray-400 line-through">
                      {priceLabel(item.oldPrice)}
                    </span>
                  ) : null}
                </div>
                <Link
                  href={`/marketplace/product/${item.productId}`}
                  className="mt-1 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-orange-500 px-3 py-2 text-[12px] font-extrabold text-white hover:bg-orange-600"
                >
                  Voir le produit
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
