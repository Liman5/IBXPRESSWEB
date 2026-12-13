"use client";

import { useEffect, useMemo, useState } from "react";

import { createInvoice } from "../../lib/chat/client";
import { useSellerProducts } from "../../lib/products/useSellerProducts";

/**
 * Composition d'une facture par le VENDEUR.
 *
 * Le vendeur choisit des produits et des quantités : il ne saisit JAMAIS un
 * prix. Le total affiché ici n'est qu'une estimation — le serveur relit le
 * catalogue et recalcule tout avant d'enregistrer la facture.
 *
 * La facture envoyée ne déclenche aucun paiement : le client annoncera son
 * paiement, puis le vendeur confirmera la réception.
 */

function formatAmount(amount, currency) {
  return `${Number(amount ?? 0).toLocaleString("fr-FR")} ${currency}`;
}

export default function InvoiceComposer({ conversationId, onSent, onClose }) {
  const sellerProducts = useSellerProducts();
  const [lines, setLines] = useState([]);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState("0");
  const [additionalFee, setAdditionalFee] = useState("0");
  const [discount, setDiscount] = useState("0");
  const [currency, setCurrency] = useState("XOF");
  const [description, setDescription] = useState("");
  /** Le vendeur accorde-t-il le paiement des FRAIS DE LIVRAISON à la remise ? */
  const [cashOnDelivery, setCashOnDelivery] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  /** Sans frais de livraison, il n'y a rien à encaisser à la remise. */
  const deliveryFeeValue = Number(deliveryFee || 0);
  const codDisabled = !Number.isFinite(deliveryFeeValue) || deliveryFeeValue <= 0;

  useEffect(() => {
    if (codDisabled && cashOnDelivery) setCashOnDelivery(false);
  }, [codDisabled, cashOnDelivery]);

  const products = sellerProducts.products ?? [];

  const matchingProducts = products.filter((product) => String(product.name).toLowerCase().includes(query.trim().toLowerCase()));

  const productById = useMemo(
    () => new Map(products.map((product) => [String(product.id), product])),
    [products],
  );

  const productAmount = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const product = productById.get(line.productId);
        return sum + (product ? Number(product.price) * line.quantity : 0);
      }, 0),
    [lines, productById],
  );

  const fees = Number(deliveryFee || 0) + Number(additionalFee || 0);
  const discountValue = Math.min(Math.max(0, Number(discount || 0)), productAmount + fees);
  const total = Math.max(0, productAmount + fees - discountValue);

  function addLine(productId) {
    setLines((current) => {
      const existing = current.find((line) => line.productId === productId);
      if (existing) {
        return current.map((line) =>
          line.productId === productId
            ? { ...line, quantity: Math.min(99, line.quantity + 1) }
            : line,
        );
      }
      return [...current, { productId, quantity: 1 }];
    });
  }

  function setQuantity(productId, quantity) {
    const value = Math.max(1, Math.min(99, Math.trunc(Number(quantity) || 1)));
    setLines((current) =>
      current.map((line) => (line.productId === productId ? { ...line, quantity: value } : line)),
    );
  }

  function removeLine(productId) {
    setLines((current) => current.filter((line) => line.productId !== productId));
  }

  async function submit() {
    if (lines.length === 0) {
      setError("Ajoutez au moins un produit.");
      return;
    }

    setSending(true);
    setError("");

    const result = await createInvoice(conversationId, {
      items: lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
      deliveryFee: Number(deliveryFee || 0),
      additionalFee: Number(additionalFee || 0),
      discount: Number(discount || 0),
      description: description.trim().length > 0 ? description.trim() : null,
      currency: currency.trim().toUpperCase(),
      // Paiement à la livraison : uniquement les FRAIS DE LIVRAISON, encaissés par
      // le livreur à la remise (le produit est réglé sur IBXpress).
      paymentMethod: cashOnDelivery && !codDisabled ? "cash_on_delivery" : null,
    });

    setSending(false);

    if (!result.ok) {
      setError(result.error ?? "Envoi de la facture impossible.");
      return;
    }

    setLines([]);
    setPreview(false);
    setDeliveryFee("0");
    setAdditionalFee("0");
    setDiscount("0");
    setDescription("");
    onSent?.(result.data?.invoice ?? null);
  }

  return (
    <div className="border-t border-gray-100 bg-white px-3 py-3 space-y-3 max-h-[82dvh] overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
          <span className="material-icons text-base text-orange-500" aria-hidden="true">
            receipt_long
          </span>
          Nouvelle facture
        </p>
        <button
          type="button"
          onClick={() => onClose?.()}
          className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 shrink-0"
          aria-label="Fermer"
        >
          <span className="material-icons text-base" aria-hidden="true">
            close
          </span>
        </button>
      </div>

      {sellerProducts.loading && <p className="text-xs text-gray-400">Chargement de vos produits…</p>}

      {!sellerProducts.loading && products.length === 0 && (
        <p className="text-xs text-gray-500">
          Vous n&apos;avez pas encore de produit publié : ajoutez-en un dans votre espace vendeur
          avant d&apos;envoyer une facture.
        </p>
      )}

      {!preview && products.length > 0 && (
        <div className="space-y-2">
          <input type="search" aria-label="Rechercher un produit" placeholder="Rechercher un produit"
            value={query} onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
          <div className="max-h-48 divide-y overflow-y-auto">
            {matchingProducts.map((product) => {
              const image = product.image_url ?? product.imageUrl;
              const selectedCount = lines.find((line) => line.productId === String(product.id))?.quantity ?? 0;
              return (
                <div key={product.id} className="flex items-center gap-3 py-2">
                  {image && <img loading="lazy" className="h-10 w-10 rounded-md object-cover" src={image} alt="" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{product.name}</p>
                    <p className="text-xs text-gray-600">{formatAmount(product.price, currency)} · Stock {product.stock ?? "—"}</p>
                  </div>
                  <button type="button" disabled={product.stock != null && selectedCount >= Number(product.stock)}
                    onClick={() => addLine(String(product.id))}
                    className="rounded-md border px-2 py-1 text-xs font-semibold text-orange-700 disabled:opacity-45">Ajouter</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((line) => {
            const product = productById.get(line.productId);
            return (
              <div
                key={line.productId}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-gray-100 px-2 py-1.5"
              >
                {(product?.image_url ?? product?.imageUrl) && <img src={product.image_url ?? product.imageUrl} alt="" className="h-8 w-8 rounded object-cover" />}
                <span className="flex-1 min-w-[7rem] text-xs text-gray-700 truncate">
                  {product?.name ?? "Produit"}
                </span>
                <input
                  type="number"
                  readOnly={preview}
                  min="1"
                  max="99"
                  value={line.quantity}
                  aria-label={`Quantité de ${product?.name ?? "ce produit"}`}
                  onChange={(event) => setQuantity(line.productId, event.target.value)}
                  className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-xs text-center focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
                <span className="ml-auto text-right text-xs font-semibold text-gray-800">
                  {formatAmount(Number(product?.price ?? 0) * line.quantity, currency)}
                </span>
                <button
                  type="button"
                  disabled={preview}
                  onClick={() => removeLine(line.productId)}
                  className="p-1 text-gray-400 hover:text-red-500"
                  aria-label={`Retirer ${product?.name ?? "ce produit"}`}
                >
                  <span className="material-icons text-base" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      <fieldset disabled={preview} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="text-[11px] text-gray-500">
          Livraison
          <input
            type="number"
            min="0"
            value={deliveryFee}
            onChange={(event) => setDeliveryFee(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Autres frais
          <input
            type="number"
            min="0"
            value={additionalFee}
            onChange={(event) => setAdditionalFee(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Remise
          <input
            type="number"
            min="0"
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
        <label className="text-[11px] text-gray-500">
          Devise
          <input
            value={currency}
            onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
            className="w-full mt-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs uppercase focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>
      </fieldset>

      <input
        readOnly={preview}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Précision pour le client (facultatif)"
        maxLength={300}
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
      />

      {/* Paiement à la livraison : le vendeur l'accorde ICI, et il ne porte QUE
          sur les frais de livraison — le client règle les produits sur IBXpress. */}
      <label
        className={`flex items-start gap-2 rounded-xl border px-3 py-2 transition-colors ${
          codDisabled
            ? "border-gray-100 bg-gray-50 opacity-70"
            : cashOnDelivery
              ? "border-orange-400 bg-orange-50 cursor-pointer"
              : "border-gray-200 hover:bg-gray-50 cursor-pointer"
        }`}
      >
        <input
          type="checkbox"
          checked={cashOnDelivery}
          disabled={codDisabled || preview}
          onChange={(event) => setCashOnDelivery(event.target.checked)}
          className="mt-0.5 w-4 h-4 accent-orange-500 shrink-0"
        />
        <span className="min-w-0">
          <span className="block text-xs font-bold text-gray-800">
            Frais de livraison payés à la remise
          </span>
          <span className="block text-[11px] text-gray-500">
            {codDisabled
              ? "Indiquez d'abord les frais de livraison (champ « Livraison ») : le paiement à la remise ne porte que sur eux."
              : `Le client paie les produits sur IBXpress ; le livreur n'encaisse que les frais de livraison (${formatAmount(Number(deliveryFee || 0), currency)}). Sans cette case, tout se règle en ligne.`}
          </span>
        </span>
      </label>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t bg-white py-2">
        <p className="text-xs text-gray-500">
          Total estimé :{" "}
          <span className="font-extrabold text-gray-900">{formatAmount(total, currency)}</span>
          {cashOnDelivery && !codDisabled && (
            <span className="block text-[11px] text-orange-600">
              Dont {formatAmount(Number(deliveryFee || 0), currency)} à la remise,{" "}
              {formatAmount(total - Number(deliveryFee || 0), currency)} en ligne.
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={() => preview ? void submit() : setPreview(true)}
          disabled={sending || lines.length === 0}
          className="w-full sm:w-auto px-4 py-2 bg-orange-500 text-white rounded-xl text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
        >
          {sending ? "Envoi…" : preview ? "Envoyer la facture" : "Prévisualiser"}
        </button>
      </div>

      {preview && <button type="button" className="text-xs font-semibold text-orange-700" onClick={() => setPreview(false)}>Modifier le brouillon</button>}

      {error.length > 0 && <p className="text-xs text-red-600">{error}</p>}

      <p className="text-[10px] text-gray-400">
        Le serveur vérifie les prix du catalogue. Le client règle ensuite la facture avec son Wallet IBXpress.
      </p>
    </div>
  );
}
