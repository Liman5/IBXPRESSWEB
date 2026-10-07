"use client";

import { useState } from "react";

import DeliveryAddressPicker from "./DeliveryAddressPicker";
import { formatDeliveryAddress } from "../../lib/addresses/deliveryAddress";
import { CHAT_PAYMENT_LABELS, CHAT_PAYMENT_METHODS } from "../../lib/chat/types";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";

/**
 * Carte de facture du chat — paiement PASSIF.
 *
 *   * le CLIENT choisit un moyen de paiement puis « J'ai payé » : il ANNONCE son
 *     paiement (rien n'est débité, aucun prestataire n'est appelé) ;
 *   * le VENDEUR confirme la réception : la facture passe à « payée » et la
 *     commande réelle est créée avec les lignes facturées ;
 *   * chacun peut annuler tant que rien n'est confirmé.
 *
 * L'état affiché vient de la base (`chat_invoices`), jamais du message : une
 * facture ancienne montre toujours son état courant.
 *
 * DEVISE : la facture est LIBELLÉE EN FCFA (c'est là que les montants sont
 * enregistrés), mais elle s'AFFICHE dans la devise choisie par le lecteur — un
 * client qui a choisi le dollar lit « 3,21 $ » pour 2 000 FCFA. Le montant
 * facturé en FCFA reste rappelé (« = 2 000 FCFA ») et c'est lui qui fait foi :
 * le client paie l'équivalent affiché, que le serveur reconnaît comme le montant
 * demandé (tolérance d'arrondi de conversion).
 */

const STATUS_LABELS = {
  sent: "À payer",
  declared: "Paiement annoncé",
  paid: "Payée",
  cancelled: "Annulée",
  expired: "Expirée",
};

const STATUS_CLASSES = {
  sent: "bg-orange-100 text-orange-700",
  declared: "bg-blue-100 text-blue-700",
  paid: "bg-green-100 text-green-700",
  cancelled: "bg-gray-200 text-gray-600",
  expired: "bg-gray-200 text-gray-500",
};

export default function InvoiceCard({
  invoice,
  mine,
  /** Côté de la personne qui consulte : c'est lui qui décide des actions. */
  side,
  busy = false,
  onDeclare,
  onConfirm,
  onCancel,
}) {
  const [open, setOpen] = useState(false);
  /**
   * Moyen annoncé : si le VENDEUR a déjà précisé « espèces à la livraison » dans
   * la facture, on le pré-sélectionne — le client ne peut pas changer une règle
   * que le vendeur a posée sans le dire dans la conversation.
   */
  const [method, setMethod] = useState(invoice.payment_method ?? "mobile_money");
  const [note, setNote] = useState("");
  /** Adresse choisie ou saisie : exigée AVANT d'annoncer le paiement. */
  const [address, setAddress] = useState(null);

  const status = invoice.status ?? "sent";
  const currency = invoice.currency ?? "XOF";
  /**
   * Le montant FACTURÉ est dans `currency` (FCFA). On l'affiche dans la devise du
   * lecteur et on rappelle la valeur facturée dès que les deux diffèrent.
   */
  const { currency: displayCurrency, money, convert } = useDisplayCurrency();
  const converted = displayCurrency !== currency;
  /**
   * Facture « espèces à la livraison » : la vente est validée, mais l'argent est
   * encaissé par le livreur à la remise. Le client doit savoir combien préparer,
   * et le vendeur comprendre que « confirmer » ne veut pas dire « encaissé ».
   */
  const isCashOnDelivery = invoice.payment_method === "cash_on_delivery";
  const items = Array.isArray(invoice.items) ? invoice.items : [];

  const lines = [
    ["Produit", money(invoice.product_amount, currency)],
    ["Livraison", money(invoice.delivery_fee ?? 0, currency)],
    ["Autres frais", money(invoice.additional_fee ?? 0, currency)],
    ["Remise", `-${money(invoice.discount ?? 0, currency)}`],
  ];

  // Une action n'apparaît que si elle est réellement possible ICI : jamais de
  // bouton qui ne ferait rien.
  const canDeclare = side === "buyer" && status === "sent" && typeof onDeclare === "function";
  const canConfirm = side === "seller" && status === "declared" && typeof onConfirm === "function";
  const canCancel =
    (status === "sent" || status === "declared") &&
    (typeof onCancel === "function" && (side === "buyer" || side === "seller"));

  return (
    <div className="min-w-[230px]">
      <p className="flex items-center gap-1.5 text-sm font-extrabold">
        <span className="material-icons text-base" aria-hidden="true">
          receipt_long
        </span>
        Facture
      </p>

      {items.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[11px]">
          {items.map((item, index) => (
            <li key={`${item.product_id ?? item.name}-${index}`} className="flex justify-between gap-3">
              <span className={mine ? "text-orange-50" : "text-gray-500"}>
                {item.quantity} × {item.name}
              </span>
              <span className="font-semibold whitespace-nowrap">
                {money(item.unit_price * item.quantity, currency)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 space-y-1 text-xs">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className={mine ? "text-orange-50" : "text-gray-500"}>{label}</span>
            <span className="font-semibold">{value}</span>
          </div>
        ))}
        <div
          className={`flex justify-between gap-3 pt-1 mt-1 border-t font-extrabold ${
            mine ? "border-white/30" : "border-gray-200"
          }`}
        >
          <span>Total</span>
          <span>{money(invoice.total_amount, currency)}</span>
        </div>
        {/* La facture est TENUE EN FCFA : on rappelle le montant facturé dès que le
            lecteur affiche une autre devise, pour qu'aucun des deux côtés ne doute
            du montant réellement demandé. */}
        {converted && (
          <p className={`text-[10px] ${mine ? "text-orange-50" : "text-gray-500"}`}>
            Montant facturé : {Number(invoice.total_amount).toLocaleString("fr-FR")} {currency}
            {" "}(c&apos;est ce montant qui fait foi).
          </p>
        )}
        {/* Ce que le client a annoncé payer, dans SA devise, et la reconnaissance
            serveur : « reconnu » = l'équivalent converti correspond au montant
            facturé, à l'arrondi près. */}
        {typeof invoice.declared_amount === "number" && invoice.declared_currency && (
          <p
            className={`text-[10px] font-semibold ${
              invoice.declared_matches === false
                ? "text-red-600"
                : mine
                  ? "text-orange-50"
                  : "text-green-700"
            }`}
          >
            Annoncé : {Number(invoice.declared_amount).toLocaleString("fr-FR")}{" "}
            {invoice.declared_currency}
            {invoice.declared_matches === true
              ? " — montant reconnu."
              : invoice.declared_matches === false
                ? " — différent du montant facturé, à vérifier."
                : ""}
          </p>
        )}
      </div>

      {invoice.description && (
        <p className={`text-[11px] mt-2 ${mine ? "text-orange-50" : "text-gray-500"}`}>
          {invoice.description}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_CLASSES[status]}`}>
          {STATUS_LABELS[status] ?? status}
        </span>

        {invoice.payment_method && status !== "cancelled" && (
          <span className={`text-[10px] ${mine ? "text-orange-50" : "text-gray-500"}`}>
            {CHAT_PAYMENT_LABELS[invoice.payment_method] ?? invoice.payment_method}
          </span>
        )}
      </div>

      {/* Paiement à la livraison = FRAIS DE LIVRAISON uniquement. Le produit est
          réglé sur IBXpress : on l'écrit noir sur blanc, des deux côtés. */}
      {isCashOnDelivery && status !== "cancelled" && (
        <div
          className={`mt-2 rounded-xl px-2.5 py-2 text-[11px] ${
            mine ? "bg-white/15 text-white" : "bg-amber-50 border border-amber-200 text-amber-800"
          }`}
        >
          <p className="font-bold flex items-center gap-1">
            <span className="material-icons" style={{ fontSize: "13px" }} aria-hidden="true">
              payments
            </span>
            Frais de livraison payés à la remise
          </p>
          <p>
            {status === "paid"
              ? `${money(invoice.delivery_fee, currency)} à remettre au livreur. Les produits (${money(
                  Math.max(0, invoice.total_amount - invoice.delivery_fee),
                  currency,
                )}) sont réglés sur IBXpress.`
              : `Seuls les frais de livraison (${money(invoice.delivery_fee, currency)}) seront encaissés à la remise. Les produits sont réglés sur IBXpress.`}
          </p>
        </div>
      )}

      {invoice.payment_note && (
        <p className={`text-[10px] mt-1 ${mine ? "text-orange-50" : "text-gray-400"}`}>
          Référence : {invoice.payment_note}
        </p>
      )}

      {/* Adresse de livraison : le vendeur en a besoin pour expédier. */}
      {invoice.delivery_address && (
        <div
          className={`mt-2 rounded-xl px-2.5 py-2 text-[11px] ${
            mine ? "bg-white/15" : "bg-gray-50 border border-gray-100"
          }`}
        >
          <p className={`font-bold flex items-center gap-1 ${mine ? "text-white" : "text-gray-700"}`}>
            <span className="material-icons" style={{ fontSize: "13px" }} aria-hidden="true">
              location_on
            </span>
            Livraison
          </p>
          <p className={mine ? "text-orange-50" : "text-gray-600"}>
            {formatDeliveryAddress(invoice.delivery_address) || "Adresse à préciser"}
          </p>
          <p className={mine ? "text-orange-50" : "text-gray-500"}>
            {invoice.delivery_address.contact_name ?? "—"} ·{" "}
            {invoice.delivery_address.contact_phone ?? "numéro manquant"}
          </p>
        </div>
      )}

      {status === "paid" && invoice.order_reference && (
        <p className="text-[11px] mt-2 font-bold">
          Commande {invoice.order_reference} créée
          {isCashOnDelivery ? " — frais de livraison à encaisser à la remise" : ""}
        </p>
      )}

      {/* ── Actions du client : annoncer son paiement ── */}
      {canDeclare && (
        <div className="mt-3">
          {!open ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              disabled={busy}
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
            >
              Payer
            </button>
          ) : (
            <div className="rounded-xl border border-gray-200 p-2 space-y-2">
              {/* 1. Où livrer — sans adresse complète, aucune commande n'est expédiable. */}
              <DeliveryAddressPicker value={address} onChange={setAddress} disabled={busy} />

              {/* 2. Comment payer — aucun débit automatique. */}
              <p className="text-[11px] text-gray-600">
                Indiquez comment vous payez : le vendeur confirmera la réception. Aucun débit
                automatique n&apos;a lieu.
              </p>
              <select
                value={method}
                onChange={(event) => setMethod(event.target.value)}
                className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {CHAT_PAYMENT_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {CHAT_PAYMENT_LABELS[value]}
                  </option>
                ))}
              </select>
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Référence du transfert (facultatif)"
                className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                maxLength={200}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onDeclare?.(invoice.invoice_id, {
                      paymentMethod: method,
                      note,
                      addressId: address?.addressId ?? null,
                      address: address?.address ?? null,
                      /**
                       * Le client règle le montant qu'il LIT, dans SA devise (ex. 3,21 $
                       * pour une facture de 2 000 FCFA). Le serveur le convertit vers
                       * la devise de la facture et RECONNAÎT l'équivalence : pas de
                       * paiement déclaré « incomplet » à cause de l'arrondi.
                       */
                      paidAmount: Number(convert(invoice.total_amount, currency).toFixed(2)),
                      paidCurrency: displayCurrency,
                    })
                  }
                  className="flex-1 text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {busy ? "Envoi…" : "J'ai payé"}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200"
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Actions du vendeur : confirmer la vente ── */}
      {canConfirm && (
        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm?.(invoice.invoice_id)}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
          >
            {busy
              ? "Confirmation…"
              : isCashOnDelivery
                ? "Confirmer (produits payés, frais à la remise)"
                : "Confirmer la réception"}
          </button>
          <span className="text-[10px] text-gray-500">
            {isCashOnDelivery
              ? "Crée la commande : le client paiera les frais de livraison au livreur."
              : "Crée la commande réelle avec ces articles."}
          </span>
        </div>
      )}

      {canCancel && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onCancel?.(invoice.invoice_id)}
          className={`mt-2 text-[11px] font-semibold underline disabled:opacity-50 ${
            mine ? "text-orange-50" : "text-gray-500"
          }`}
        >
          Annuler la facture
        </button>
      )}

      {status === "sent" && invoice.expires_at && (
        <p className={`text-[10px] mt-1 ${mine ? "text-orange-50" : "text-gray-400"}`}>
          Valable jusqu&apos;au {new Date(invoice.expires_at).toLocaleDateString("fr-FR")}
        </p>
      )}
    </div>
  );
}
