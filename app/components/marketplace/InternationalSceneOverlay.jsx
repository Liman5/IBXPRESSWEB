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
import Campaigns from "./Campaigns";
import Link from "next/link";

export default function InternationalSceneOverlay({
  products = [],
  heightClass = "aspect-[1.61] w-full max-w-4xl",
}) {
  const [scene, setScene] = useState(null);
  const [gradient, setGradient] = useState(["#6854CB", "#9A83EE", "#EEE8FC"]);

  useEffect(() => {
    let active = true;
    fetch("/api/international", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active) {
          setScene(payload?.data?.scene ?? { layers: [], strips: [] });
          const colors = payload?.data?.gradient;
          if (Array.isArray(colors) && colors.length === 3 && colors.every((color) => /^#[a-f0-9]{6}$/i.test(color))) setGradient(colors);
        }
      })
      .catch(() => {
        if (active) setScene({ layers: [], strips: [] });
      });
    return () => {
      active = false;
    };
  }, []);

  if (!scene) return null;
  return (
    <div style={{ background: "linear-gradient(155deg," + gradient.join(",") + ")" }}>
    {scene.layers?.length > 0 && <div className={`relative mx-auto overflow-hidden ${heightClass}`}>
      {[...(scene.layers || [])]
        .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
        .map((layer) => {
          const box = {
            position: "absolute",
            left: `${layer.x ?? 0}%`,
            top: `${layer.y ?? 0}%`,
            width: `${layer.w ?? 40}%`,
            /* Sans hauteur, une image absolue mesure 0 px : invisible. */
            ...(layer.type === "image"
              ? { height: `${layer.w ?? 40}%` }
              : null),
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
                    filter: layer.shadow
                      ? "drop-shadow(0 10px 18px rgba(0,0,0,0.28))"
                      : "none",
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
                    textShadow: layer.shadow
                      ? "0 4px 10px rgba(0,0,0,0.25)"
                      : "none",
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

    </div>}
    <div className="mx-auto max-w-4xl px-2 pb-2">
      <Campaigns scene={scene} products={products} />
    </div>
    </div>
  );
}
