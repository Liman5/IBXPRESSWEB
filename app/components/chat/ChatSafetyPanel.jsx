"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * IBXpress – RÈGLES DE SÉCURITÉ DE LA MESSAGERIE (web).
 *
 * Deux usages :
 *   · `variant="rules"`  : panneau ouvert par le bouton d'information du header ;
 *   · `variant="notice"` : rappel court affiché UNE SEULE FOIS au premier contact
 *     avec un vendeur (mémorisé par vendeur dans le navigateur).
 *
 * Aucune garantie absolue n'est promise : le texte décrit le mécanisme réel
 * (paiement sur la plateforme, libération après livraison, remboursement selon
 * les règles applicables).
 */

const RULES = [
  "Payez toujours directement sur IBXpress.",
  "N'envoyez jamais d'argent à un vendeur en dehors de la plateforme.",
  "Ne communiquez pas vos informations sensibles (mot de passe, code, carte).",
  "Méfiez-vous des demandes de paiement par WhatsApp, Mobile Money ou tout autre canal extérieur.",
  "Vérifiez les informations du vendeur et du produit avant d'acheter.",
  "Gardez vos échanges dans la messagerie IBXpress : ils restent liés à la transaction.",
];

const STORAGE_KEY = "ibxpress_chat_safety_seen";

/** Le vendeur a-t-il déjà été « expliqué » sur ce navigateur ? */
export function hasSeenSafetyNotice(sellerId) {
  if (typeof window === "undefined" || !sellerId) return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(String(sellerId));
  } catch {
    return true;
  }
}

/** Mémorise l'avertissement comme vu pour CE vendeur (jamais envoyé au serveur). */
export function markSafetyNoticeSeen(sellerId) {
  if (typeof window === "undefined" || !sellerId) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const base = Array.isArray(list) ? list.map(String) : [];
    const next = [...new Set([...base, String(sellerId)])];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(-200)));
  } catch {
    /* Stockage indisponible : la conversation continue normalement. */
  }
}

export default function ChatSafetyPanel({ open, variant = "rules", onClose, sellerId = null }) {
  const notice = variant === "notice";
  const [visible, setVisible] = useState(false);

  /* Rappel du premier contact : affiché une seule fois par vendeur. */
  useEffect(() => {
    if (open !== undefined) {
      setVisible(Boolean(open));
      return;
    }
    if (!sellerId || hasSeenSafetyNotice(sellerId)) return;
    setVisible(true);
  }, [open, sellerId]);

  const close = useCallback(() => {
    setVisible(false);
    if (notice && sellerId) markSafetyNoticeSeen(sellerId);
    onClose?.();
  }, [notice, sellerId, onClose]);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={notice ? "Protection de votre achat" : "Règles de sécurité IBXpress"}
    >
      <div className="w-full max-w-md max-h-[82vh] overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
          <span className="material-icons text-[20px] text-orange-500" aria-hidden="true">
            verified_user
          </span>
          <h2 className="text-sm font-extrabold text-gray-900">
            {notice ? "Protégez votre achat avec IBXpress !" : "Règles de sécurité IBXpress"}
          </h2>
        </div>

        <div className="max-h-[52vh] overflow-y-auto px-4 py-3 space-y-2">
          {notice ? (
            <p className="text-[12px] leading-relaxed text-gray-600">
              Effectuez toujours vos paiements sur notre plateforme. Les paiements effectués en
              dehors d&apos;IBXpress ne bénéficient pas de notre mécanisme de protection des
              transactions. Restez vigilant face aux demandes de paiement extérieures.
            </p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {RULES.map((rule) => (
                  <li key={rule} className="flex items-start gap-2 text-[12px] text-gray-700">
                    <span className="material-icons text-[14px] text-green-600" aria-hidden="true">
                      check_circle
                    </span>
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
              <h3 className="pt-2 text-[12px] font-extrabold text-gray-900">
                Comment votre paiement est protégé
              </h3>
              <p className="text-[12px] leading-relaxed text-gray-600">
                Lorsque vous payez sur IBXpress, les fonds sont conservés selon le mécanisme de
                transaction de la plateforme. Le vendeur reçoit son argent aux conditions de
                libération prévues, notamment après confirmation de la livraison ou à l&apos;issue
                du délai et de la procédure de résolution applicables.
              </p>
              <p className="text-[12px] leading-relaxed text-gray-600">
                Si une transaction n&apos;aboutit pas, le remboursement suit les règles applicables
                au dossier. Cette protection ne s&apos;applique qu&apos;aux paiements réalisés sur
                IBXpress.
              </p>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-4 py-3">
          <button
            type="button"
            onClick={close}
            className="rounded-lg border border-gray-200 px-3 py-2 text-[12px] font-bold text-gray-700 hover:bg-gray-50"
          >
            {notice ? "J'ai compris" : "Fermer"}
          </button>
          {notice && (
            <button
              type="button"
              onClick={close}
              className="rounded-lg bg-orange-500 px-3 py-2 text-[12px] font-extrabold text-white hover:bg-orange-600"
            >
              Continuer la discussion
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

