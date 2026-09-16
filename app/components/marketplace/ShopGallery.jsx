"use client";

/**
 * IBXpress – « La boutique en images ».
 *
 * Les photos du lieu sont **cliquables** : un clic ouvre une visionneuse plein
 * écran (navigation précédent/suivant, Échap pour fermer). Seules les photos
 * réellement téléversées par le vendeur sont affichées.
 */

import { useCallback, useEffect, useState } from "react";

export default function ShopGallery({ photos, shopName }) {
  const list = Array.isArray(photos) ? photos.filter(Boolean) : [];
  const [openIndex, setOpenIndex] = useState(null);

  const close = useCallback(() => setOpenIndex(null), []);
  const next = useCallback(
    () => setOpenIndex((index) => (index === null ? null : (index + 1) % list.length)),
    [list.length],
  );
  const previous = useCallback(
    () => setOpenIndex((index) => (index === null ? null : (index - 1 + list.length) % list.length)),
    [list.length],
  );

  // Navigation au clavier : Échap ferme, flèches changent de photo.
  useEffect(() => {
    if (openIndex === null) return undefined;

    const onKey = (event) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") next();
      if (event.key === "ArrowLeft") previous();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, close, next, previous]);

  if (list.length === 0) return null;

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {list.map((photo, index) => (
          <button
            key={photo}
            type="button"
            onClick={() => setOpenIndex(index)}
            className="group relative overflow-hidden rounded-2xl border border-gray-100 focus:outline-none focus:ring-2 focus:ring-orange-400"
            aria-label={`Agrandir la photo ${index + 1} de ${list.length}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo}
              alt={`${shopName} – photo ${index + 1}`}
              className="w-full h-32 object-cover transition-transform duration-300 group-hover:scale-105"
              onError={(event) => {
                event.currentTarget.parentElement.style.display = "none";
              }}
            />
            <span className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <span aria-hidden="true" className="material-icons text-base">
                zoom_out_map
              </span>
            </span>
          </button>
        ))}
      </div>

      {openIndex !== null && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={close}
        >
          <button
            type="button"
            onClick={close}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
            aria-label="Fermer"
          >
            <span aria-hidden="true" className="material-icons">close</span>
          </button>

          {list.length > 1 && (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  previous();
                }}
                className="absolute left-3 w-11 h-11 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
                aria-label="Photo précédente"
              >
                <span aria-hidden="true" className="material-icons">chevron_left</span>
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  next();
                }}
                className="absolute right-3 w-11 h-11 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
                aria-label="Photo suivante"
              >
                <span aria-hidden="true" className="material-icons">chevron_right</span>
              </button>
            </>
          )}

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={list[openIndex]}
            alt={`${shopName} – photo ${openIndex + 1}`}
            className="max-h-[85vh] max-w-full object-contain rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          />

          <p className="absolute bottom-5 text-white/80 text-sm">
            {openIndex + 1} / {list.length}
          </p>
        </div>
      )}
    </>
  );
}
