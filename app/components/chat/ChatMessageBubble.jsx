"use client";

import { useRef, useState } from "react";

import { languageBadge, shouldOfferTranslation } from "../../lib/chat/languageHint";
import { useViewerLanguage } from "../../lib/chat/useViewerLanguage";
import { getAccessToken } from "../../lib/delivery/clientApi";
import ChatAttachmentImage from "./ChatAttachmentImage";
import ChatAvatar from "./ChatAvatar";
import InvoiceCard from "./InvoiceCard";

/** Distance (px) à franchir pour déclencher « Répondre » au glisser. */
const SWIPE_REPLY_PX = 64;

/**
 * Bulle de message du chat marketplace.
 *
 * Un seul composant pour les deux interfaces (fenêtre flottante, page
 * « Messages » et onglet vendeur) : la distinction acheteur / vendeur vient de
 * `mine`, jamais d'une couleur devinée. Les DEUX côtés profitent donc des mêmes
 * fonctions, y compris la traduction ci-dessous.
 *
 * TRADUCTION À LA DEMANDE, INTÉGRÉE AU MESSAGE
 *   Sur un message reçu dont la langue paraît différente, une micro-mention
 *   « Traduire » apparaît DANS la bulle. Un clic traduit ce message-là, et le
 *   texte traduit s'affiche dans la bulle avec un retour immédiat à l'original.
 *   Rien n'est envoyé automatiquement : le coût reste maîtrisé. Si l'IA refuse
 *   (aucun fournisseur, budget, fonction coupée), le MOTIF est affiché — jamais un
 *   texte inventé.
 *
 * Types gérés : texte, image, facture, message système, référence de commande.
 * Une facture affiche son ÉTAT COURANT (`invoicesById`, relu en base) et ses
 * actions — annoncer un paiement côté client, confirmer la réception côté
 * vendeur. Aucun prestataire de paiement n'est appelé.
 */

export default function ChatMessageBubble({
  message,
  mine,
  /** true = l'interlocuteur a lu ce message (deux coches). */
  read = false,
  delivered = false,
  /** Traduction demandée depuis le menu (null = aucune). */
  translatedText = null,
  /** Clic droit / appui long : ouvre le menu d'actions. */
  onContextMenu,
  /** Glisser le message (vers la droite s'il est reçu, la gauche s'il est
   *  envoyé) : répondre à ce message. */
  onSwipeReply,
  /** Photo de l'auteur : affichée à gauche des VOCAUX reçus. */
  authorAvatarUrl = null,
  authorName = null,
  onOpenImage,
  /** Côté de la personne qui consulte : décide des actions possibles. */
  side = "buyer",
  /** État courant des factures du fil, indexé par identifiant. */
  invoicesById = {},
  /** Facture en cours de traitement (boutons désactivés). */
  busyInvoiceId = null,
  onDeclare,
  onConfirm,
  onCancel,
}) {
  const attachments = message.metadata?.attachments ?? [];
  /** Carte produit : ajoutée par le serveur à l'ouverture du fil depuis une fiche. */
  const productCard = message.metadata?.productCard ?? null;
  /** Carte de commande : lignes figées (image choisie, variante, quantité). */
  const orderRef = message.metadata?.order ?? {};
  const messageInvoice = message.metadata?.invoice ?? null;
  // L'état vivant prime sur ce que le message portait à sa création.
  const invoice =
    messageInvoice?.invoice_id && invoicesById[messageInvoice.invoice_id]
      ? invoicesById[messageInvoice.invoice_id]
      : messageInvoice;
  const isSystem = message.type === "system" || message.senderRole === "system";
  const hour = new Date(message.createdAt).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  /*
   * La langue du lecteur est PARTAGÉE (préférence unique du chat) : la même
   * préférence pilote donc les deux côtés, sans réglage à refaire par message.
   */
  const [viewerLanguage] = useViewerLanguage();
  const [translated, setTranslated] = useState(null);
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationReason, setTranslationReason] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);

  const body = typeof message.body === "string" ? message.body : "";
  // La mention n'apparaît que sur un message REÇU dont la langue diffère vraiment.
  const canOffer = !mine && message.type !== "order_reference" && shouldOfferTranslation(body, viewerLanguage);
  const showTranslation = Boolean(translated) && !showOriginal;

  async function translate() {
    if (translationBusy) return;
    setTranslationBusy(true);
    setTranslationReason("");
    try {
      const token = await getAccessToken();
      if (!token) {
        setTranslationReason("Connectez-vous pour traduire.");
        return;
      }

      const response = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: body, target: viewerLanguage, surface: "web" }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setTranslationReason(payload?.error || "Traduction indisponible.");
        return;
      }

      const data = payload.data ?? {};
      const text = typeof data.translation === "string" ? data.translation.trim() : "";

      if (data.status !== "ok" || text.length === 0) {
        // L'IA a REFUSÉ : on affiche le motif exact, jamais un texte inventé.
        setTranslationReason(data.reason || "Aucune traduction n'a pu être produite.");
        return;
      }

      setTranslated(text);
      setShowOriginal(false);
      // Le texte était déjà dans la langue voulue : autant le dire simplement.
      if (data.identicalToSource === true) setTranslationReason("Déjà en " + languageBadge(viewerLanguage) + ".");
    } catch {
      setTranslationReason("Serveur injoignable.");
    } finally {
      setTranslationBusy(false);
    }
  }

  // Événement système : centré, discret, sans bulle.
  if (isSystem) {
    return (
      <div className="flex justify-center">
        <p className="text-[11px] text-gray-500 bg-gray-100 rounded-full px-3 py-1">
          {message.body ?? "Événement"}
        </p>
      </div>
    );
  }

  const deleted = Boolean(message.deletedAt);
  const replyTo = message.metadata?.replyTo ?? null;
  /** Vocal seul : la bulle EST le lecteur (forme arrondie, sans cadre). */
  const audioOnly = message.type === "audio" && attachments.length === 1 && !deleted;
  /**
   * MÉDIA SEUL (photo, vidéo, PDF, sans légende) : aucune bulle autour.
   * Le fond orange/blanc derrière une image donnait un cadre disgracieux — le
   * média s'affiche désormais « à nu », simplement arrondi.
   */
  const mediaOnly =
    !deleted &&
    attachments.length > 0 &&
    !audioOnly &&
    String(message.body ?? "").trim().length === 0 &&
    !messageInvoice?.invoice_id &&
    message.type !== "order_reference";

  /*
   * GLISSER POUR RÉPONDRE (parité avec le mobile, à la souris) :
   *   message reçu  → vers la DROITE ;
   *   mon message   → vers la GAUCHE.
   * Seul le mouvement HORIZONTAL est intercepté : le défilement du fil reste
   * intact, et aucun clic n'est volé (seuil + remise à zéro au relâchement).
   */
  const dragRef = useRef({ x: 0, active: false, moved: false });
  const [dragX, setDragX] = useState(0);

  function clampedDrag(delta) {
    const value = mine ? Math.min(0, delta) : Math.max(0, delta);
    return Math.max(-96, Math.min(96, value));
  }

  function handlePointerDown(event) {
    if (deleted || !onSwipeReply || event.button !== 0) return;
    dragRef.current = { x: event.clientX, active: true, moved: false };
  }

  function handlePointerMove(event) {
    if (!dragRef.current.active) return;
    const delta = event.clientX - dragRef.current.x;
    if (Math.abs(delta) > 6) dragRef.current.moved = true;
    setDragX(clampedDrag(delta));
  }

  function endDrag() {
    if (!dragRef.current.active) return;
    const moved = dragRef.current.moved;
    const distance = dragX;
    dragRef.current = { x: 0, active: false, moved: false };
    setDragX(0);
    if (moved && Math.abs(distance) >= SWIPE_REPLY_PX) onSwipeReply?.(message);
  }

  const avatarVisible = audioOnly && !mine;
  const replyHint = Math.abs(dragX) > 8;

  return (
    <div className={`flex items-end gap-1.5 ${mine ? "justify-end" : "justify-start"}`}>
      {/* Photo de l'auteur à gauche des VOCAUX reçus (comme une messagerie). */}
      {avatarVisible ? (
        <ChatAvatar url={authorAvatarUrl} name={authorName} kind="shop" size={28} />
      ) : null}

      {/* Repère « répondre » : apparaît pendant le glissement. */}
      {!mine ? (
        <span
          aria-hidden="true"
          className={`material-icons shrink-0 overflow-hidden text-base text-gray-400 ${replyHint ? "opacity-100" : "opacity-0"}`}
          style={{ width: replyHint ? 20 : 0 }}
        >
          reply
        </span>
      ) : null}

      <div
        onContextMenu={(event) => {
          event.preventDefault();
          onContextMenu?.(event, message);
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerCancel={endDrag}
        style={{
          transform: `translateX(${dragX}px)`,
          transition: dragX === 0 ? "transform 160ms ease" : "none",
          touchAction: "pan-y",
        }}
        className={
          audioOnly
            ? `max-w-[80%] rounded-2xl px-2.5 py-2 ${
                mine
                  ? "bg-[var(--chat-sent)] text-white rounded-br-md"
                  : "bg-[var(--chat-surface)] text-[var(--chat-ink)] border border-[var(--chat-border)] rounded-bl-md"
              }`
            : mediaOnly
              ? "max-w-[80%] bg-transparent p-0"
              : `max-w-[80%] px-4 py-2.5 rounded-2xl text-sm shadow-sm ${
                  mine
                    ? "bg-[var(--chat-sent)] text-white rounded-br-sm"
                    : "bg-[var(--chat-surface)] text-[var(--chat-ink)] border border-[var(--chat-border)] rounded-bl-sm"
                }`
        }
      >
        {/* Suppression : la trace de l'échange reste, le contenu disparaît. */}
        {deleted ? (
          <p className={`text-xs italic ${mine ? "text-orange-100" : "text-gray-400"}`}>
            Message supprimé
          </p>
        ) : null}

        {/* Réponse citée : auteur + aperçu borné. */}
        {!deleted && replyTo ? (
          <div
            className={`mb-2 rounded-lg border-l-2 pl-2 pr-1 py-1 ${
              mine ? "border-white/70 bg-white/15" : "border-orange-400 bg-orange-50"
            }`}
          >
            <p className={`text-[10px] font-bold ${mine ? "text-white" : "text-orange-700"}`}>
              {replyTo.author ?? "Message"}
            </p>
            <p className={`text-[11px] line-clamp-2 ${mine ? "text-orange-50" : "text-gray-600"}`}>
              {replyTo.preview}
            </p>
          </div>
        ) : null}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map((attachment) => (
              <ChatAttachmentImage
                key={attachment.objectKey}
                attachment={attachment}
                onOpen={onOpenImage}
                mine={mine}
              />
            ))}
          </div>
        )}

        {invoice && (
          <InvoiceCard
            invoice={invoice}
            mine={mine}
            side={side}
            busy={Boolean(invoice.invoice_id) && busyInvoiceId === invoice.invoice_id}
            onDeclare={onDeclare}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        )}

        {/* CARTE PRODUIT : le vendeur voit de quel produit on parle (fil unique). */}
        {productCard && (
          <div className="flex items-center gap-2.5 rounded-xl bg-white/55 p-2">
            {productCard.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={productCard.image}
                alt={productCard.name}
                className="h-[52px] w-[52px] flex-none rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-lg bg-gray-100">
                <span className="material-icons text-xl text-gray-500" aria-hidden="true">
                  inventory_2
                </span>
              </div>
            )}
            <div className="min-w-0">
              <p className="line-clamp-2 text-[13px] font-bold">{productCard.name}</p>
              {productCard.variantLabel ? (
                <p className="text-[11px] opacity-80">{productCard.variantLabel}</p>
              ) : null}
              <p className="text-xs font-extrabold">
                {new Intl.NumberFormat("fr-FR").format(Math.round(Number(productCard.price) || 0))}{" "}
                {productCard.currency === "XOF" ? "FCFA" : productCard.currency}
              </p>
            </div>
          </div>
        )}

        {message.type === "order_reference" && (
          <div className="rounded-xl bg-white/35 p-2 text-xs">
            <div className="flex items-center gap-1.5 font-extrabold">
              <span className="material-icons text-base" aria-hidden="true">
                local_shipping
              </span>
              <span className="flex-1 truncate">Commande {orderRef.reference ?? ""}</span>
              {typeof orderRef.total_amount === "number" && (
                <span>
                  {new Intl.NumberFormat("fr-FR").format(Math.round(orderRef.total_amount))}{" "}
                  {orderRef.currency === "XOF" ? "FCFA" : (orderRef.currency ?? "")}
                </span>
              )}
            </div>
            {(orderRef.items ?? []).map((line, index) => (
              <div key={`${line.productId}-${index}`} className="mt-1.5 flex items-center gap-2">
                {line.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={line.image}
                    alt={line.name}
                    className="h-[34px] w-[34px] flex-none rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-lg bg-gray-100">
                    <span className="material-icons text-sm text-gray-500" aria-hidden="true">
                      inventory_2
                    </span>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-semibold">{line.name}</p>
                  <p className="text-[10.5px] opacity-80">
                    {line.variantLabel ? `${line.variantLabel} · ` : ""}× {line.quantity}
                  </p>
                </div>
                <span className="text-[11.5px] font-bold">
                  {new Intl.NumberFormat("fr-FR").format(Math.round(line.totalPrice || 0))}
                </span>
              </div>
            ))}
          </div>
        )}

        {!deleted && (body || translatedText) && !showTranslation && (
          <p className="leading-snug whitespace-pre-wrap break-words">{translatedText ?? body}</p>
        )}

        {!deleted && showTranslation && (
          <p className="leading-snug whitespace-pre-wrap break-words">{translated}</p>
        )}

        {/*
          Micro-mention INTÉGRÉE au message : « Traduire », puis le basculement
          traduction / original. Volontairement minuscule — elle ne doit pas voler la
          vedette au message lui-même.
        */}
        {!deleted && (canOffer || translated || translationReason) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
            {!translated && translationReason.length === 0 && (
              <button
                type="button"
                onClick={() => void translate()}
                disabled={translationBusy}
                className="ai-translate-inline"
                title={`Traduire ce message en ${languageBadge(viewerLanguage)}`}
              >
                <span className="material-icons" aria-hidden="true">
                  translate
                </span>
                {translationBusy ? "traduction…" : "Traduire"}
              </button>
            )}

            {translated && (
              <>
                <span className="inline-flex items-center gap-1 font-semibold text-gray-500">
                  <span className="material-icons text-xs" aria-hidden="true">
                    translate
                  </span>
                  {languageBadge(viewerLanguage)}
                </span>
                <button
                  type="button"
                  onClick={() => setShowOriginal((current) => !current)}
                  className="underline text-gray-500 hover:text-orange-600"
                >
                  {showOriginal ? "Voir la traduction" : "Voir l'original"}
                </button>
              </>
            )}

            {translationReason && (
              <span className={translated ? "text-gray-400" : "text-amber-600"}>
                {translationReason}
              </span>
            )}
          </div>
        )}

        <p
          className={`text-[10px] mt-1 text-right flex items-center justify-end gap-1 ${
            mediaOnly ? "text-gray-500" : mine ? "text-orange-100" : "text-gray-400"
          }`}
        >
          <span>{hour}</span>
          {message.editedAt ? <span>· modifié</span> : null}
          {/*
            ACCUSÉS DE RÉCEPTION (uniquement sur mes messages) :
              ✓  = parti (le serveur a enregistré et alerté) ;
              ✓✓ = lu par l'interlocuteur (sa dernière lecture couvre ce message).
            Même lecture qu'une messagerie classique, sans invention : la source
            est `conversations.*_last_read_at`.
          */}
          {mine ? (
            <span
              className="inline-flex items-center leading-none"
              aria-label={read ? "Lu" : delivered ? "Remis" : "Envoyé"}
              title={read ? "Lu" : delivered ? "Remis" : "Envoyé"}
            >
              {read || delivered ? (
                <span className={read ? "relative inline-flex h-3 w-4 text-[#BFDBFE]" : "relative inline-flex h-3 w-4 text-gray-200"}>
                  <span className="material-icons text-[13px]">check</span>
                  <span className="material-icons text-[13px] -ml-2">check</span>
                </span>
              ) : (
                <span className="material-icons text-[13px] text-gray-200">check</span>
              )}
            </span>
          ) : null}
        </p>
      </div>

      {/* Repère « répondre » côté messages envoyés (glissement vers la gauche). */}
      {mine ? (
        <span
          aria-hidden="true"
          className={`material-icons shrink-0 overflow-hidden text-base text-gray-400 ${replyHint ? "opacity-100" : "opacity-0"}`}
          style={{ width: replyHint ? 20 : 0 }}
        >
          reply
        </span>
      ) : null}
    </div>
  );
}
