"use client";

/**
 * IBXpress – Bandeaux dynamiques d'un produit.
 *
 * REPRISE EXACTE de l'effet de la vitrine d'origine (`ProductHighlight`) :
 *   * AUCUN FOND : du texte coloré (la couleur du modèle) et un emoji ;
 *   * un seul bandeau visible, qui DEMANDE À CHANGER toutes les 2,8 s ;
 *   * transition verticale : fondu + `translateY(-6px)` sur 280 ms ;
 *   * le défilement se met en PAUSE au survol.
 *
 * Les textes et les couleurs proviennent du catalogue serveur et des choix du
 * vendeur : rien n'est inventé ici.
 */

import { useEffect, useRef, useState } from "react";

const ROTATION_MS = 2800;
const TRANSITION_MS = 280;
const DEFAULT_COLOR = "#EA580C"; // orange de marque, comme la vitrine d'origine

export default function DynamicBadges({ badges, className = "", size = "sm" }) {
  const list = Array.isArray(badges) ? badges : [];
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const pausedRef = useRef(false);

  useEffect(() => {
    if (list.length <= 1) return undefined;

    const tick = setInterval(() => {
      if (pausedRef.current) return;
      // Sortie, changement, puis entrée : même rythme que la vitrine d'origine.
      setVisible(false);
      setTimeout(() => {
        setIndex((current) => (current + 1) % list.length);
        setVisible(true);
      }, TRANSITION_MS);
    }, ROTATION_MS);

    return () => clearInterval(tick);
  }, [list.length]);

  if (list.length === 0) return null;

  const badge = list[index % list.length];

  return (
    <div
      className={`overflow-hidden ${size === "lg" ? "h-6" : "h-5"} ${className}`}
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
      title={badge.automatic ? "Bandeau activé automatiquement" : "Bandeau choisi par le vendeur"}
    >
      <p
        className={`truncate font-medium ${size === "lg" ? "text-xs" : "text-[11px]"}`}
        style={{
          color: badge.hex || DEFAULT_COLOR,
          opacity: visible ? 1 : 0,
          transform: visible ? "translateY(0)" : "translateY(-6px)",
          transition: `opacity ${TRANSITION_MS}ms ease, transform ${TRANSITION_MS}ms ease`,
        }}
      >
        {badge.emoji ? `${badge.emoji} ` : ""}
        {badge.text}
      </p>
    </div>
  );
}
