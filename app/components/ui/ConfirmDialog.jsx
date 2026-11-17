"use client";

/**
 * IBXpress – Boîte de confirmation MODALE (web).
 *
 * RÈGLE PRODUIT : aucune action qui CONFIRME, ANNULE ou MODIFIE une donnée ne
 * part directement au serveur. Le vendeur (comme le client) voit d'abord ce qui
 * va se passer, puis confirme explicitement.
 *
 * Aucun texte n'est inventé ici : l'appelant fournit le titre, le message et le
 * libellé exact du bouton.
 *
 * Usage :
 *   <ConfirmDialog
 *     open={…} title="Annuler la commande ?" message="…"
 *     confirmLabel="Annuler et rembourser" tone="danger"
 *     onClose={…} onConfirm={…}
 *   >{/* champs éventuels *\/}</ConfirmDialog>
 */

export default function ConfirmDialog({
  open,
  title,
  message = "",
  confirmLabel = "Confirmer",
  cancelLabel = "Revenir",
  tone = "primary",
  busy = false,
  confirmDisabled = false,
  children,
  onConfirm,
  onClose,
}) {
  if (!open) return null;

  const toneClass =
    tone === "danger" ? "bg-red-600 hover:bg-red-700" : "bg-orange-500 hover:bg-orange-600";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        /* Clic sur le fond = revenir (jamais une validation silencieuse). */
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <h3 className="text-base font-bold text-gray-900">{title}</h3>
        {message ? <p className="mt-2 text-sm text-gray-600">{message}</p> : null}
        {children ? <div className="mt-3">{children}</div> : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold hover:bg-gray-200 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={`px-4 py-2 rounded-xl text-white text-sm font-bold disabled:opacity-50 ${toneClass}`}
          >
            {busy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
