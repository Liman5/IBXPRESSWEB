"use client";

/**
 * IBXpress – SCÈNE de la page INTERNATIONALE (rendu WEB).
 *
 * Affiche EXACTEMENT la scène publiée dans le studio : stickers, textes et
 * boutons posés dans le dégradé, positions en POURCENTAGE (donc identiques au
 * rendu mobile).
 *
 * `pointer-events: none` sur le calque : seuls les éléments qui portent un lien
 * capturent la souris — le reste laisse passer (défilement, clics de la page).
 */

import { useEffect, useState } from "react";
import Link from "next/link";

const EMPTY = { layers: [], strips: [] };

export default function InternationalSceneOverlay({ heightClass = "h-[33vh]" }) {
  const [scene, setScene] = useState(EMPTY);

  useEffect(() => {
    let active = true;
    fetch("/api/international", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active && payload?.data?.scene) setScene(payload.data.scene);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (!Array.isArray(scene.layers) || scene.layers.length === 0) return null;

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 top-0 ${heightClass} overflow-hidden`}
      aria-hidden="true"
    >
      {[...scene.layers]
        .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
        .map((layer) => {
          const box = {
            position: "absolute",
            left: `${layer.x ?? 0}%`,
            top: `${layer.y ?? 0}%`,
            width: `${layer.w ?? 40}%`,
            transform: `rotate(${layer.rot ?? 0}deg)`,
            opacity: layer.opacity ?? 1,
            zIndex: layer.z ?? 1,
          };

          const content = (
            <>
              {layer.type === "image" && layer.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={layer.image}
                  alt=""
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
                    fontSize: `${layer.size ?? 18}px`,
                    fontWeight: layer.weight ?? 800,
                    color: layer.color ?? "#111827",
                    textAlign: layer.align ?? "left",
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
                    background: layer.bg ?? "#f97316",
                    color: "#fff",
                    fontSize: `${layer.size ?? 12}px`,
                    fontWeight: 800,
                    borderRadius: 999,
                    padding: "7px 14px",
                  }}
                >
                  {layer.text}
                </span>
              ) : null}
            </>
          );

          return layer.link ? (
            <div key={layer.id} style={box} className="pointer-events-auto">
              <Link href={layer.link} className="block">
                {content}
              </Link>
            </div>
          ) : (
            <div key={layer.id} style={box}>
              {content}
            </div>
          );
        })}
    </div>
  );
}
