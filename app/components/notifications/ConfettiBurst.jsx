"use client";

/**
 * IBXpress – Effet CONFETTIS (web).
 *
 * Utilisé pour les notifications de félicitations (boutique approuvée…).
 * Aucune bibliothèque supplémentaire : quelques pièces colorées en CSS,
 * désactivées automatiquement si l'utilisateur a demandé « moins d'animations ».
 */

const PIECES = [
  { left: "6%", delay: "0ms", color: "#F97316", rotate: "-18deg" },
  { left: "18%", delay: "120ms", color: "#22C55E", rotate: "22deg" },
  { left: "31%", delay: "60ms", color: "#3B82F6", rotate: "8deg" },
  { left: "44%", delay: "200ms", color: "#EAB308", rotate: "-12deg" },
  { left: "57%", delay: "90ms", color: "#EC4899", rotate: "16deg" },
  { left: "69%", delay: "160ms", color: "#F97316", rotate: "-24deg" },
  { left: "82%", delay: "40ms", color: "#22C55E", rotate: "12deg" },
  { left: "92%", delay: "180ms", color: "#3B82F6", rotate: "-8deg" },
];

export default function ConfettiBurst({ className = "" }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 -top-1 h-16 overflow-hidden ${className}`}
    >
      <style>{`
        @keyframes ibx-confetti-fall {
          0%   { transform: translateY(-12px) rotate(0deg); opacity: 0; }
          20%  { opacity: 1; }
          100% { transform: translateY(56px) rotate(180deg); opacity: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ibx-confetti-piece { animation: none !important; opacity: 0.4; }
        }
      `}</style>
      {PIECES.map((piece) => (
        <span
          key={`${piece.left}-${piece.delay}`}
          className="ibx-confetti-piece absolute top-0 block h-2 w-2 rounded-[2px]"
          style={{
            left: piece.left,
            backgroundColor: piece.color,
            transform: `rotate(${piece.rotate})`,
            animation: `ibx-confetti-fall 1.6s ease-in ${piece.delay} 2`,
          }}
        />
      ))}
    </div>
  );
}
