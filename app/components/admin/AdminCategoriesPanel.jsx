"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
import { useCallback, useEffect, useState } from "react";

import {
  deliveryApiFetch,
  deliveryApiUpload,
} from "../../lib/delivery/clientApi";
const details = (f) =>
  (f.key.includes("/manual-") ? "Manuelle" : "Générée") +
  " · 256 × 256 · " +
  (f.size / 1024).toFixed(1) +
  " Ko";

const UPLOAD_ERROR = "Impossible d'envoyer l'image. Réessayez.";
const SAVE_ERROR = "Enregistrement impossible. Réessayez dans un instant.";

function Thumb({ url, size = 44 }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      style={{ width: size, height: size }}
      loading="lazy"
      className="mx-auto rounded-lg object-contain bg-gray-100"
    />
  ) : (
    <div
      style={{ width: size, height: size }}
      className="rounded-lg bg-gray-100 flex items-center justify-center"
    >
      <span
        className="material-icons text-gray-400 text-base"
        aria-hidden="true"
      >
        image
      </span>
    </div>
  );
}

export default function AdminCategoriesPanel() {
  const [categories, setCategories] = useState([]);
  const [gallery, setGallery] = useState({ files: [], quote: null });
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
    const assets = await deliveryApiFetch("/api/admin/categories/images");
    if (assets.ok) setGallery(assets.data);
    else setError(assets.error || "Galerie indisponible");
    window.dispatchEvent(new Event("catalog-change"));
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
    const result = await deliveryApiFetch("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? SAVE_ERROR);
      return false;
    }
    setError("");
    flash(success);notifyAdminResult(success);
    await load();
    return true;
  };

  const patch = async (body) => {
    setBusy(true);
    const result = await deliveryApiFetch("/api/admin/categories", {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? SAVE_ERROR);
      return false;
    }
    setError("");
    await load();
    return true;
  };

  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState(false);

  const [progress, setProgress] = useState("");
  const [failed, setFailed] = useState([]);
  const [draft, setDraft] = useState(null);
  const [showGallery, setShowGallery] = useState(false);
  const entries = categories.flatMap((c) => [c, ...c.subcategories]);
  const matches = (item) =>
    item.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!missing || !item.imageUrl);
  const visible = categories.filter(
    (c) => matches(c) || c.subcategories.some(matches),
  );
  const filesFor = (item) => {
    const prefix =
      "categories/" +
      (item.categoryId || item.id) +
      "/" +
      (item.categoryId ? item.id : "cover") +
      "/";
    return gallery.files.filter((f) => f.key.startsWith(prefix));
  };
  const empty = entries.filter((e) => !e.imageUrl && !filesFor(e).length);
  const formFor = (item) => {
    const data = new FormData();
    data.set("type", item.categoryId ? "subcategory" : "category");
    data.set("id", item.id);
    data.set("previous", item.imageUrl || "");
    return data;
  };
  const uploadImage = (type, id, file) => {
    if (!file) return;
    if (file.size > 4194304) return setError("Image de 4 Mo maximum.");
    const item = entries.find(
      (e) => e.id === id && Boolean(e.categoryId) === (type === "subcategory"),
    );
    setDraft({ item, file, url: URL.createObjectURL(file) });
  };
  useEffect(
    () => () => {
      if (draft?.file) URL.revokeObjectURL(draft.url);
    },
    [draft],
  );
  const save = async () => {
    const data = formFor(draft.item);
    if (draft.file) data.set("file", draft.file);
    else data.set("url", draft.url);
    setBusy(true);
    const result = await deliveryApiUpload(
      "/api/admin/categories/images",
      data,
    );
    setBusy(false);
    if (!result.ok) return setError(result.error || UPLOAD_ERROR);
    setDraft(null);
    flash("Visuel mis à jour.");notifyAdminResult("Visuel mis à jour.");
    await load();
  };
  const generate = async (items) => {
    const cost = gallery.quote;
    if (
      !cost ||
      !items.length ||
      busy ||
      !window.confirm(
        "Générer " +
          items.length +
          " aperçu(s) avec " +
          cost.model +
          " pour environ " +
          (items.length * cost.usd).toFixed(4) +
          " USD ? Chaque remplacement sera à valider.",
      )
    )
      return;
    setBusy(true);
    const errors = [];
    let lastError = "";
    for (const [index, item] of items.entries()) {
      setProgress(index + 1 + " / " + items.length + " · " + item.name);
      const form = formFor(item);
      form.set("generate", "yes");
      form.set(
        "versions",
        JSON.stringify(
          filesFor(item)
            .map((v) => v.key)
            .sort(),
        ),
      );
      form.set("approval", JSON.stringify(cost));
      if (item.imageUrl) form.set("replace", "yes");
      const result = await deliveryApiUpload(
        "/api/admin/categories/images",
        form,
      );
      if (!result.ok) {
        errors.push(item);
        lastError = result.error || UPLOAD_ERROR;
      } else if (items.length === 1) setDraft({ item, url: result.data.url });
    }
    setFailed(errors);
    setProgress(
      errors.length
        ? errors.length + " échec(s) · " + lastError
        : "Aperçus disponibles dans la galerie R2",
    );
    setShowGallery(true);
    setBusy(false);
    await load();
  };
  const toolsFor = (item) => {
    const type = item.categoryId ? "subcategory" : "category";
    const versions = filesFor(item);
    const current = versions.find((f) => f.url === item.imageUrl);
    return (
      <div className="flex gap-2 items-center flex-wrap text-xs text-gray-600">
        <button
          onClick={() => setDraft({ item, url: item.imageUrl })}
          disabled={!item.imageUrl}
        >
          {current ? details(current) : item.imageUrl ? "Aperçu" : "Sans image"}
        </button>
        <label>
          Ordre{" "}
          <input
            className="w-14 rounded border p-1"
            type="number"
            min="0"
            defaultValue={item.position}
            onBlur={(e) => {
              const position = e.target.valueAsNumber;
              if (position >= 0 && position !== item.position)
                void patch({ type, id: item.id, position });
            }}
          />
        </label>
        {item.categoryId && (
          <button
            onClick={() => {
              const name = window.prompt("Nom", item.name)?.trim();
              if (name && name !== item.name)
                void patch({ type, id: item.id, name });
            }}
          >
            Renommer
          </button>
        )}
        {gallery.quote && (
          <button disabled={busy} onClick={() => generate([item])}>
            {item.imageUrl ? "Régénérer" : "Générer"}
          </button>
        )}
        {versions
          .filter((f) => f !== current)
          .map((f) => (
            <button key={f.key} onClick={() => setDraft({ item, url: f.url })}>
              <Thumb url={f.url} />
              Voir version
            </button>
          ))}
      </div>
    );
  };

  const remove = async (type, id) => {
    setBusy(true);
    const query = `?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
    const result = await deliveryApiFetch(`/api/admin/categories${query}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Suppression impossible.");
      return;
    }
    setError("");
    flash("Élément supprimé.");notifyAdminResult("Élément supprimé.");
    await load();
  };

  const totalSubs = categories.reduce(
    (sum, entry) => sum + entry.subcategories.length,
    0,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 text-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher un rayon"
          className="border rounded-lg p-2"
        />
        <label>
          <input
            type="checkbox"
            checked={missing}
            onChange={(e) => setMissing(e.target.checked)}
          />{" "}
          Sans image ({entries.filter((e) => !e.imageUrl).length})
        </label>
        <button onClick={() => setShowGallery(!showGallery)}>
          Galerie R2 ({gallery.files.length})
        </button>
        {gallery.quote ? (
          <button
            disabled={busy || !empty.length}
            onClick={() => generate(empty)}
          >
            Générer les manquantes ({empty.length})
          </button>
        ) : (
          <span>IA indisponible ou tarif non configuré</span>
        )}
        {failed.length > 0 && (
          <button disabled={busy} onClick={() => generate(failed)}>
            Relancer les échecs
          </button>
        )}
        <span aria-live="polite">{progress}</span>
      </div>
      {showGallery && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 max-h-96 overflow-auto">
          {entries.filter(matches).flatMap((item) =>
            filesFor(item).map((file) => (
              <button
                key={file.key}
                className="bg-white rounded-lg p-3 text-xs"
                onClick={() => setDraft({ item, url: file.url })}
              >
                <Thumb url={file.url} size={84} />
                {item.name} · {details(file)} ·{" "}
                {file.url === item.imageUrl ? "Actuelle" : "Version"}
                {file.lastModified
                  ? " · " + new Date(file.lastModified).toLocaleDateString()
                  : ""}
              </button>
            )),
          )}
        </div>
      )}
      {draft && (
        <div
          className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl p-6 text-center">
            <h3>{draft.item.name}</h3>
            <Thumb url={draft.url} size={256} />
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} onClick={() => setDraft(null)}>
              Fermer
            </button>
            {draft.item.imageUrl !== draft.url && (
              <button
                className="ml-4 text-orange-600 font-bold"
                disabled={busy}
                onClick={save}
              >
                Utiliser cette version
              </button>
            )}
          </div>
        </div>
      )}
      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-bold text-gray-900">
              Catégories et sous-catégories
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              {categories.length} catégorie(s) · {totalSubs} sous-catégorie(s) ·
              visuel facultatif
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
              if (
                await post(
                  { type: "category", name: newCategory.trim() },
                  "Catégorie ajoutée.",
                )
              ) {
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
          {visible.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              toolsFor={toolsFor}
              matches={matches}
              open={openId === category.id || Boolean(query) || missing}
              busy={busy}
              renaming={renaming}
              setRenaming={setRenaming}
              onToggle={() =>
                setOpenId(openId === category.id ? null : category.id)
              }
              onPatch={patch}
              onRemove={remove}
              onUpload={uploadImage}
              newSub={newSub}
              setNewSub={setNewSub}
              onCreateSub={async () => {
                if (
                  await post(
                    {
                      type: "subcategory",
                      categoryId: category.id,
                      name: newSub.name.trim(),
                    },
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
  toolsFor,
  matches,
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
        {toolsFor(category)}
        <div className="flex-1 min-w-[140px]">
          {isRenaming ? (
            <div className="flex items-center gap-2">
              <input
                value={renaming.value}
                onChange={(event) =>
                  setRenaming({ id: category.id, value: event.target.value })
                }
                className="rounded-lg border border-gray-200 px-2 py-1 text-sm"
              />
              <button
                onClick={async () => {
                  if (
                    await onPatch({
                      type: "category",
                      id: category.id,
                      name: renaming.value,
                    })
                  ) {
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
                {category.id} · {category.subcategories.length}{" "}
                sous-catégorie(s)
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
          onClick={() =>
            void onPatch({
              type: "category",
              id: category.id,
              isActive: !category.isActive,
            })
          }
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
            <p className="text-xs text-gray-400">
              Aucune sous-catégorie pour l&apos;instant.
            </p>
          )}
          {category.subcategories
            .filter((s) => matches(s) || matches(category))
            .map((sub) => (
              <div key={sub.id} className="flex items-center gap-2 flex-wrap">
                <Thumb url={sub.imageUrl} size={32} />
                {toolsFor(sub)}
                <span className="text-sm text-gray-800 flex-1 min-w-[120px]">
                  {sub.name}
                </span>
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
              onChange={(event) =>
                setNewSub({ categoryId: category.id, name: event.target.value })
              }
              placeholder="Nouvelle sous-catégorie…"
              className="flex-1 min-w-[140px] rounded-lg border border-gray-200 px-2 py-1.5 text-sm"
            />
            <button
              onClick={() => void onCreateSub()}
              disabled={
                busy ||
                newSub.categoryId !== category.id ||
                newSub.name.trim().length < 2
              }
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
