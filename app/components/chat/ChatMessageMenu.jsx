"use client";

/**
 * IBXpress – Chat : MENU D'ACTIONS d'un message (clic droit / appui long).
 *
 * Même règle de droits que le serveur (`app/lib/chat/permissions.ts`) :
 * seul l'AUTEUR peut modifier ou supprimer ; tout le monde peut copier,
 * répondre ou traduire. Les options interdites ne sont jamais affichées.
 */

import { useEffect, useState } from "react";

import { messageRights } from "../../lib/chat/permissions";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useViewerLanguage } from "../../lib/chat/useViewerLanguage";

export default function ChatMessageMenu({
  state,
  currentUserId,
  canSeeShop,
  onClose,
  onReply,
  onEdit,
  onDelete,
  onShopInfo,
  onTranslated,
}) {
  const [viewerLanguage] = useViewerLanguage();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!state) return undefined;
    const close = () => onClose();
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [state, onClose]);

  if (!state) return null;

  const { message, x, y, readByCounterpart } = state;
  const rights = messageRights({
    senderId: message.senderId,
    viewerId: currentUserId,
    senderRole: message.senderRole,
    deletedAt: message.deletedAt,
    type: message.type,
    readByCounterpart: readByCounterpart === true,
  });

  const copy = async () => {
    const body = message.body ?? "";
    if (!body) return;
    try {
      await navigator.clipboard.writeText(body);
      setNotice("Copié");
    } catch {
      setNotice("Copie impossible");
    }
  };

  /** Traduction à la demande : le motif réel du refus est affiché. */
  const translate = async () => {
    const body = message.body ?? "";
    if (!body || busy) return;

    setBusy(true);
    setNotice("");
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice("Connectez-vous pour traduire.");
        return;
      }

      const response = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: body, target: viewerLanguage, surface: "web" }),
      });
      const payload = await response.json().catch(() => null);
      const data = payload?.data ?? null;

      if (!data || data.status !== "ok" || !data.translation) {
        setNotice(data?.reason || "Traduction indisponible.");
        return;
      }

      onTranslated(message.id, data.translation);
      setNotice("Traduit");
    } catch {
      setNotice("Traduction indisponible.");
    } finally {
      setBusy(false);
    }
  };

  const items = [
    message.body ? { key: "copy", icon: "content_copy", label: "Copier", run: copy } : null,
    rights.canReply ? { key: "reply", icon: "reply", label: "Répondre", run: onReply } : null,
    message.body
      ? {
          key: "translate",
          icon: "translate",
          label: busy ? "Traduction…" : "Traduire",
          run: translate,
        }
      : null,
    rights.canEdit ? { key: "edit", icon: "edit", label: "Modifier", run: onEdit } : null,
    canSeeShop ? { key: "shop", icon: "storefront", label: "Infos boutique", run: onShopInfo } : null,
    rights.canDelete
      ? { key: "delete", icon: "delete", label: "Supprimer", run: onDelete, danger: true }
      : null,
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div
        className="absolute w-52 rounded-xl border border-gray-100 bg-white py-1 shadow-xl"
        style={{ left: Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 800) - 220), top: y }}
        onClick={(event) => event.stopPropagation()}
      >
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              onClose();
              void item.run();
            }}
            className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 ${
              item.danger ? "text-red-600" : "text-gray-700"
            }`}
          >
            <span className="material-icons text-base" aria-hidden="true">
              {item.icon}
            </span>
            {item.label}
          </button>
        ))}
        {notice && <p className="px-3 py-1 text-[10px] text-gray-500">{notice}</p>}
      </div>
    </div>
  );
}
