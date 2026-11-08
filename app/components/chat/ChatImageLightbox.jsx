"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Visionneuse d'image DANS le chat (web).
 *
 * Demande produit : « appuyer sur la photo et zoomer directement dans le chat,
 * sans aller sur une autre page ». Aucune navigation : une surcouche s'ouvre
 * au-dessus du fil.
 *
 * Fonctions :
 *  - clic sur l'image ou bouton « + » → zoom × 2,5 centré ;
 *  - molette → zoom progressif ;
 *  - glisser → déplacement quand l'image est zoomée ;
 *  - Échap, clic sur le fond ou bouton « fermer » → retour au fil.
 *
 * L'URL est SIGNÉE et de courte durée : elle n'est demandée qu'aux participants.
 */
export default function ChatImageLightbox({ url, onClose }) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  /** Ferme proprement (Échap) et remet le zoom à zéro pour l'image suivante. */
  useEffect(() => {
    if (!url) return undefined;

    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [url, onClose]);

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [url]);

  const clampZoom = (value) => Math.min(5, Math.max(1, Number(value.toFixed(2))));

  const handleWheel = useCallback((event) => {
    event.preventDefault();
    setZoom((current) => clampZoom(current - event.deltaY * 0.002));
  }, []);

  if (!url) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Aperçu de l'image"
      onClick={() => {
        // Clic sur le fond = fermer ; le clic sur l'image est intercepté plus bas.
        onClose?.();
      }}
    >
      <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setZoom((current) => clampZoom(current + 0.5));
          }}
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          aria-label="Zoomer"
        >
          <span className="material-icons" aria-hidden="true">
            zoom_in
          </span>
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setZoom((current) => clampZoom(current - 0.5));
          }}
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          aria-label="Dézoomer"
        >
          <span className="material-icons" aria-hidden="true">
            zoom_out
          </span>
        </button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          aria-label="Ouvrir l'image en pleine résolution"
          title="Ouvrir en pleine résolution"
        >
          <span className="material-icons" aria-hidden="true">
            open_in_new
          </span>
        </a>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onClose?.();
          }}
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          aria-label="Fermer"
        >
          <span className="material-icons" aria-hidden="true">
            close
          </span>
        </button>
      </div>

      <div className="w-full h-full flex items-center justify-center overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt="Image de la conversation"
          onWheel={handleWheel}
          onClick={(event) => {
            event.stopPropagation();
            setZoom((current) => (current > 1 ? 1 : 2.5));
            setOffset({ x: 0, y: 0 });
          }}
          onPointerDown={(event) => {
            if (zoom <= 1) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag) return;
            setOffset({
              x: drag.ox + (event.clientX - drag.x),
              y: drag.oy + (event.clientY - drag.y),
            });
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            cursor: zoom > 1 ? "grab" : "zoom-in",
            transition: dragRef.current ? "none" : "transform 120ms ease-out",
          }}
          className="max-w-[92vw] max-h-[88vh] object-contain rounded-lg shadow-2xl"
          draggable={false}
        />
      </div>

      <p className="absolute bottom-4 inset-x-0 text-center text-[11px] text-white/70">
        Cliquez sur l&apos;image pour zoomer · molette pour ajuster · Échap pour fermer
      </p>
    </div>
  );
}
