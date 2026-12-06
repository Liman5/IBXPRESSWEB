"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import ChatMessageBubble from "../chat/ChatMessageBubble";
import ChatImageLightbox from "../chat/ChatImageLightbox";
import ChatAiRobot from "../chat/ChatAiRobot";
import ChatSuggestions from "../chat/ChatSuggestions";
import { invoiceAction, openConversation } from "../../lib/chat/client";
import {
  useChatThread,
  useConversationInvoices,
} from "../../lib/chat/useChat";

/**
 * ChatModal – fenêtre flottante acheteur ↔ vendeur, À PROPOS D'UN PRODUIT.
 *
 * Les données sont PERSISTANTES (tables `conversations` / `messages`) et
 * partagées avec la page « Messages » et l'application mobile : la maquette
 * `localStorage` a disparu.
 *
 * La fenêtre se contente de RETROUVER le fil (acheteur + vendeur + produit) puis
 * d'afficher le fil via `useChatThread` — la logique d'envoi, d'images et de
 * rafraîchissement est donc identique à celle de la page complète.
 *
 * Props : open, onClose, currentUserId, sellerId (fiche vendeur), sellerName,
 *         productId, productName.
 */

export default function ChatModal({
  open,
  onClose,
  currentUserId,
  sellerId,
  sellerName,
  productId,
  productName,
  /** Variante + image choisies : le vendeur voit la carte du produit EXACT. */
  productVariantId = null,
  selectedImage = null,
  /**
   * Message PRÉ-REMPLI (ex. « Contacter le vendeur pour le prix de livraison »
   * depuis le panier). Il remplit le champ : il n'est jamais envoyé tout seul —
   * le client relit, complète, puis envoie.
   */
  initialText = "",
}) {
  const [conversationId, setConversationId] = useState(null);
  const [openError, setOpenError] = useState("");
  const [text, setText] = useState("");
  const [invoiceBusyId, setInvoiceBusyId] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState("");
  /* Visionneuse d'image dans la fenêtre (aucune navigation). */
  const [lightboxUrl, setLightboxUrl] = useState(null);

  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);

  const thread = useChatThread(open ? conversationId : null, currentUserId);
  const invoices = useConversationInvoices(open ? conversationId : null);

  /**
   * Mode dégradé : si le canal temps réel n'est pas disponible, un nouveau message
   * peut accompagner un changement d'état de facture. En direct, l'abonnement des
   * hooks s'en charge déjà — on ne fait donc rien de plus.
   */
  useEffect(() => {
    if (!open || !conversationId || thread.messages.length === 0) return;
    if (thread.live === "live") return;
    void invoices.reload();
  }, [open, conversationId, thread.messages.length, thread.live, invoices.reload]);

  /** Le client annonce son paiement : le vendeur confirmera la réception. */
  async function handleDeclare(invoiceId, options) {
    setInvoiceBusyId(invoiceId);
    setInvoiceNotice("");

    const result = await invoiceAction(invoiceId, "declare", options);
    setInvoiceBusyId(null);

    if (!result.ok) {
      setInvoiceNotice(result.error ?? "Annonce du paiement impossible.");
      return;
    }

    await invoices.reload();
    void thread.refresh();
  }

  /* Retrouve (ou crée) le fil à l'ouverture : jamais de doublon. */
  useEffect(() => {
    if (!open || !currentUserId || !sellerId) return undefined;

    let active = true;

    void (async () => {
      const opened = await openConversation({ sellerId, productId, productVariantId, selectedImage });
      if (!active) return;

      if (!opened.ok || !opened.data?.conversation?.id) {
        setOpenError(opened.error ?? "Conversation indisponible.");
        return;
      }

      setOpenError("");
      setConversationId(opened.data.conversation.id);
    })();

    return () => {
      active = false;
    };
  }, [open, currentUserId, sellerId, productId, productVariantId, selectedImage]);

  /* Défilement et focus à l'ouverture / à l'arrivée de messages. */
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }, 80);
    return () => clearTimeout(timer);
  }, [open, thread.messages.length]);

  /* Demande de livraison arrivant du panier : on pré-remplit le champ. */
  useEffect(() => {
    if (!open || typeof initialText !== "string" || initialText.length === 0) return undefined;

    const timer = setTimeout(() => {
      setText(initialText);
      inputRef.current?.focus();
    }, 0);

    return () => clearTimeout(timer);
  }, [open, initialText]);

  /* Un nouveau message peut accompagner un changement d'état de facture. */
  useEffect(() => {
    if (!open || thread.messages.length === 0) return;
    void invoices.reload();
  }, [open, thread.messages.length, invoices.reload]);

  async function handleSend(event) {
    event.preventDefault();
    const sent = await thread.send(text);
    if (sent) setText("");
  }

  if (!open) return null;

  const error = openError || thread.error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[80vh]">
        {/* En-tête */}
        <div className="flex items-center gap-3 px-4 py-3 bg-orange-500 text-white">
          <div className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center">
            <span className="material-icons text-lg" aria-hidden="true">
              storefront
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-none truncate">{sellerName}</p>
            {productName && (
              <p className="text-[11px] text-orange-100 truncate mt-0.5">À propos : {productName}</p>
            )}
          </div>
          <Link
            href="/messages"
            className="p-1 rounded-full hover:bg-white/20 transition-colors"
            title="Ouvrir tous mes messages"
          >
            <span className="material-icons text-xl" aria-hidden="true">
              open_in_full
            </span>
          </Link>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 transition-colors"
            aria-label="Fermer le chat"
          >
            <span className="material-icons text-xl" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-gray-50">
          {thread.loading && (
            <p className="text-center text-xs text-gray-400 py-6">Chargement de la conversation…</p>
          )}

          {!thread.loading && error && (
            <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              <span className="material-icons text-base" aria-hidden="true">
                error_outline
              </span>
              {error}
            </div>
          )}

          {!thread.loading && !error && thread.messages.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-gray-400">
              <span className="material-icons text-4xl" aria-hidden="true">
                chat_bubble_outline
              </span>
              <p className="text-sm">Démarrez la conversation avec le vendeur.</p>
            </div>
          )}

          {thread.messages.map((message) => (
            <ChatMessageBubble
              key={message.id}
              message={message}
              mine={message.senderId === currentUserId}
              onOpenImage={(url) => setLightboxUrl(url)}
              side="buyer"
              invoicesById={invoices.byId}
              busyInvoiceId={invoiceBusyId}
              onDeclare={handleDeclare}
            />
          ))}
          <div ref={bottomRef} />
        </div>

        {invoiceNotice.length > 0 && (
          <p className="mx-3 mb-1 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {invoiceNotice}
          </p>
        )}

        {/* Suggestions : un clic remplit le champ, rien n'est envoyé tout seul. */}
        <div className="border-t border-gray-100 bg-white">
          <ChatSuggestions
            context={{
              side: "buyer",
              productName,
              hasMessages: thread.messages.length > 0,
              hasInvoice: Object.keys(invoices.byId).length > 0,
              hasOrder: false,
            }}
            onPick={(value) => {
              setText(value);
              inputRef.current?.focus();
            }}
            disabled={thread.sending || !conversationId}
          />
        </div>

        {/* Aperçu des images avant envoi (retirables) */}
        {thread.pending.length > 0 && (
          <div className="flex gap-2 px-3 py-2 border-t border-gray-100 bg-white overflow-x-auto">
            {thread.pending.map((item, index) => (
              <div key={item.previewUrl} className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="w-16 h-16 object-cover rounded-lg border border-gray-200"
                />
                <button
                  type="button"
                  onClick={() => thread.removePending(index)}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-gray-900/80 text-white rounded-full flex items-center justify-center"
                  aria-label={`Retirer ${item.file.name}`}
                >
                  <span className="material-icons" style={{ fontSize: "13px" }} aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* IBX AI : le MÊME personnage qu'ailleurs, ici dans la fenêtre flottante. */}
        <ChatAiRobot
          text={text}
          onDraft={(value) => {
            setText(value);
            inputRef.current?.focus();
          }}
          disabled={thread.sending || !conversationId}
        />

        {/* Saisie */}
        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 px-3 py-3 border-t border-gray-100 bg-white"
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            onChange={(event) => thread.addFiles([...(event.target.files ?? [])])}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={thread.sending || thread.pending.length >= 4 || !conversationId}
            className="p-2.5 text-gray-500 hover:text-orange-500 transition-colors disabled:opacity-40"
            aria-label="Ajouter une photo ou un PDF"
            title="Ajouter une photo ou un PDF"
          >
            <span className="material-icons text-xl" aria-hidden="true">
              attach_file
            </span>
          </button>
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Écrire un message…"
            className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            maxLength={4000}
            disabled={!conversationId}
          />
          <button
            type="submit"
            disabled={
              (!text.trim() && thread.pending.length === 0) || thread.sending || !conversationId
            }
            className="p-2.5 bg-orange-500 text-white rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50"
            aria-label="Envoyer"
          >
            <span className="material-icons text-xl" aria-hidden="true">
              {thread.sending ? "hourglass_empty" : "send"}
            </span>
          </button>
        </form>

        {!currentUserId && (
          <div className="px-4 py-2 bg-yellow-50 border-t border-yellow-100 text-xs text-yellow-700 flex items-center gap-2">
            <span className="material-icons text-sm" aria-hidden="true">
              info
            </span>
            Connectez-vous pour que le vendeur puisse vous répondre.
          </div>
        )}
      </div>

      {/* Visionneuse d'image : au-dessus de la fenêtre, sans changer de page. */}
      <ChatImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
