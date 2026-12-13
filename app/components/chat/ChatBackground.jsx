"use client";

/**
 * IBXpress – FOND DE CONVERSATION (web).
 *
 * Motif TRÈS discret (opacité ≈ 4 %) de petits symboles commerciaux, généré
 * comme une image SVG de 180 × 180 répétée. Aucun fichier lourd, aucune
 * animation, aucun réseau : le motif est construit une fois et mis en cache par
 * le navigateur.
 *
 * Le fond reste derrière les bulles (z-index négatif) : la lisibilité des
 * messages n'est jamais affectée.
 */

const GLYPHS = ["📦", "🛍️", "🛒", "🏪", "📱", "🤝", "🚚", "🔒"];

/** Construit le motif : 4 symboles répartis, opacité très faible. */
function buildPattern(color) {
  const cells = [
    { x: 18, y: 34 },
    { x: 110, y: 62 },
    { x: 58, y: 128 },
    { x: 146, y: 152 },
  ];
  const parts = cells
    .map(
      (cell, index) =>
        `<text fill="${color}" style="filter:grayscale(1)" x="${cell.x}" y="${cell.y}" font-size="22" opacity="0.05">${GLYPHS[index % GLYPHS.length]}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180">${parts}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

const patterns = new Map();

export default function ChatBackground({ className = "", theme }) {
  const color=theme?.pattern??"#896547";
  if(!patterns.has(color))patterns.set(color,buildPattern(color));
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 bg-[#FBF7F0] ${className}`}
      style={{ backgroundColor:theme?.background, backgroundImage: patterns.get(color), backgroundRepeat: "repeat", zIndex: 0 }}
    />
  );
}
