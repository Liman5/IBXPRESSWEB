"use client";

/**
 * IBXpress – Confettis (web), sans aucune dépendance externe.
 *
 * Utilisé pour célébrer une étape franchie : colis récupéré, colis livré,
 * mission terminée. Purement décoratif (`aria-hidden`), il ne bloque aucune
 * action et disparaît de lui-même.
 */

const PIECES = Array.from({ length: 28 }, (_, index) => index);

const COLORS = ["#F97316", "#FACC15", "#22C55E", "#3B82F6", "#EC4899", "#A855F7"];

export default function ConfettiBurst({ count = 28 }) {
  const pieces = PIECES.slice(0, Math.max(6, Math.min(count, PIECES.length)));

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {pieces.map((piece) => {
        const left = (piece * 37) % 100;
        const delay = (piece % 7) * 0.09;
        const duration = 1.5 + ((piece * 13) % 9) / 10;
        const color = COLORS[piece % COLORS.length];
        const size = 6 + (piece % 3) * 3;
        return (
          <span
            key={piece}
            className="ibx-confetti"
            style={{
              left: `${left}%`,
              width: size,
              height: size * 1.6,
              backgroundColor: color,
              animationDelay: `${delay}s`,
              animationDuration: `${duration}s`,
            }}
          />
        );
      })}

      <style jsx>{`
        .ibx-confetti {
          position: absolute;
          top: -12px;
          border-radius: 2px;
          opacity: 0;
          animation-name: ibx-confetti-fall;
          animation-timing-function: cubic-bezier(0.25, 0.6, 0.35, 1);
          animation-iteration-count: 1;
          animation-fill-mode: forwards;
        }

        @keyframes ibx-confetti-fall {
          0% {
            opacity: 0;
            transform: translateY(-10px) rotate(0deg);
          }
          15% {
            opacity: 1;
          }
          100% {
            opacity: 0;
            transform: translateY(240px) rotate(420deg);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .ibx-confetti {
            animation: none;
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
