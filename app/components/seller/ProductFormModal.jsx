"use client";

/**
 * IBXpress – Formulaire produit PARTAGÉ (page vendeur + Ma boutique).
 *
 * Un seul formulaire pour toute la plateforme : les deux pages affichent donc
 * exactement les mêmes champs (titre, catégorie, prix, prix barré, stock, SKU,
 * sous-catégorie, délai et frais de livraison, carrousel, images et vidéo R2,
 * description, attributs libres et variantes). Auparavant, « Ma boutique »
 * proposait un formulaire réduit : les données n'étaient pas les mêmes.
 *
 * Les catégories proviennent de `SHOP_CATEGORY_OPTIONS` (source unique du
 * serveur) : plus aucune valeur libre ne peut être envoyée.
 */

import { useState } from "react";

import ProductImageField from "../storage/ProductImageField";
import ProductImageAiPanel from "../ai/ProductImageAiPanel";
import AiListingPanel, { applyListingFields } from "../ai/AiListingPanel";
import { SHOP_CATEGORY_OPTIONS } from "../../lib/products/categories";

export const OPTION_NAME_SUGGESTIONS = [
  "Couleur",
  "Taille",
  "Pointure",
  "Capacité",
  "Mémoire",
  "Modèle",
  "Matière",
];

/** Formulaire vide (nouveau produit). */
export const EMPTY_PRODUCT_FORM = {
  title: "",
  category: SHOP_CATEGORY_OPTIONS[0].value,
  subcategory: "",
  price: "",
  oldPrice: "",
  stock: "",
  sku: "",
  deliveryDays: 5,
  shippingCost: 0,
  /** Poids en kilogrammes, s'il est connu : l'IA peut proposer la valeur du modèle. */
  weightKg: "",
  freeShipping: false,
  carouselAutoplay: true,
  description: "",
  image: "",
  attributes: [],
  variants: [],
  realId: null,
};

/**
 * Convertit un produit (base ou démonstration) vers le formulaire.
 * Les variantes et attributs existants sont pré-remplis : une modification ne
 * doit jamais les effacer.
 */
export function productToForm(product) {
  if (!product) return EMPTY_PRODUCT_FORM;

  return {
    title: product.name ?? product.title ?? "",
    category: product.category ?? SHOP_CATEGORY_OPTIONS[0].value,
    subcategory: product.subcategory ?? "",
    price: product.price !== undefined && product.price !== null ? String(product.price) : "",
    oldPrice:
      product.old_price !== undefined && product.old_price !== null
        ? String(product.old_price)
        : product.oldPrice !== undefined && product.oldPrice !== null
          ? String(product.oldPrice)
          : "",
    stock: product.stock !== undefined && product.stock !== null ? String(product.stock) : "",
    sku: product.sku ?? "",
    deliveryDays: product.delivery_days ?? product.deliveryDays ?? 5,
    shippingCost: product.shipping_cost ?? product.shippingCost ?? 0,
    weightKg:
      product.weight_kg !== undefined && product.weight_kg !== null
        ? String(product.weight_kg)
        : product.weightKg !== undefined && product.weightKg !== null
          ? String(product.weightKg)
          : "",
    freeShipping: product.free_shipping === true || product.freeShipping === true,
    carouselAutoplay: product.carousel_autoplay !== false && product.carouselAutoplay !== false,
    description: product.description ?? "",
    image: product.image_url ?? product.image ?? "",
    realId: product.realId ?? (product.id && String(product.id).length === 36 ? String(product.id) : null),
    attributes: Object.entries(product.attributes ?? {}).map(([key, value]) => ({
      key,
      value: String(value),
    })),
    variants: (product.variants ?? []).map((variant) => ({
      option1Name: variant.option1_name ?? variant.option1Name ?? "Couleur",
      option1Value: variant.option1_value ?? variant.option1Value ?? "",
      option2Name: variant.option2_name ?? variant.option2Name ?? "Taille",
      option2Value: variant.option2_value ?? variant.option2Value ?? "",
      stock: String(variant.stock ?? 0),
      price: variant.price !== null && variant.price !== undefined ? String(variant.price) : "",
      sku: variant.sku ?? "",
    })),
  };
}

/** Formulaire → charge utile envoyée à l'API (validation serveur derrière). */
export function formToDraft(form) {
  const attributes = Object.fromEntries(
    (form.attributes || [])
      .filter((item) => item.key?.trim() && item.value?.trim())
      .map((item) => [item.key.trim().toLowerCase().replace(/\s+/g, "_"), item.value.trim()]),
  );

  const variants = (form.variants || [])
    .filter(
      (variant) =>
        variant.option1Value?.trim() || variant.option2Value?.trim() || variant.option3Value?.trim(),
    )
    .map((variant) => ({
      option1Name: variant.option1Name?.trim() || null,
      option1Value: variant.option1Value?.trim() || null,
      option2Name: variant.option2Name?.trim() || null,
      option2Value: variant.option2Value?.trim() || null,
      option3Name: variant.option3Name?.trim() || null,
      option3Value: variant.option3Value?.trim() || null,
      stock: Number(variant.stock) || 0,
      price: variant.price === "" || variant.price === undefined ? null : Number(variant.price),
      sku: variant.sku?.trim() || null,
      isActive: true,
    }));

  return {
    name: form.title.trim(),
    category: form.category,
    subcategory: form.subcategory?.trim() || null,
    sku: form.sku?.trim() || null,
    price: Number(form.price),
    oldPrice: form.oldPrice === "" || form.oldPrice === undefined ? null : Number(form.oldPrice),
    stock: Number(form.stock) || 0,
    description: form.description || null,
    deliveryDays: form.deliveryDays === "" ? null : Number(form.deliveryDays),
    freeShipping: !!form.freeShipping,
    shippingCost: Number(form.shippingCost) || 0,
    // Vide = poids inconnu : on n'invente aucune valeur.
    weightKg: form.weightKg === "" || form.weightKg === undefined ? null : Number(form.weightKg),
    carouselAutoplay: form.carouselAutoplay !== false,
    attributes,
    variants,
  };
}

export default function ProductFormModal({
  visible,
  product = null,
  saving = false,
  notice = "",
  onClose,
  onSubmitted,
}) {
  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [hydratedFor, setHydratedFor] = useState(null);

  // Le formulaire se remplit à l'ouverture de la fenêtre (produit modifié ou
  // nouveau produit), jamais pendant la saisie.
  const key = visible ? (product?.realId ?? product?.id ?? "new") : null;
  if (visible && key !== hydratedFor) {
    setHydratedFor(key);
    setForm(productToForm(product));
  }

  if (!visible) return null;

  const valid = form.title.trim().length > 1 && Number(form.price) > 0;

  // Remise réellement annoncée par les champs saisis (null si aucune remise).
  const discountPreview = (() => {
    const price = Number(form.price);
    const oldPrice = Number(form.oldPrice);
    if (!Number.isFinite(price) || !Number.isFinite(oldPrice)) return null;
    if (price <= 0 || oldPrice <= price) return null;
    return Math.round((1 - price / oldPrice) * 100);
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-6 border-b border-gray-100">
          <h2 className="font-extrabold text-gray-900 text-lg">
            {product ? "Modifier le produit" : "Ajouter un produit"}
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-xl transition-colors">
            <span className="material-icons text-gray-500">close</span>
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Titre *</label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Nom du produit"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Catégorie</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {SHOP_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Prix (FCFA) *</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="0.00"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Stock (unités)</label>
              <input
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                placeholder="0"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Délai livraison (jours)</label>
              <input
                type="number"
                min="1"
                value={form.deliveryDays}
                onChange={(e) => setForm({ ...form, deliveryDays: e.target.value })}
                placeholder="5"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
          </div>

          {/* Prix barré, SKU, sous-catégorie : utiles au marketplace */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Prix barré</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.oldPrice}
                onChange={(e) => setForm({ ...form, oldPrice: e.target.value })}
                placeholder="0.00"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              {/* Aperçu de la remise annoncée : évite les fautes de frappe
                  (ex. 15 000 au lieu de 1 500 donnerait −90 %). */}
              {discountPreview !== null && (
                <p
                  className={`text-[11px] mt-1 font-semibold ${
                    discountPreview >= 80 ? "text-red-600" : "text-green-600"
                  }`}
                >
                  {discountPreview >= 80
                    ? `Attention : remise affichée −${discountPreview} % — vérifiez le prix barré.`
                    : `Remise affichée : −${discountPreview} %`}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Sous-catégorie</label>
              <input
                type="text"
                value={form.subcategory}
                onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                placeholder="ex : Casques audio"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Référence (SKU)</label>
              <input
                type="text"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="ex : TSHIRT-NOIR-M"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Frais de livraison (FCFA)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.shippingCost}
                onChange={(e) => setForm({ ...form, shippingCost: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Poids (kg)</label>
              <input
                type="number"
                min="0"
                step="0.001"
                value={form.weightKg}
                onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                placeholder="ex. 0.174"
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none pb-2">
              <input
                type="checkbox"
                checked={form.carouselAutoplay}
                onChange={(e) => setForm({ ...form, carouselAutoplay: e.target.checked })}
                className="w-4 h-4 accent-orange-500"
              />
              <span className="text-sm text-gray-700">Carrousel automatique des images</span>
            </label>
          </div>




          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Images et vidéo du produit
            </label>
            {/* Téléversement réel vers le bucket public Cloudflare R2 (30 s max). */}
            <ProductImageField
              product={form}
              onPublished={(realId) => setForm((current) => ({ ...current, realId }))}
              onFallbackUrl={(url) => setForm((current) => ({ ...current, image: url }))}
            />
            {form.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={form.image}
                alt="preview"
                className="mt-2 w-16 h-16 rounded-xl object-cover border border-gray-100"
              />
            )}
          </div>

          {/* Amélioration IA de la photo : proposée dès que le produit a un identifiant
              réel, car le visuel généré doit lui être rattaché. La photo d'origine n'est
              jamais remplacée : l'IA propose, le vendeur décide. */}
          {form.realId ? (
            <ProductImageAiPanel productId={form.realId} />
          ) : (
            <div className="rounded-2xl border border-dashed border-gray-200 p-4 text-[11px] text-gray-500">
              Enregistrez d&apos;abord le produit : l&apos;amélioration IA de la photo pourra
              ensuite lui être rattachée (votre photo d&apos;origine sera conservée).
            </div>
          )}

          {/* Assistant de fiche IA : TOUJOURS visible, dès l'ouverture du
              formulaire — l'API existait sans interface, personne ne pouvait donc
              deviner que l'IA servait ici. Rien n'est enregistré sans le vendeur. */}
          <AiListingPanel
            disabled={saving}
            onApply={(fields) => {
              // Calcul sur l'état COURANT puis enregistrement : le rapport renvoyé
              // au panneau est donc exact (un updater React s'exécuterait plus tard,
              // et le panneau annoncerait à tort « rien à appliquer »).
              const result = applyListingFields(form, fields);
              setForm(result.form);
              return { applied: result.applied, skipped: result.skipped };
            }}
          />

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Description</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Description du produit..."
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.freeShipping}
              onChange={(e) => setForm({ ...form, freeShipping: e.target.checked })}
              className="w-4 h-4 accent-orange-500"
            />
            <span className="text-sm text-gray-700">Livraison gratuite</span>
          </label>

          {/* Attributs libres : adaptés à toutes les catégories (aucune en dur) */}
          <div className="border border-gray-100 rounded-xl p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600">Attributs (matière, capacité…)</span>
              <button
                type="button"
                onClick={() =>
                  setForm({ ...form, attributes: [...(form.attributes || []), { key: "", value: "" }] })
                }
                className="text-xs font-bold text-orange-500 hover:text-orange-600"
              >
                + Ajouter
              </button>
            </div>
            {(form.attributes || []).length === 0 && (
              <p className="text-[11px] text-gray-400">Aucun attribut pour l&apos;instant.</p>
            )}
            {(form.attributes || []).map((attr, index) => (
              <div key={index} className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={attr.key}
                  placeholder="Nom (ex : matière)"
                  onChange={(e) => {
                    const list = [...form.attributes];
                    list[index] = { ...list[index], key: e.target.value };
                    setForm({ ...form, attributes: list });
                  }}
                  className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
                <input
                  type="text"
                  value={attr.value}
                  placeholder="Valeur (ex : coton)"
                  onChange={(e) => {
                    const list = [...form.attributes];
                    list[index] = { ...list[index], value: e.target.value };
                    setForm({ ...form, attributes: list });
                  }}
                  className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
                <button
                  type="button"
                  onClick={() =>
                    setForm({ ...form, attributes: form.attributes.filter((_, i) => i !== index) })
                  }
                  className="px-2 text-red-500 hover:text-red-600"
                  title="Retirer"
                >
                  <span className="material-icons text-base">close</span>
                </button>
              </div>
            ))}
          </div>

          {/* Variantes : stock et prix par déclinaison (taille, couleur, pointure…) */}
          <div className="border border-gray-100 rounded-xl p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600">
                Variantes (taille, couleur, pointure…)
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    variants: [
                      ...(form.variants || []),
                      {
                        option1Name: "Couleur",
                        option1Value: "",
                        option2Name: "Taille",
                        option2Value: "",
                        stock: "0",
                        price: "",
                        sku: "",
                      },
                    ],
                  })
                }
                className="text-xs font-bold text-orange-500 hover:text-orange-600"
              >
                + Ajouter
              </button>
            </div>
            {(form.variants || []).length === 0 && (
              <p className="text-[11px] text-gray-400">
                Sans variante, le stock du produit ci-dessus est utilisé.
              </p>
            )}
            {(form.variants || []).map((variant, index) => (
              <div key={index} className="border border-gray-100 rounded-lg p-2 mb-2 flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2">
                  {[1, 2].map((slot) => (
                    <div key={slot} className="flex gap-1">
                      <select
                        value={variant[`option${slot}Name`] || ""}
                        onChange={(e) => {
                          const list = [...form.variants];
                          list[index] = { ...list[index], [`option${slot}Name`]: e.target.value };
                          setForm({ ...form, variants: list });
                        }}
                        className="w-24 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                      >
                        <option value="">—</option>
                        {OPTION_NAME_SUGGESTIONS.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={variant[`option${slot}Value`] || ""}
                        placeholder={slot === 1 ? "Noir / 128 Go" : "M / 42"}
                        onChange={(e) => {
                          const list = [...form.variants];
                          list[index] = { ...list[index], [`option${slot}Value`]: e.target.value };
                          setForm({ ...form, variants: list });
                        }}
                        className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min="0"
                    value={variant.stock}
                    placeholder="Stock"
                    onChange={(e) => {
                      const list = [...form.variants];
                      list[index] = { ...list[index], stock: e.target.value };
                      setForm({ ...form, variants: list });
                    }}
                    className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={variant.price}
                    placeholder="Prix (optionnel)"
                    onChange={(e) => {
                      const list = [...form.variants];
                      list[index] = { ...list[index], price: e.target.value };
                      setForm({ ...form, variants: list });
                    }}
                    className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                  />
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={variant.sku}
                      placeholder="SKU"
                      onChange={(e) => {
                        const list = [...form.variants];
                        list[index] = { ...list[index], sku: e.target.value };
                        setForm({ ...form, variants: list });
                      }}
                      className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm({ ...form, variants: form.variants.filter((_, i) => i !== index) })
                      }
                      className="px-1 text-red-500"
                      title="Retirer"
                    >
                      <span className="material-icons text-base">close</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>


        {notice && <p className="px-6 pb-2 text-xs font-semibold text-orange-700">{notice}</p>}

        <div className="flex gap-3 px-6 pb-6">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm"
          >
            Annuler
          </button>
          <button
            onClick={() => onSubmitted(formToDraft(form), form.realId)}
            disabled={saving || !valid}
            className="flex-1 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Enregistrement…" : product ? "Enregistrer" : "Publier le produit"}
          </button>
        </div>
      </div>
    </div>
  );
}

