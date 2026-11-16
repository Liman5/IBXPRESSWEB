"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * IBXpress – COMPOSITION D'UN MÉDIA AVANT ENVOI (web).
 *
 * Demande produit : on ne doit plus envoyer une photo « telle quelle » sans
 * pouvoir la CADRER ni écrire un COMMENTAIRE. Cette fenêtre s'ouvre dès qu'une
 * image/vidéo est choisie :
 *   · aperçu réel du média ;
 *   · recadrage par zoom + déplacement, avec choix du format (carré, 4:3, original) ;
 *   · commentaire libre, envoyé comme texte du message ;
 *   · les vidéos et PDF ne sont pas recadrés (mais acceptent le commentaire).
 *
 * Aucune retouche n'est faite si l'utilisateur ne touche à rien : le fichier
 * d'origine part alors octet pour octet.
 */

const VIEWPORT = {
  "1:1": { width: 260, height: 260 },
  "4:3": { width: 300, height: 225 },
};

function formatSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} o`;
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} Ko`;
  return `${(value / (1024 * 1024)).toFixed(1)} Mo`;
}

/** Recadrage réel via canvas : renvoie un nouveau File (JPEG). */
async function cropToFile(file, { ratio, zoom, offset }) {
  const box = VIEWPORT[ratio];
  if (!box) return file;

  const bitmap = await createImageBitmap(file);
  const cover = Math.max(box.width / bitmap.width, box.height / bitmap.height);
  const scale = cover * zoom;

  const centreX = box.width / 2 + offset.x;
  const centreY = box.height / 2 + offset.y;

  const sourceWidth = box.width / scale;
  const sourceHeight = box.height / scale;
  const sourceX = (centreX - box.width / 2) / scale + bitmap.width / 2 - sourceWidth / 2;
  const sourceY = (centreY - box.height / 2) / scale + bitmap.height / 2 - sourceHeight / 2;

  const outWidth = Math.min(1280, Math.max(320, Math.round(sourceWidth)));
  const outHeight = Math.round(outWidth * (box.height / box.width));

  const canvas = document.createElement("canvas");
  canvas.width = outWidth;
  canvas.height = outHeight;
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, outWidth, outHeight);
  bitmap.close?.();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) return file;

  const name = file.name.replace(/\.[a-z0-9]+$/i, "") || "photo";
  return new File([blob], `${name}-cadre.jpg`, { type: "image/jpeg" });
}

export default function ChatMediaComposer({ open, files = [], onCancel, onConfirm }) {
  const [caption, setCaption] = useState("");
  const [ratio, setRatio] = useState("original");
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const dragRef = useRef(null);

  const first = files[0] ?? null;
  const isImage = Boolean(first && String(first.type ?? "").startsWith("image/"));
  const isVideo = Boolean(first && String(first.type ?? "").startsWith("video/"));
  const previewUrl = useMemo(() => (first ? URL.createObjectURL(first) : null), [first]);

  useEffect(() => {
    if (!open) return undefined;
    setCaption("");
    setRatio("original");
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [open, previewUrl]);

  if (!open || !first) return null;

  const box = VIEWPORT[ratio] ?? { width: 260, height: 260 };
  const cropped = isImage && ratio !== "original";

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      const output = [];
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const usable = index === 0 && cropped;
        output.push(usable ? await cropToFile(file, { ratio, zoom, offset }) : file);
      }
      onConfirm?.({ files: output, caption: caption.trim() });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
          <p className="text-sm font-bold text-gray-800">Aperçu avant envoi</p>
          <button
            type="button"
            onClick={onCancel}
            className="text-gray-400 hover:text-gray-700"
            aria-label="Fermer"
          >
            <span className="material-icons text-xl">close</span>
          </button>
        </div>

        <div className="px-4 pt-3">
          <div
            className="relative mx-auto overflow-hidden rounded-xl bg-gray-100"
            style={{ width: box.width, height: box.height }}
            onPointerDown={(event) => {
              if (!isImage || ratio === "original") return;
              dragRef.current = { startX: event.clientX, startY: event.clientY, ...offset };
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!dragRef.current) return;
              setOffset({
                x: dragRef.current.x + (event.clientX - dragRef.current.startX),
                y: dragRef.current.y + (event.clientY - dragRef.current.startY),
              });
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
          >
            {isVideo ? (
              <video
                src={previewUrl}
                controls
                playsInline
                onPlay={(event) => {
                  document.querySelectorAll("video").forEach((video) => {
                    if (video !== event.currentTarget) video.pause();
                  });
                }}
                className="h-full w-full object-contain"
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewUrl}
                alt="Aperçu du média"
                draggable={false}
                className="pointer-events-none absolute left-1/2 top-1/2 select-none"
                style={{
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                  maxWidth: ratio === "original" ? "100%" : "none",
                  maxHeight: ratio === "original" ? "100%" : "none",
                  objectFit: "contain",
                }}
              />
            )}
          </div>

          {isImage ? (
            <div className="mt-3 space-y-2">
              <div className="flex items-center gap-2">
                {[
                  { key: "original", label: "Original" },
                  { key: "1:1", label: "Carré" },
                  { key: "4:3", label: "4:3" },
                ].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => {
                      setRatio(option.key);
                      setOffset({ x: 0, y: 0 });
                    }}
                    className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                      ratio === option.key
                        ? "border-orange-500 bg-orange-50 text-orange-700"
                        : "border-gray-200 text-gray-600 hover:border-orange-300"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {ratio !== "original" ? (
                <label className="flex items-center gap-2 text-[11px] text-gray-600">
                  Zoom
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.1"
                    value={zoom}
                    onChange={(event) => setZoom(Number(event.target.value))}
                    className="flex-1 accent-orange-500"
                  />
                  <span className="w-8 tabular-nums text-right">{zoom.toFixed(1)}×</span>
                </label>
              ) : null}
            </div>
          ) : null}

          <label className="mt-3 block text-[11px] font-semibold text-gray-600">
            Commentaire (facultatif)
            <textarea
              value={caption}
              onChange={(event) => setCaption(event.target.value.slice(0, 2000))}
              rows={2}
              placeholder="Ajouter un mot sur ce média…"
              className="mt-1 w-full resize-none rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none focus:border-orange-400"
            />
          </label>
          <p className="mt-1 text-[10px] text-gray-400">
            {first.name} · {formatSize(first.size)}
            {files.length > 1 ? ` · +${files.length - 1} autre(s)` : ""}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy}
            className="rounded-full bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-60"
          >
            {busy ? "Préparation…" : "Envoyer"}
          </button>
        </div>
      </div>
    </div>
  );
}
