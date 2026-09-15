"use client";

/**
 * IBXpress – Bandeaux dynamiques d'un produit (affichage).
 *
 * Reprend exactement les bandeaux calculés par le catalogue (`product.badges`) :
 * couleur, emoji, texte et animation viennent du serveur et du choix du vendeur.
 * Aucun bandeau n'est inventé côté interface.
 *
 * Les animations utilisent uniquement les classes Tailwind natives : aucune
 * librairie supplémentaire n'est nécessaire.
 */

const ANIMATION_CLASS = {
  none: "",
  pulse: "animate-pulse",
  shine: "ibx-shine",
  bounce: "animate-bounce",
  countdown: "animate-pulse",
};

export default function DynamicBadges({ badges, className = "", size = "sm" }) {
  if (!Array.isArray(badges) || badges.length === 0) return null;

  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {badges.map((badge) => (
        <span
          key={badge.presetId}
          className={`inline-flex items-center gap-1 font-bold rounded-full shadow-sm ${
            size === "lg" ? "text-xs px-3 py-1" : "text-[10px] px-2 py-0.5"
          } ${badge.colorClass} ${ANIMATION_CLASS[badge.animation] ?? ""}`}
          title={badge.automatic ? "Bandeau activé automatiquement" : "Bandeau choisi par le vendeur"}
        >
          {badge.emoji ? <span aria-hidden="true">{badge.emoji}</span> : null}
          <span className="truncate max-w-[160px]">{badge.text}</span>
        </span>
      ))}
    </div>
  );
}
