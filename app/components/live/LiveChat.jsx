"use client";

/**
 * IBXpress – Live shopping : chat.
 *
 * Les messages sont ECRITS ET LUS via le serveur (jamais directement en base
 * depuis le navigateur) :
 *   - un spectateur non connecte ne peut pas ecrire (le formulaire est remplace
 *     par un lien de connexion) ;
 *   - limite de 1 message par seconde et filtre de mots cote serveur ;
 *   - le vendeur peut supprimer un message et bloquer son auteur.
 *
 * Le rafraichissement utilise `startPolling` : il s'arrete quand l'onglet est
 * masque et ralentit si le serveur ne repond pas (pas de martelage).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { startPolling } from "../../lib/client/polling";
import {
  blockLiveViewer,
  loadLiveMessages,
  pinLiveMessage,
  removeLiveMessage,
  sendLiveMessage,
} from "../../lib/live/client";

function mergeMessages(previous, incoming) {
  const map = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) map.set(message.id, message);
  return [...map.values()]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-120);
}

function timeLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export default function LiveChat({
  liveId,
  isSeller = false,
  isAuthenticated = true,
  liveStatus = "live",
  pushedMessage = null,
  deletedMessageId = null,
  /** Message épinglé poussé par le serveur (undefined = pas de changement). */
  pushedPinned = null,
  fallbackPolling = false,
  className = "",
  /**
   * "panel" (defaut) : carte blanche, pour le studio vendeur.
   * "overlay"        : chat en surimpression sur la video, pour la page
   *                    spectateur plein ecran (rendu type TikTok).
   */
  variant = "panel",
}) {
  const overlay = variant === "overlay";
  const [messages, setMessages] = useState([]);
  /** Message épinglé par le vendeur (un seul à la fois). */
  const [pinned, setPinned] = useState(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const listRef = useRef(null);
  const lastIdRef = useRef("");

  const refresh = useCallback(async () => {
    const result = await loadLiveMessages(liveId);
    if (!result.ok) {
      if (result.status === 503) setError(result.reason || "Chat indisponible.");
      return;
    }
    setMessages((current) => mergeMessages(current, result.data?.messages ?? []));
    setPinned(result.data?.pinned ?? null);
    setError("");
    setLoading(false);
  }, [liveId]);

  useEffect(() => {
    setLoading(true);
    // Chargement initial unique (l'historique récent).
    void refresh();
  }, [refresh]);

  /*
   * REPLI HTTP CONDITIONNEL.
   * Tant que le canal de données LiveKit fonctionne, aucun appel périodique :
   * les messages arrivent par `pushedMessage`. Si le canal échoue (déconnexion,
   * reconnexion, réseau « poor »/« lost »), on sonde toutes les 8 secondes.
   */
  useEffect(() => {
    if (!fallbackPolling) return;
    const handle = startPolling(refresh, { intervalMs: 8000 });
    return () => handle.stop();
  }, [fallbackPolling, refresh]);

  // Message pousse par LiveKit (le serveur l'a deja enregistre en base).
  useEffect(() => {
    if (!pushedMessage?.id || pushedMessage.id === lastIdRef.current) return;
    lastIdRef.current = pushedMessage.id;
    setMessages((current) => mergeMessages(current, [pushedMessage]));
  }, [pushedMessage]);

  // Suppression decidee par le vendeur, poussee en temps reel.
  useEffect(() => {
    if (!deletedMessageId) return;
    setMessages((current) => current.filter((message) => message.id !== deletedMessageId));
    setPinned((current) => (current?.id === deletedMessageId ? null : current));
  }, [deletedMessageId]);

  // Épinglage décidé par le vendeur, poussé en temps réel.
  useEffect(() => {
    setPinned(pushedPinned ?? null);
  }, [pushedPinned]);

  // Defilement automatique vers le dernier message.
  useEffect(() => {
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages]);

  const canWrite = isAuthenticated && liveStatus === "live";

  const handleSend = async (event) => {
    event.preventDefault();
    const body = input.trim();
    if (!body || sending) return;

    setSending(true);
    setError("");
    const result = await sendLiveMessage(liveId, body);
    setSending(false);

    if (!result.ok) {
      setError(result.reason || "Message non envoyé.");
      return;
    }

    if (result.data?.message) {
      setMessages((current) => mergeMessages(current, [result.data.message]));
    }
    setInput("");
  };

  const handleDelete = async (messageId) => {
    const result = await removeLiveMessage(liveId, messageId);
    if (!result.ok) {
      setError(result.reason || "Suppression impossible.");
      return;
    }
    setMessages((current) => current.filter((message) => message.id !== messageId));
  };

  const handleBlock = async (userId) => {
    const result = await blockLiveViewer(liveId, userId, "Comportement contraire aux règles");
    if (!result.ok) {
      setError(result.reason || "Blocage impossible.");
      return;
    }
    setMessages((current) => current.filter((message) => message.authorId !== userId));
  };

  /** Épingle (ou détache avec `null`) un message. Réservé au vendeur côté serveur. */
  const handlePin = async (messageId) => {
    const result = await pinLiveMessage(liveId, messageId);
    if (!result.ok) {
      setError(result.reason || "Épinglage impossible.");
      return;
    }
    setPinned(result.data?.pinned ?? null);
  };

  return (
    <section
      className={
        overlay
          ? `flex h-full min-h-0 flex-col ${className}`
          : `flex min-h-[320px] flex-col rounded-2xl border border-zinc-200 bg-white ${className}`
      }
    >
      {!overlay && (
        <header className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <span className="material-icons text-base text-orange-500">forum</span>
            Chat du live
          </h2>
          <span className="text-[11px] font-semibold text-zinc-400">
            {messages.length} message(s)
          </span>
        </header>
      )}

      {/* Annonce épinglée par le vendeur : visible par tous, au-dessus du fil. */}
      {pinned ? (
        <div
          className={
            overlay
              ? "mb-1 flex items-start gap-1 rounded-lg bg-black/45 px-1.5 py-1"
              : "border-b border-orange-100 bg-orange-50 px-3 py-2"
          }
        >
          <span className={`material-icons ${overlay ? "text-[13px] text-white" : "text-sm text-orange-500"}`}>
            push_pin
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={`font-bold ${overlay ? "text-[9px] text-white/90" : "text-[10px] text-orange-700"}`}
            >
              {pinned.authorName} · épinglé
            </p>
            <p
              className={`break-words ${overlay ? "text-[11px] text-white" : "text-[12px] text-zinc-800"}`}
            >
              {pinned.body}
            </p>
          </div>
          {isSeller ? (
            <button
              type="button"
              onClick={() => handlePin(null)}
              className={`text-[9px] font-bold underline ${
                overlay ? "text-white/85" : "text-orange-700"
              }`}
            >
              Retirer
            </button>
          ) : null}
        </div>
      ) : null}

      {/*
        DÉFILEMENT DU CHAT (surimpression).
        `justify-end` posé SUR la zone qui défile empêchait de remonter le fil :
        le navigateur collait le contenu débordant au-dessus de la zone visible,
        hors d'atteinte — le chat paraissait figé. On laisse donc la zone de
        défilement neutre, et c'est un enfant de hauteur minimale pleine qui est
        ancré en bas : court, le fil reste collé au bas ; long, il défile vraiment.
      */}
      <div
        ref={listRef}
        className={
          overlay
            ? "min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 py-1"
            : "flex-1 overflow-y-auto px-3 py-3"
        }
      >
        <div className={overlay ? "flex min-h-full flex-col justify-end gap-1" : "space-y-2"}>
        {loading && messages.length === 0 && (
          <p className={overlay ? "text-xs text-white/70" : "text-xs text-zinc-400"}>
            Chargement des messages…
          </p>
        )}

        {!loading && messages.length === 0 && (
          <p className={overlay ? "text-xs text-white/70" : "text-xs text-zinc-400"}>
            Aucun message pour le moment. Soyez le premier à saluer le vendeur.
          </p>
        )}

        {messages.map((message, index) => (
          <article
            key={message.id}
            style={
              overlay
                ? { opacity: Math.min(1, 0.45 + (index / Math.max(1, messages.length - 1)) * 0.55) }
                : undefined
            }
            className={
              overlay
                ? "max-w-full self-start px-0 py-0.5"
                : `rounded-xl px-2.5 py-2 text-sm ${
                    message.isSeller ? "bg-orange-50" : "bg-zinc-50"
                  }`
            }
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`font-bold ${
                  overlay ? "text-[10px]" : "text-[11px]"
                } ${
                  message.isSeller
                    ? overlay
                      ? "text-orange-200"
                      : "text-orange-600"
                    : overlay
                      ? "text-white/85"
                      : "text-zinc-700"
                }`}
              >
                {message.authorName}
              </span>
              {message.isSeller && (
                <span className="rounded bg-orange-500 px-1 py-0.5 text-[9px] font-bold text-white">
                  VENDEUR
                </span>
              )}
              {/* Pas d'heure sur la vidéo : elle alourdit le fil sans rien
                  apporter pendant un direct (elle reste dans le studio). */}
              {!overlay && (
                <span className="ml-auto text-[10px] text-zinc-400">
                  {timeLabel(message.createdAt)}
                </span>
              )}
            </div>
            <p
              className={`mt-0.5 break-words ${
                overlay
                  ? "text-[12px] leading-snug text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]"
                  : "text-[13px] text-zinc-800"
              }`}
            >
              {message.body}
            </p>

            {isSeller && (
              <div className="mt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handlePin(message.id)}
                  className={`text-[10px] font-semibold hover:underline ${
                    overlay ? "text-amber-200" : "text-amber-600"
                  }`}
                >
                  Épingler
                </button>
                {!message.isSeller && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleDelete(message.id)}
                      className={`text-[10px] font-semibold hover:underline ${
                        overlay ? "text-red-300" : "text-red-600"
                      }`}
                    >
                      Supprimer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBlock(message.authorId)}
                      className={`text-[10px] font-semibold hover:underline ${
                        overlay ? "text-white/60" : "text-zinc-500"
                      }`}
                    >
                      Bloquer
                    </button>
                  </>
                )}
              </div>
            )}
          </article>
        ))}
        </div>
      </div>

      <div className={overlay ? "pt-1.5" : "border-t border-zinc-100 p-2"}>
        {error ? (
          <p
            className={`mb-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
              overlay ? "bg-red-600/80 text-white" : "bg-red-50 text-red-600"
            }`}
          >
            {error}
          </p>
        ) : null}

        {!isAuthenticated ? (
          <Link
            href="/login"
            className={`flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-3 font-bold text-white hover:bg-orange-600 ${
              overlay ? "py-2 text-xs" : "py-2.5 text-sm"
            }`}
          >
            <span className="material-icons text-base">login</span>
            Connectez-vous pour écrire
          </Link>
        ) : !canWrite ? (
          <p
            className={`py-2 text-center text-xs font-semibold ${
              overlay ? "text-white/70" : "text-zinc-500"
            }`}
          >
            Le chat est fermé : ce live est terminé.
          </p>
        ) : (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={300}
              placeholder={
                overlay
                  ? "Ajouter un commentaire…"
                  : isSeller
                    ? "Parlez à vos spectateurs…"
                    : "Votre message…"
              }
              className={
                overlay
                  ? "min-w-0 flex-1 rounded-full border border-white/25 bg-black/40 px-3 py-2 text-[12px] text-white outline-none placeholder:text-white/60 focus:border-orange-300"
                  : "min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
              }
              aria-label="Message"
            />
            <button
              type="submit"
              disabled={sending || input.trim().length === 0}
              className={`rounded-xl text-white disabled:bg-zinc-300 ${
                overlay ? "px-2 py-1.5" : "px-3 py-2"
              } ${overlay ? "bg-orange-500/90" : "bg-orange-500"}`}
              aria-label="Envoyer"
            >
              <span className="material-icons text-lg">send</span>
            </button>
          </form>
        )}
      </div>
    </section>
  );
}

