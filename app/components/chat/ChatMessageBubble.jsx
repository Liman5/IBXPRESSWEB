"use client";

import { useState } from "react";

import { languageBadge, shouldOfferTranslation } from "../../lib/chat/languageHint";
import { useViewerLanguage } from "../../lib/chat/useViewerLanguage";
import { getAccessToken } from "../../lib/delivery/clientApi";
import ChatAttachmentImage from "./ChatAttachmentImage";
import InvoiceCard from "./InvoiceCard";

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

  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm shadow-sm ${
          mine
            ? "bg-orange-500 text-white rounded-br-sm"
            : "bg-white text-gray-800 border border-gray-100 rounded-bl-sm"
        }`}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map((attachment) => (
              <ChatAttachmentImage
                key={attachment.objectKey}
                attachment={attachment}
                onOpen={onOpenImage}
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

        {message.type === "order_reference" && (
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <span className="material-icons text-base" aria-hidden="true">
              local_shipping
            </span>
            Commande {message.metadata?.order?.reference ?? ""}
          </p>
        )}

        {body && !showTranslation && (
          <p className="leading-snug whitespace-pre-wrap break-words">{body}</p>
        )}

        {showTranslation && (
          <p className="leading-snug whitespace-pre-wrap break-words">{translated}</p>
        )}

        {/*
          Micro-mention INTÉGRÉE au message : « Traduire », puis le basculement
          traduction / original. Volontairement minuscule — elle ne doit pas voler la
          vedette au message lui-même.
        */}
        {(canOffer || translated || translationReason) && (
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
          className={`text-[10px] mt-1 text-right flex items-center justify-end gap-1 ${mine ? "text-orange-100" : "text-gray-400"}`}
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
              aria-label={read ? "Lu" : "Envoyé"}
              title={read ? "Lu" : "Envoyé"}
            >
              {read ? (
                <span className="relative inline-flex w-4 h-3">
                  <span className="material-icons text-[13px]">check</span>
                  <span className="material-icons text-[13px] -ml-2">check</span>
                </span>
              ) : (
                <span className="material-icons text-[13px]">check</span>
              )}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}
