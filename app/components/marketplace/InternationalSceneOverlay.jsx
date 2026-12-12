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
  heightClass = "h-[max(46vh,320px)]",
}) {
  const [scene, setScene] = useState(null);

  useEffect(() => {
    let active = true;
    fetch("/api/international", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active)
          setScene(payload?.data?.scene ?? { layers: [], strips: [] });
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
    <div
      className={`pointer-events-none absolute inset-x-0 top-0 ${heightClass} overflow-hidden`}
    >
      {!scene.layers?.length && (
        <div className="absolute inset-x-6 top-4 flex items-center justify-between text-white">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider">
              IBXpress
            </p>
            <p className="text-2xl font-bold">International</p>
          </div>
          <svg
            viewBox="0 0 150 100"
            height="96"
            fill="none"
            stroke="white"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <circle cx="75" cy="50" r="43" />
            <ellipse cx="75" cy="50" rx="21" ry="43" />
            <path d="M32 50h86M39 26Q75 41 111 26M39 74Q75 59 111 74M75 7v86" />
            <ellipse
              transform="rotate(-24 75 50)"
              cx="75"
              cy="50"
              rx="73"
              ry="15"
              stroke="#ffce84"
            />
            <circle cx="126" cy="19" r="5" fill="#ff953e" />
          </svg>
        </div>
      )}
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

      <div className="absolute inset-x-4 bottom-[154px] z-40">
        <Campaigns scene={scene} products={products} />
      </div>
    </div>
  );
}
