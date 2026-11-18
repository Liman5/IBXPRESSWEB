"use client";

/**
 * IBXpress – Résultat d'une action, en POPUP (web).
 *
 * RÈGLE PRODUIT : le résultat d'une action (confirmation, modification,
 * annulation, suppression) s'affiche dans une fenêtre, pas dans un bandeau vert
 * en haut de page. L'utilisateur voit ce qui vient de se passer et referme.
 *
 * L'appelant fournit le ton et le texte exacts — rien n'est inventé ici.
 */

const TONES = {
  success: {
    icon: "check_circle",
    ring: "border-green-200",
    badge: "bg-green-100 text-green-700",
    button: "bg-green-600 hover:bg-green-700",
  },
  error: {
    icon: "error",
    ring: "border-red-200",
    badge: "bg-red-100 text-red-700",
    button: "bg-red-600 hover:bg-red-700",
  },
  info: {
    icon: "info",
    ring: "border-blue-200",
    badge: "bg-blue-100 text-blue-700",
    button: "bg-blue-600 hover:bg-blue-700",
  },
};

export default function ResultDialog({ open, tone = "success", title, message = "", onClose }) {
  if (!open) return null;

  const style = TONES[tone] ?? TONES.info;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border ${style.ring}`}>
        <div className="flex items-start gap-3">
          <span
            className={`material-icons text-2xl rounded-full p-1.5 ${style.badge}`}
            aria-hidden="true"
          >
            {style.icon}
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900">{title}</h3>
            {message ? <p className="mt-1 text-sm text-gray-600 whitespace-pre-line">{message}</p> : null}
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-white text-sm font-bold ${style.button}`}
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
