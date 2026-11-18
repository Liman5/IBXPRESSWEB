"use client";

/**
 * IBXpress – POPUP de réussite (web) avec confettis.
 *
 * RÈGLE PRODUIT : franchir une étape (colis récupéré, colis livré, mission
 * terminée) mérite une confirmation VISIBLE et joyeuse, pas une ligne de texte
 * discrète. Ce composant est réservé aux succès ; les erreurs utilisent
 * `ResultDialog`.
 */

import ConfettiBurst from "./ConfettiBurst";

export default function CelebrationDialog({
  open,
  title,
  message = "",
  detail = "",
  confetti = true,
  onClose,
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      {confetti && <ConfettiBurst />}

      <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-green-200 text-center">
        <div className="mx-auto w-14 h-14 rounded-full bg-green-100 flex items-center justify-center">
          <span className="material-icons text-3xl text-green-600" aria-hidden="true">
            check_circle
          </span>
        </div>

        <h3 className="mt-3 text-lg font-extrabold text-gray-900">{title}</h3>
        {message ? <p className="mt-1 text-sm text-gray-600 whitespace-pre-line">{message}</p> : null}
        {detail ? <p className="mt-2 text-xs text-gray-500">{detail}</p> : null}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full px-4 py-2.5 rounded-xl bg-green-600 text-white text-sm font-bold hover:bg-green-700"
        >
          Continuer
        </button>
      </div>
    </div>
  );
}
