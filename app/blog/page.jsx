"use client";

/**
 * IBXpress – Blog (données RÉELLES).
 *
 * AVANT : six articles et cinq catégories étaient CODÉS EN DUR dans cette page
 * (`MOCK_POSTS`, `MOCK_CATEGORIES`), avec des compteurs de vues inventés.
 * MAINTENANT : les articles viennent de `GET /api/blog/posts`, donc de la table
 * `blog_posts` (migration 105), publiés depuis l'administration. Aucune donnée
 * n'est inventée : sans article publié, la page affiche un état vide explicite.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import { formatNumber } from "../lib/formatNumber";

/** Date lisible ; `null` si la valeur est absente ou invalide (jamais inventée). */
function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function BlogPage() {
  const [posts, setPosts] = useState([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [visible, setVisible] = useState(6);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/blog/posts?limit=60", { cache: "no-store" });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(payload?.error || "Le blog est momentanément indisponible.");
        setPosts([]);
        return;
      }

      setAvailable(payload?.available !== false);
      setPosts(Array.isArray(payload?.posts) ? payload.posts : []);
    } catch {
      setError("Serveur injoignable : vérifiez votre connexion.");
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /** Catégories réelles : uniquement celles qui ont au moins un article publié. */
  const categories = useMemo(() => {
    const seen = new Set();
    for (const post of posts) {
      if (post.category) seen.add(post.category);
    }
    return [...seen].sort((a, b) => a.localeCompare(b, "fr"));
  }, [posts]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return posts.filter((post) => {
      const matchCategory = !category || post.category === category;
      const matchSearch =
        needle.length === 0 ||
        String(post.title).toLowerCase().includes(needle) ||
        String(post.excerpt ?? "").toLowerCase().includes(needle);
      return matchCategory && matchSearch;
    });
  }, [posts, search, category]);

  const featured = filtered[0] ?? null;
  const rest = filtered.slice(1, visible);

  return (
    <MainLayout>
      {/* Hero */}
      <div className="relative bg-gradient-to-r from-orange-600 to-orange-500 py-16 md:py-24 overflow-hidden">
        <div className="absolute inset-0 opacity-15">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="https://images.pexels.com/photos/6995128/pexels-photo-6995128.jpeg?auto=compress&w=1200&q=80"
            alt=""
            className="w-full h-full object-cover"
          />
        </div>
        <div className="relative max-w-4xl mx-auto px-4 text-center z-10">
          <span className="inline-flex items-center gap-2 bg-white/20 text-white text-sm font-semibold px-4 py-1.5 rounded-full mb-6">
            <span className="material-icons text-base" aria-hidden="true">newspaper</span>
            Le blog IBXpress
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold text-white mb-4">
            Conseils &amp; tendances
            <br />
            e-commerce
          </h1>
          <p className="text-orange-100 text-lg mb-8">
            Développez votre activité grâce aux conseils de nos experts
          </p>

          <div className="relative max-w-xl mx-auto">
            <span className="material-icons absolute left-4 top-3 text-gray-400" aria-hidden="true">
              search
            </span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un article…"
              className="w-full pl-12 pr-4 py-3 rounded-full bg-white text-gray-800 shadow-lg focus:outline-none focus:ring-2 focus:ring-orange-300"
            />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-10">
        {loading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(6)].map((_, index) => (
              <div key={index} className="bg-white rounded-2xl border border-gray-100 overflow-hidden animate-pulse">
                <div className="aspect-video bg-gray-100" />
                <div className="p-5 flex flex-col gap-2">
                  <div className="h-3 w-20 bg-gray-100 rounded-full" />
                  <div className="h-4 w-3/4 bg-gray-100 rounded-full" />
                  <div className="h-3 w-full bg-gray-50 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && error.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 mb-8">
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-2 text-xs font-bold text-red-700 underline"
            >
              Réessayer
            </button>
          </div>
        )}

        {!loading && !error && !available && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
            <span className="material-icons text-4xl text-amber-500 mb-2 block" aria-hidden="true">
              construction
            </span>
            <h2 className="font-bold text-amber-900 mb-1">Le blog n&apos;est pas encore activé</h2>
            <p className="text-sm text-amber-800">
              Les articles ne sont pas encore publiés. Revenez bientôt.
            </p>
          </div>
        )}


        {!loading && available && (
          <>
            {/* Catégories réelles */}
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-10">
                <button
                  type="button"
                  onClick={() => setCategory("")}
                  className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                    !category
                      ? "bg-orange-500 text-white"
                      : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"
                  }`}
                >
                  Tous
                </button>
                {categories.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => setCategory(entry === category ? "" : entry)}
                    className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                      category === entry
                        ? "bg-orange-500 text-white"
                        : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"
                    }`}
                  >
                    {entry}
                  </button>
                ))}
              </div>
            )}

            {/* Article à la une */}
            {featured && !search && !category && (
              <Link
                href={`/blog/${featured.slug}`}
                className="group block bg-white rounded-3xl overflow-hidden border border-gray-100 hover:shadow-xl transition-all mb-10"
              >
                <div className="grid grid-cols-1 md:grid-cols-2">
                  <div className="aspect-video md:aspect-auto overflow-hidden bg-gray-50">
                    {featured.coverImageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={featured.coverImageUrl}
                        alt={featured.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    )}
                  </div>
                  <div className="p-8 flex flex-col justify-center">
                    {featured.category && (
                      <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-3 py-1 rounded-full mb-4 self-start">
                        {featured.category}
                      </span>
                    )}
                    <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 mb-4 group-hover:text-orange-500 transition-colors">
                      {featured.title}
                    </h2>
                    {featured.excerpt && (
                      <p className="text-gray-500 line-clamp-3 mb-6">{featured.excerpt}</p>
                    )}
                    <div className="flex items-center gap-4 text-sm text-gray-400 flex-wrap">
                      <span className="flex items-center gap-1">
                        <span className="material-icons text-base" aria-hidden="true">person</span>
                        {featured.authorName}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="material-icons text-base" aria-hidden="true">visibility</span>
                        {formatNumber(featured.views)}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="material-icons text-base" aria-hidden="true">schedule</span>
                        {featured.readingMinutes} min de lecture
                      </span>
                      {featured.publishedAt && (
                        <span className="flex items-center gap-1">
                          <span className="material-icons text-base" aria-hidden="true">event</span>
                          {formatDate(featured.publishedAt)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            )}


            {/* Grille */}
            {filtered.length === 0 ? (
              <div className="text-center py-20">
                <span
                  className="material-icons text-5xl text-gray-300 mb-4 block"
                  aria-hidden="true"
                >
                  {posts.length === 0 ? "article" : "search_off"}
                </span>
                <h3 className="text-xl font-bold text-gray-700 mb-2">
                  {posts.length === 0 ? "Aucun article publié" : "Aucun article trouvé"}
                </h3>
                <p className="text-gray-400">
                  {posts.length === 0
                    ? "Les articles du blog apparaîtront ici dès leur publication."
                    : "Essayez un autre terme ou une autre catégorie."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {rest.map((post) => (
                  <Link
                    key={post.id}
                    href={`/blog/${post.slug}`}
                    className="group bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-lg hover:border-orange-200 transition-all"
                  >
                    <div className="aspect-video overflow-hidden bg-gray-50">
                      {post.coverImageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={post.coverImageUrl}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          loading="lazy"
                        />
                      )}
                    </div>
                    <div className="p-5">
                      {post.category && (
                        <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-2.5 py-1 rounded-full mb-3">
                          {post.category}
                        </span>
                      )}
                      <h3 className="font-bold text-gray-900 mb-2 group-hover:text-orange-500 transition-colors line-clamp-2">
                        {post.title}
                      </h3>
                      {post.excerpt && (
                        <p className="text-gray-500 text-sm line-clamp-2 mb-4">{post.excerpt}</p>
                      )}
                      <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                        <span className="flex items-center gap-1">
                          <span className="material-icons text-sm" aria-hidden="true">visibility</span>
                          {formatNumber(post.views)}
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="material-icons text-sm" aria-hidden="true">schedule</span>
                          {post.readingMinutes} min
                        </span>
                        {(post.tags ?? []).slice(0, 2).map((tag) => (
                          <span key={tag} className="bg-gray-100 px-2 py-0.5 rounded-full">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {visible < filtered.length && (
              <div className="flex justify-center mt-10">
                <button
                  type="button"
                  onClick={() => setVisible((current) => current + 6)}
                  className="px-8 py-3 bg-white border-2 border-orange-300 text-orange-500 font-bold rounded-full hover:bg-orange-50 transition-colors"
                >
                  Voir plus d&apos;articles
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </MainLayout>
  );
}

