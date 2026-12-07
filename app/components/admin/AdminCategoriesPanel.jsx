"use client";

/**
 * IBXpress – Administration : CATÉGORIES ET SOUS-CATÉGORIES.
 *
 * Les catégories ne sont plus codées dans un fichier : elles vivent dans
 * `categories` / `subcategories` (migration 136). Ici, l'administration peut :
 *   · ajouter une catégorie principale ou une sous-catégorie ;
 *   · renommer, activer / désactiver ;
 *   · déposer un visuel qui part DIRECTEMENT vers le stockage (le fichier ne
 *     transite pas par l'API) et qui s'affiche aussitôt ;
 *   · supprimer (une catégorie contenant des sous-catégories est protégée).
 *
 * Aucune mention du fournisseur de stockage n'apparaît : erreurs génériques.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { uploadToStorage } from "../../lib/storage/clientUpload";

const UPLOAD_ERROR = "Impossible d'envoyer l'image. Réessayez.";
const SAVE_ERROR = "Enregistrement impossible. Réessayez dans un instant.";

function Thumb({ url, size = 44 }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      style={{ width: size, height: size }}
      className="rounded-lg object-cover bg-gray-100"
    />
  ) : (
    <div
      style={{ width: size, height: size }}
      className="rounded-lg bg-gray-100 flex items-center justify-center"
    >
      <span className="material-icons text-gray-400 text-base" aria-hidden="true">
        image
      </span>
    </div>
  );
}

export default function AdminCategoriesPanel() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const [openId, setOpenId] = useState(null);
  const [newCategory, setNewCategory] = useState("");
  const [newSub, setNewSub] = useState({ categoryId: "", name: "" });
  const [renaming, setRenaming] = useState({ id: null, value: "" });

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/categories");
    if (!result.ok) {
      setError(result.error ?? "Catégories illisibles.");
      setCategories([]);
    } else {
      setError("");
      setCategories(result.data?.categories ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (message) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 2500);
  };

  const post = async (body, success) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/categories", { method: "POST", body });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? SAVE_ERROR);
      return false;
    }
    setError("");
    flash(success);
    await load();
    return true;
  };

  const patch = async (body) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/categories", { method: "PATCH", body });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? SAVE_ERROR);
      return false;
    }
    setError("");
    await load();
    return true;
  };

  const uploadImage = async (type, id, file) => {
    if (!file) return;
    setBusy(true);
    const uploaded = await uploadToStorage({ file, scope: "blog_image" });
    if (!uploaded.ok || !uploaded.publicUrl) {
      setBusy(false);
      /* Générique : jamais le nom du fournisseur de stockage. */
      setError(UPLOAD_ERROR);
      return;
    }
    setBusy(false);
    if (await patch({ type, id, imageUrl: uploaded.publicUrl })) flash("Visuel mis à jour.");
  };

  const remove = async (type, id) => {
    setBusy(true);
    const query = `?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
    const result = await deliveryApiFetch(`/api/admin/categories${query}`, { method: "DELETE" });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Suppression impossible.");
      return;
    }
    setError("");
    flash("Élément supprimé.");
    await load();
  };

  const totalSubs = categories.reduce((sum, entry) => sum + entry.subcategories.length, 0);


  return (
    <div className="flex flex-col gap-4">
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-bold text-gray-900">Catégories et sous-catégories</h2>
            <p className="text-xs text-gray-500 mt-1">
              {categories.length} catégorie(s) · {totalSubs} sous-catégorie(s) · visuel facultatif
            </p>
          </div>
          <button
            onClick={() => void load()}
            className="text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50"
          >
            Actualiser
          </button>
        </div>

        {error && (
          <p className="mt-3 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
            {notice}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[180px]">
            <label className="text-[11px] font-bold text-gray-500 uppercase">
              Nouvelle catégorie
            </label>
            <input
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              placeholder="Ex. : Instruments de musique"
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
            />
          </div>
          <button
            onClick={async () => {
              if (await post({ type: "category", name: newCategory.trim() }, "Catégorie ajoutée.")) {
                setNewCategory("");
              }
            }}
            disabled={busy || newCategory.trim().length < 2}
            className="bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white text-sm font-bold px-4 py-2 rounded-xl"
          >
            Ajouter
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Chargement…</p>
      ) : categories.length === 0 ? (
        <p className="text-sm text-gray-500">
          Aucune catégorie en base. Appliquez la migration 136, puis actualisez.
        </p>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-100">
          {categories.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              open={openId === category.id}
              busy={busy}
              renaming={renaming}
              setRenaming={setRenaming}
              onToggle={() => setOpenId(openId === category.id ? null : category.id)}
              onPatch={patch}
              onRemove={remove}
              onUpload={uploadImage}
              newSub={newSub}
              setNewSub={setNewSub}
              onCreateSub={async () => {
                if (
                  await post(
                    { type: "subcategory", categoryId: category.id, name: newSub.name.trim() },
                    "Sous-catégorie ajoutée.",
                  )
                ) {
                  setNewSub({ categoryId: category.id, name: "" });
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Ligne d'une catégorie : visuel, renommage, activation, sous-catégories. */
function CategoryRow({
  category,
  open,
  busy,
  renaming,
  setRenaming,
  onToggle,
  onPatch,
  onRemove,
  onUpload,
  newSub,
  setNewSub,
  onCreateSub,
}) {
  const isRenaming = renaming.id === category.id;

  return (
    <div className="p-4">
      <div className="flex items-center gap-3 flex-wrap">
        <Thumb url={category.imageUrl} />
        <div className="flex-1 min-w-[140px]">
          {isRenaming ? (
            <div className="flex items-center gap-2">
              <input
                value={renaming.value}
                onChange={(event) => setRenaming({ id: category.id, value: event.target.value })}
                className="rounded-lg border border-gray-200 px-2 py-1 text-sm"
              />
              <button
                onClick={async () => {
                  if (await onPatch({ type: "category", id: category.id, name: renaming.value })) {
                    setRenaming({ id: null, value: "" });
                  }
                }}
                className="text-xs font-bold text-white bg-red-500 px-2 py-1 rounded-lg"
              >
                OK
              </button>
              <button
                onClick={() => setRenaming({ id: null, value: "" })}
                className="text-xs text-gray-500"
              >
                Annuler
              </button>
            </div>
          ) : (
            <>
              <p className="font-bold text-gray-900 text-sm">{category.name}</p>
              <p className="text-[11px] text-gray-500">
                {category.id} · {category.subcategories.length} sous-catégorie(s)
                {category.isActive ? "" : " · désactivée"}
              </p>
            </>
          )}
        </div>

        <label className="text-xs font-bold text-gray-600 border border-gray-200 px-3 py-1.5 rounded-xl cursor-pointer hover:bg-gray-50">
          Visuel
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void onUpload("category", category.id, file);
            }}
          />
        </label>
        <button
          onClick={() => setRenaming({ id: category.id, value: category.name })}
          className="text-xs font-bold text-gray-600 border border-gray-200 px-3 py-1.5 rounded-xl hover:bg-gray-50"
        >
          Renommer
        </button>
        <button
          onClick={() => void onPatch({ type: "category", id: category.id, isActive: !category.isActive })}
          className="text-xs font-bold text-gray-600 border border-gray-200 px-3 py-1.5 rounded-xl hover:bg-gray-50"
        >
          {category.isActive ? "Désactiver" : "Activer"}
        </button>
        <button
          onClick={onToggle}
          className="text-xs font-bold text-red-600 border border-red-200 px-3 py-1.5 rounded-xl hover:bg-red-50"
        >
          {open ? "Fermer" : "Sous-catégories"}
        </button>
        <button
          onClick={() => void onRemove("category", category.id)}
          className="text-xs font-bold text-gray-400 hover:text-red-600"
          title="Supprimer (refusé si des sous-catégories existent)"
        >
          Supprimer
        </button>
      </div>

      {open && (
        <div className="mt-3 pl-3 border-l-2 border-red-100 flex flex-col gap-2">
          {category.subcategories.length === 0 && (
            <p className="text-xs text-gray-400">Aucune sous-catégorie pour l&apos;instant.</p>
          )}
          {category.subcategories.map((sub) => (
            <div key={sub.id} className="flex items-center gap-2 flex-wrap">
              <Thumb url={sub.imageUrl} size={32} />
              <span className="text-sm text-gray-800 flex-1 min-w-[120px]">{sub.name}</span>
              <label className="text-[11px] font-bold text-gray-600 border border-gray-200 px-2 py-1 rounded-lg cursor-pointer hover:bg-gray-50">
                Visuel
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void onUpload("subcategory", sub.id, file);
                  }}
                />
              </label>
              <button
                onClick={() => void onRemove("subcategory", sub.id)}
                className="text-[11px] font-bold text-red-600 hover:underline"
              >
                Supprimer
              </button>
            </div>
          ))}

          <div className="flex items-center gap-2 mt-1">
            <input
              value={newSub.categoryId === category.id ? newSub.name : ""}
              onChange={(event) => setNewSub({ categoryId: category.id, name: event.target.value })}
              placeholder="Nouvelle sous-catégorie…"
              className="flex-1 min-w-[140px] rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
            />
            <button
              onClick={() => void onCreateSub()}
              disabled={busy || newSub.categoryId !== category.id || newSub.name.trim().length < 2}
              className="text-xs font-bold bg-red-500 hover:bg-red-600 disabled:bg-gray-200 text-white px-3 py-1.5 rounded-lg"
            >
              Ajouter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

