"use client";

/**
 * IBXpress – Live shopping : « Signaler ce live ».
 *
 * Le signalement part au serveur (aucune decision automatique) : il alerte
 * l'administration, qui peut couper le live depuis `/admin/lives`.
 */

import { useState } from "react";

import { reportCurrentLive } from "../../lib/live/client";

const REASONS = [
  { value: "contenu", label: "Contenu choquant / interdit" },
  { value: "arnaque", label: "Arnaque ou produit trompeur" },
  { value: "mineur", label: "Présence d'un mineur en danger" },
  { value: "autre", label: "Autre problème" },
];

export default function ReportLiveButton({ liveId, variant = "label" }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("contenu");
  const [details, setDetails] = useState("");
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);
  /** variant="icon" : bouton rond transparent, pour la surimpression du live. */
  const iconOnly = variant === "icon";

  const submit = async (event) => {
    event.preventDefault();
    setSending(true);
    const result = await reportCurrentLive(liveId, reason, details);
    setSending(false);

    if (!result.ok) {
      setStatus(result.reason || "Signalement impossible.");
      return;
    }

    setStatus("Merci. L'équipe IBXpress va vérifier ce live.");
    setDetails("");
    setTimeout(() => setOpen(false), 1500);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Signaler ce live"
        className={
          iconOnly
            ? "flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65"
            : "flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
        }
      >
        <span className={iconOnly ? "material-icons text-lg" : "material-icons text-base"}>
          flag
        </span>
        {!iconOnly && "Signaler"}
      </button>

      {open && (
        <form
          onSubmit={submit}
          className="absolute right-0 z-20 mt-2 w-72 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl"
        >
          <p className="mb-2 text-xs font-bold text-zinc-900">Signaler ce live</p>

          <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
            Motif
            <select
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-orange-400"
            >
              {REASONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="mb-2 block text-[11px] font-semibold text-zinc-500">
            Précisions (facultatif)
            <textarea
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              rows={2}
              maxLength={500}
              className="mt-1 w-full resize-none rounded-lg border border-zinc-200 px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-orange-400"
              placeholder="Expliquez en une phrase…"
            />
          </label>

          {status ? (
            <p className="mb-2 rounded-lg bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-600">
              {status}
            </p>
          ) : null}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={sending}
              className="flex-1 rounded-lg bg-red-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-zinc-300"
            >
              {sending ? "Envoi…" : "Envoyer"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-zinc-200 px-2 py-1.5 text-[11px] font-semibold text-zinc-600"
            >
              Fermer
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
