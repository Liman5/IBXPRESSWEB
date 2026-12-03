"use client";

/**
 * IBXpress – IBX AI : FICHE PRODUIT INTERACTIVE (Web).
 *
 * Aucune logique métier ici : la fiche est LUE depuis
 * `GET /api/ibx-ai/products/{id}` et toute modification est PRÉPARÉE via
 * `POST /api/ibx-ai/products/{id}` (le serveur revalide tout à l'exécution).
 * Aucune écriture directe : l'action préparée est confirmée dans la conversation.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

async function authHeaders(json = false) {
  const token = await getAccessToken();
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${token ?? ""}`,
  };
}

const MAX_VALUES = 20;

export default function IbxAiProductSheet({ productId, onClose, onPrepared }) {
  const [state, setState] = useState({ loading: true, error: "", product: null, variants: [] });
  const [mode, setMode] = useState("view");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({});
  const [attributes, setAttributes] = useState([]);

  const load = useCallback(async () => {
    if (!productId) return;
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const response = await fetch(`/api/ibx-ai/products/${productId}`, {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Fiche indisponible.");
      }
      const product = payload.data.product;
      setState({ loading: false, error: "", product, variants: payload.data.variants ?? [] });
      setForm({
        name: product.name ?? "",
        description: product.description ?? "",
        category: product.category ?? "",
        price: String(product.price ?? ""),
        oldPrice: product.oldPrice ? String(product.oldPrice) : "",
        stock: String(product.stock ?? 0),
        stockMode: "add",
      });
      setMode("view");
    } catch (err) {
      setState({
        loading: false,
        error: err instanceof Error ? err.message : "Fiche indisponible.",
        product: null,
        variants: [],
      });
    }
  }, [productId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Prépare une action (aucune écriture) puis la remonte à la conversation. */
  async function propose(tool, payload, summary) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/ibx-ai/products/${productId}`, {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({ tool, payload, summary }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) throw new Error(body?.error || "Préparation impossible.");
      onPrepared?.(body.data.action);
      setNotice("Action préparée : confirmez-la dans la conversation.");
      setMode("view");
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Préparation impossible.");
    } finally {
      setBusy(false);
    }
  }

  function saveSheet() {
    const changes = { name: form.name, description: form.description, category: form.category };
    const price = Number(form.price);
    if (Number.isFinite(price) && price > 0) changes.price = price;
    if (form.oldPrice === "") changes.old_price = 0;
    else if (Number(form.oldPrice) > 0) changes.old_price = Number(form.oldPrice);

    /* Stock : « ajouter » par défaut ; « remplacer » seulement si choisi. */
    const stock = Math.trunc(Number(form.stock) || 0);
    if (form.stockMode === "set") changes.stock = Math.max(0, stock);
    else if (stock !== 0) changes.stock_add = stock;

    void propose(
      "products.publish",
      changes,
      `Modifier « ${form.name} » (${Object.keys(changes).length} champ(s))`,
    );
  }

  function saveVariants() {
    const cleaned = attributes
      .map((attribute) => ({
        name: String(attribute.name ?? "").trim(),
        values: (attribute.values ?? [])
          .map((value) => String(value).trim())
          .filter(Boolean)
          .slice(0, MAX_VALUES),
      }))
      .filter((attribute) => attribute.name.length > 0 && attribute.values.length > 0)
      .slice(0, 3);

    if (cleaned.length === 0) {
      setNotice("Ajoutez au moins un attribut avec une valeur (taille, couleur…).");
      return;
    }

    void propose(
      "products.variants",
      { attributes: cleaned, mode: "merge" },
      `Variantes de « ${form.name} » : ${cleaned.map((entry) => entry.name).join(" / ")}`,
    );
  }

  if (!productId) return null;

  const product = state.product;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
          <span className="material-icons text-[18px] text-orange-600" aria-hidden="true">
            inventory_2
          </span>
          <p className="flex-1 truncate text-[13px] font-extrabold text-gray-900">
            {product?.name ?? "Fiche produit"}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100"
          >
            <span className="material-icons text-[18px]">close</span>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {state.loading ? (
            <p className="py-10 text-center text-[12px] text-gray-400">Chargement de la fiche…</p>
          ) : state.error ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold text-amber-800">
              {state.error}
            </p>
          ) : product ? (
            mode === "view" ? (
              <ViewBody product={product} variants={state.variants} />
            ) : mode === "edit" ? (
              <EditBody form={form} setForm={setForm} />
            ) : (
              <VariantBody
                attributes={attributes}
                setAttributes={setAttributes}
                existing={state.variants}
              />
            )
          ) : null}

          {notice ? (
            <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700">
              {notice}
            </p>
          ) : null}
        </div>

        {product ? (
          <footer className="flex flex-wrap gap-2 border-t border-gray-100 px-4 py-3">
            {mode === "view" ? (
              <>
                <button
                  type="button"
                  onClick={() => setMode("edit")}
                  className="flex-1 rounded-xl bg-orange-500 px-3 py-2 text-[12px] font-extrabold text-white"
                >
                  Modifier la fiche
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const grouped = {};
                    for (const variant of state.variants) {
                      for (const [name, value] of Object.entries(variant.options ?? {})) {
                        grouped[name] = grouped[name] ?? [];
                        if (!grouped[name].includes(value)) grouped[name].push(value);
                      }
                    }
                    const initial = Object.entries(grouped).map(([name, values]) => ({ name, values }));
                    setAttributes(initial.length > 0 ? initial : [{ name: "Taille", values: [] }]);
                    setMode("variants");
                  }}
                  className="flex-1 rounded-xl border border-orange-300 px-3 py-2 text-[12px] font-extrabold text-orange-700"
                >
                  Variantes
                </button>
                <a
                  href={product.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-bold text-gray-600"
                >
                  Catalogue
                </a>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={mode === "edit" ? saveSheet : saveVariants}
                  className="flex-1 rounded-xl bg-orange-500 px-3 py-2 text-[12px] font-extrabold text-white disabled:opacity-50"
                >
                  {busy ? "Préparation…" : "Préparer la modification"}
                </button>
                <button
                  type="button"
                  onClick={() => setMode("view")}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-bold text-gray-600"
                >
                  Annuler
                </button>
              </>
            )}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

/** Consultation : galerie, champs réels, variantes, référence. */
function ViewBody({ product, variants }) {
  const images = Array.isArray(product.images) ? product.images : [];
  return (
    <div className="flex flex-col gap-3">
      {images.length > 0 ? (
        <div className="flex gap-1.5 overflow-x-auto">
          {images.slice(0, 8).map((url) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={url}
              src={url}
              alt=""
              className="h-20 w-20 shrink-0 rounded-xl border border-gray-100 object-cover"
            />
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-baseline gap-2">
        <p className="text-[15px] font-extrabold text-gray-900">{product.name}</p>
        <span
          className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${
            product.isActive ? "bg-emerald-100 text-emerald-700" : "bg-gray-200 text-gray-600"
          }`}
        >
          {product.isActive ? "En ligne" : "Hors ligne"}
        </span>
      </div>

      <p className="text-[11px] text-gray-500">
        {product.category}
        {product.subcategory ? ` · ${product.subcategory}` : ""} · stock {product.stock} ·{" "}
        {product.sold} vendu(s)
      </p>

      <div className="flex items-baseline gap-2">
        <span className="text-[14px] font-extrabold text-gray-900">
          {Math.round(product.price).toLocaleString("fr-FR")} FCFA
        </span>
        {product.oldPrice ? (
          <span className="text-[11px] text-gray-400 line-through">
            {Math.round(product.oldPrice).toLocaleString("fr-FR")} FCFA
          </span>
        ) : null}
      </div>

      {product.description ? (
        <p className="whitespace-pre-line text-[11.5px] leading-5 text-gray-600">
          {product.description}
        </p>
      ) : (
        <p className="text-[11px] italic text-gray-400">Aucune description.</p>
      )}

      {variants.length > 0 ? (
        <div className="rounded-xl border border-gray-100">
          <p className="border-b border-gray-100 px-3 py-1.5 text-[11px] font-extrabold text-gray-700">
            Variantes ({variants.length})
          </p>
          <ul className="divide-y divide-gray-50">
            {variants.map((variant) => (
              <li key={variant.id} className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
                <span className="flex-1 truncate font-semibold text-gray-800">
                  {variant.label || "—"}
                </span>
                <span className="text-gray-500">
                  {Math.round(variant.price ?? product.price).toLocaleString("fr-FR")} F
                </span>
                <span className={variant.stock > 0 ? "text-gray-500" : "font-bold text-red-600"}>
                  {variant.stock > 0 ? variant.stock : "rupture"}
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    variant.isActive ? "bg-emerald-400" : "bg-gray-300"
                  }`}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-[11px] text-gray-400">
          Aucune variante : le produit s’achète tel quel.
        </p>
      )}

      <p className="text-[10px] text-gray-400">Référence : {String(product.id).slice(0, 8)}</p>
    </div>
  );
}

/** Édition : valeurs réelles préremplies ; rien n'est écrit sans confirmation. */
function EditBody({ form, setForm }) {
  const text = (label, key) => (
    <label className="flex flex-col gap-1 text-[11px] font-bold text-gray-600">
      {label}
      <input
        value={form[key] ?? ""}
        onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
        className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-normal text-gray-800 outline-none focus:border-orange-300"
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {text("Nom", "name")}
      <label className="flex flex-col gap-1 text-[11px] font-bold text-gray-600">
        Description
        <textarea
          value={form.description ?? ""}
          onChange={(event) =>
            setForm((current) => ({ ...current, description: event.target.value }))
          }
          rows={4}
          className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-normal text-gray-800 outline-none focus:border-orange-300"
        />
      </label>
      {text("Catégorie", "category")}

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-bold text-gray-600">
          Prix (FCFA)
          <input
            type="number"
            value={form.price ?? ""}
            onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
            className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-normal text-gray-800 outline-none focus:border-orange-300"
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-bold text-gray-600">
          Prix barré
          <input
            type="number"
            value={form.oldPrice ?? ""}
            onChange={(event) =>
              setForm((current) => ({ ...current, oldPrice: event.target.value }))
            }
            className="rounded-xl border border-gray-200 px-3 py-2 text-[12px] font-normal text-gray-800 outline-none focus:border-orange-300"
          />
        </label>
      </div>

      <div className="rounded-xl border border-gray-100 p-2.5">
        <p className="text-[11px] font-bold text-gray-600">Stock</p>
        <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
          <label className="flex items-center gap-1 font-semibold text-gray-700">
            <input
              type="radio"
              checked={form.stockMode !== "set"}
              onChange={() => setForm((current) => ({ ...current, stockMode: "add" }))}
            />
            Ajouter / retirer
          </label>
          <label className="flex items-center gap-1 font-semibold text-gray-700">
            <input
              type="radio"
              checked={form.stockMode === "set"}
              onChange={() => setForm((current) => ({ ...current, stockMode: "set" }))}
            />
            Remplacer
          </label>
        </div>
        <input
          type="number"
          value={form.stock ?? ""}
          onChange={(event) => setForm((current) => ({ ...current, stock: event.target.value }))}
          className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2 text-[12px] text-gray-800 outline-none focus:border-orange-300"
        />
        <p className="mt-1 text-[10px] text-gray-400">
          {form.stockMode === "set"
            ? "Le stock sera REMPLACÉ par cette valeur."
            : "La quantité sera AJOUTÉE au stock existant (négatif pour retirer)."}
        </p>
      </div>
    </div>
  );
}

/** Éditeur d'attributs/valeurs (3 attributs max, 20 valeurs max). */
function VariantBody({ attributes, setAttributes, existing }) {
  return (
    <div className="flex flex-col gap-2.5">
      {attributes.map((attribute, index) => (
        <div key={`attr-${index}`} className="rounded-xl border border-gray-100 p-2.5">
          <div className="flex gap-2">
            <input
              value={attribute.name}
              onChange={(event) =>
                setAttributes((current) =>
                  current.map((entry, position) =>
                    position === index ? { ...entry, name: event.target.value } : entry,
                  ),
                )
              }
              placeholder="Attribut (Taille, Couleur…)"
              className="flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-[11.5px] font-bold text-gray-800 outline-none focus:border-orange-300"
            />
            <button
              type="button"
              onClick={() => setAttributes((current) => current.filter((_, p) => p !== index))}
              className="rounded-lg border border-gray-200 px-2 text-[11px] font-bold text-gray-500"
            >
              Retirer
            </button>
          </div>
          <input
            value={(attribute.values ?? []).join(", ")}
            onChange={(event) =>
              setAttributes((current) =>
                current.map((entry, position) =>
                  position === index
                    ? {
                        ...entry,
                        values: event.target.value
                          .split(",")
                          .map((value) => value.trim())
                          .filter(Boolean)
                          .slice(0, MAX_VALUES),
                      }
                    : entry,
                ),
              )
            }
            placeholder="Valeurs séparées par des virgules : S, M, L"
            className="mt-1.5 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-[11.5px] text-gray-800 outline-none focus:border-orange-300"
          />
        </div>
      ))}

      {attributes.length < 3 ? (
        <button
          type="button"
          onClick={() => setAttributes((current) => [...current, { name: "", values: [] }])}
          className="rounded-xl border border-dashed border-orange-300 px-3 py-2 text-[11.5px] font-extrabold text-orange-700"
        >
          + Ajouter un attribut
        </button>
      ) : null}

      <p className="text-[10px] text-gray-400">
        Les combinaisons sont générées côté serveur ; les variantes existantes sont mises à jour,
        jamais dupliquées, et leur stock n’est pas remis à zéro.
      </p>

      {existing.length > 0 ? (
        <p className="text-[10.5px] text-gray-500">
          {existing.length} variante(s) déjà enregistrée(s).
        </p>
      ) : null}
    </div>
  );
}
