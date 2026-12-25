"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : BLOG.
 *
 * Le blog n'est plus une liste codée en dur : les articles vivent dans
 * `blog_posts` (migration 105) et sont écrits ici, par un administrateur.
 *
 * VISUEL : le fichier part DIRECTEMENT vers R2 (`blog/` du bucket public) via
 * `/api/storage/uploads` (scope `blog_image`, réservé à l'administration), puis
 * l'URL publique est enregistrée avec l'article. Aucune image n'est stockée en
 * base — seulement sa référence.
 *
 * Écritures : `POST/PATCH/DELETE /api/admin/blog/posts` (serveur, après
 * `requireAdmin`). Aucune clé anonyme ne peut publier un article.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import { uploadToStorage } from "../../lib/storage/clientUpload";

const EMPTY_FORM = {
  id: null,
  title: "",
  slug: "",
  category: "",
  excerpt: "",
  content: "",
  tags: "",
  coverImageUrl: "",
  coverObjectKey: "",
  status: "draft",
};

/** Aperçu local du slug (le serveur le recalcule : c'est lui qui fait foi). */
function previewSlug(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

export default function AdminBlogPanel() {
  const [posts, setPosts] = useState([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await deliveryApiFetch("/api/admin/blog/posts");
    setLoading(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setPosts([]);
      return;
    }

    setError("");
    setAvailable(result.data?.available !== false);
    setPosts(result.data?.posts || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setForm({ ...EMPTY_FORM });
    setNotice("");
    setError("");
  }

  function openEdit(post) {
    setForm({
      id: post.id,
      title: post.title,
      slug: post.slug,
      category: post.category ?? "",
      excerpt: post.excerpt ?? "",
      content: post.content,
      tags: (post.tags ?? []).join(", "),
      coverImageUrl: post.coverImageUrl ?? "",
      coverObjectKey: post.coverObjectKey ?? "",
      status: post.status,
    });
    setNotice("");
    setError("");
  }

  function update(field, value) {
    setForm((current) => (current ? { ...current, [field]: value } : current));
  }

  /** Envoi du visuel : direct vers R2, puis on garde l'URL publique + la clé. */
  async function uploadCover(file) {
    if (!file) return;
    setUploading(true);
    setNotice("");
    setError("");

    const result = await uploadToStorage({ file, scope: "blog_image" });
    setUploading(false);

    if (!result.ok) {
      setError(result.reason || "Envoi du visuel impossible.");
      return;
    }
    if (!result.publicUrl) {
      setError(
        "Le visuel est envoyé mais son adresse publique est indisponible : vérifiez CLOUDFLARE_R2_PUBLIC_URL.",
      );
      return;
    }

    setForm((current) =>
      current
        ? {
            ...current,
            coverImageUrl: result.publicUrl,
            coverObjectKey: result.objectKey ?? "",
          }
        : current,
    );
    setNotice("Visuel envoyé sur le stockage IBXpress.");
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setError("");
    setNotice("");

    const body = {
      title: form.title,
      slug: form.slug || previewSlug(form.title),
      category: form.category,
      excerpt: form.excerpt,
      content: form.content,
      tags: form.tags,
      coverImageUrl: form.coverImageUrl,
      coverObjectKey: form.coverObjectKey,
      status: form.status,
    };

    const result = form.id
      ? await deliveryApiFetch(`/api/admin/blog/posts/${form.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        })
      : await deliveryApiFetch("/api/admin/blog/posts", {
          method: "POST",
          body: JSON.stringify(body),
        });

    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setNotice(form.id ? "Article mis à jour." : "Article créé.");notifyAdminResult(form.id ? "Article mis à jour." : "Article créé.");
    setForm(null);
    await load();
  }

  async function toggleStatus(post) {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await deliveryApiFetch(`/api/admin/blog/posts/${post.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: post.status === "published" ? "draft" : "published",
      }),
    });
    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setNotice(
      post.status === "published" ? "Article repassé en brouillon." : "Article publié sur le blog.",
    );
    await load();
  }

  async function remove(post) {
    if (!window.confirm(`Supprimer définitivement « ${post.title} » ?`)) return;

    setBusy(true);
    setError("");
    setNotice("");

    const result = await deliveryApiFetch(`/api/admin/blog/posts/${post.id}`, { method: "DELETE" });
    setBusy(false);

    if (!result.ok) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setNotice("Article supprimé.");notifyAdminResult("Article supprimé.");
    if (form?.id === post.id) setForm(null);
    await load();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500" aria-hidden="true">rss_feed</span>
            Blog IBXpress
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Articles publiés depuis l&apos;administration. Visuels stockés dans R2 (dossier
            <code className="mx-1 px-1 bg-gray-100 rounded">blog/</code>du bucket public).
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold hover:bg-orange-600"
        >
          <span className="material-icons text-base" aria-hidden="true">add</span>
          Nouvel article
        </button>
      </div>

      {!available && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-bold text-amber-800">Blog pas encore activé en base</p>
          <p className="text-[11px] text-amber-700 mt-1">
            Exécutez <code className="px-1 bg-white rounded">prisma/sql/105_blog_posts.sql</code> dans
            Supabase : la table, les règles d&apos;accès et les articles de départ seront créés.
          </p>
        </div>
      )}

      {error.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl p-2">
          {error}
        </p>
      )}
      {notice.length > 0 && (
        <p className="mb-3 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2">
          {notice}
        </p>
      )}


      {/* ─── Formulaire ─────────────────────────────────────────────────────── */}
      {form && (
        <div className="mb-6 rounded-2xl border border-orange-200 bg-orange-50/40 p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-bold text-orange-800">
              {form.id ? "Modifier l'article" : "Nouvel article"}
            </p>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="text-xs font-bold text-gray-500 hover:text-gray-700"
            >
              Annuler
            </button>
          </div>

          <div className="flex flex-col gap-3">
            <label className="text-xs font-bold text-gray-600">
              Titre
              <input
                value={form.title}
                onChange={(event) => update("title", event.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                placeholder="Comment vendre mieux sur IBXpress"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-600">
                Adresse (slug)
                <input
                  value={form.slug}
                  onChange={(event) => update("slug", event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                  placeholder={previewSlug(form.title) || "comment-vendre-mieux"}
                />
              </label>
              <label className="text-xs font-bold text-gray-600">
                Catégorie
                <input
                  value={form.category}
                  onChange={(event) => update("category", event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                  placeholder="Marketing"
                />
              </label>
            </div>

            <label className="text-xs font-bold text-gray-600">
              Résumé (facultatif)
              <textarea
                value={form.excerpt}
                onChange={(event) => update("excerpt", event.target.value)}
                rows={2}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                placeholder="Une phrase qui donne envie de lire."
              />
            </label>

            <label className="text-xs font-bold text-gray-600">
              Contenu (une ligne vide = un paragraphe)
              <textarea
                value={form.content}
                onChange={(event) => update("content", event.target.value)}
                rows={8}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                placeholder="Écrivez l'article. Aucun HTML n'est nécessaire."
              />
            </label>


            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-600">
                Étiquettes (séparées par des virgules)
                <input
                  value={form.tags}
                  onChange={(event) => update("tags", event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                  placeholder="ventes, livraison"
                />
              </label>
              <label className="text-xs font-bold text-gray-600">
                Statut
                <select
                  value={form.status}
                  onChange={(event) => update("status", event.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="draft">Brouillon (invisible)</option>
                  <option value="published">Publié (visible sur /blog)</option>
                </select>
              </label>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-3">
              <p className="text-xs font-bold text-gray-600 mb-2">Visuel de couverture</p>
              <div className="flex items-center gap-3 flex-wrap">
                {form.coverImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={form.coverImageUrl}
                    alt="Visuel de l'article"
                    className="w-24 h-16 rounded-lg object-cover border border-gray-100"
                  />
                ) : (
                  <div className="w-24 h-16 rounded-lg bg-gray-50 border border-dashed border-gray-200 flex items-center justify-center">
                    <span className="material-icons text-gray-300" aria-hidden="true">image</span>
                  </div>
                )}
                <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200">
                  {uploading ? "Envoi…" : form.coverImageUrl ? "Changer" : "Choisir une image"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadCover(file);
                      event.target.value = "";
                    }}
                  />
                </label>
                {form.coverImageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      update("coverImageUrl", "");
                      update("coverObjectKey", "");
                    }}
                    className="text-xs font-bold text-red-600 hover:text-red-700"
                  >
                    Retirer
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-400 mt-2">
                JPEG, PNG, WebP ou GIF · 5 Mo maximum · stocké dans R2 (bucket public).
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy || uploading}
                className="px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? "Enregistrement…" : form.id ? "Enregistrer" : "Créer l'article"}
              </button>
              <span className="text-[11px] text-gray-500">
                Un article publié doit avoir un titre, un contenu et un visuel.
              </span>
            </div>
          </div>
        </div>
      )}


      {/* ─── Liste ──────────────────────────────────────────────────────────── */}
      {loading ? (
        <p className="text-sm text-gray-500">Chargement des articles…</p>
      ) : posts.length === 0 ? (
        <p className="text-sm text-gray-500">
          Aucun article pour le moment. « Nouvel article » crée le premier.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="pb-2 pr-3">Article</th>
                <th className="pb-2 pr-3">Catégorie</th>
                <th className="pb-2 pr-3">Statut</th>
                <th className="pb-2 pr-3">Lectures</th>
                <th className="pb-2 pr-3">Publié le</th>
                <th className="pb-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((post) => (
                <tr key={post.id} className="border-b border-gray-50 last:border-0 align-top">
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2">
                      {post.coverImageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={post.coverImageUrl}
                          alt=""
                          className="w-12 h-9 rounded-md object-cover border border-gray-100 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-9 rounded-md bg-gray-50 border border-dashed border-gray-200 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 line-clamp-1">{post.title}</p>
                        <p className="text-[11px] text-gray-400 font-mono line-clamp-1">
                          /blog/{post.slug}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-600">{post.category || "—"}</td>
                  <td className="py-3 pr-3">
                    <span
                      className={`text-[11px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${
                        post.status === "published"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {post.status === "published" ? "Publié" : "Brouillon"}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-600">
                    {Number(post.views).toLocaleString("fr-FR")}
                  </td>
                  <td className="py-3 pr-3 text-xs text-gray-500">
                    {formatDate(post.publishedAt)}
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openEdit(post)}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200"
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleStatus(post)}
                        disabled={busy}
                        className="px-2.5 py-1.5 rounded-lg bg-orange-50 text-orange-700 text-[11px] font-bold hover:bg-orange-100 disabled:opacity-50"
                      >
                        {post.status === "published" ? "Dépublier" : "Publier"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(post)}
                        disabled={busy}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 text-[11px] font-bold hover:bg-red-100 disabled:opacity-50"
                      >
                        Supprimer
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

