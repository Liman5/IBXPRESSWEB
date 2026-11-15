"use client";

/**
 * IBXpress – Blog : un article (données RÉELLES).
 *
 * AVANT : la page appelait `fetchBlogPostById` (qui renvoyait toujours `null`)
 * puis affichait un article FICTIF (« Le contenu de cet article est en cours de
 * chargement… ») — un faux contenu présenté comme un vrai article.
 * MAINTENANT : `GET /api/blog/posts/{slug}` renvoie l'article réellement publié,
 * ou une 404 explicite (« Article introuvable »).
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import { formatNumber } from "../../lib/formatNumber";

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function BlogPostPage() {
  const params = useParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError("");
      setMissing(false);

      if (!slug) {
        if (active) {
          setMissing(true);
          setLoading(false);
        }
        return;
      }

      try {
        const response = await fetch(`/api/blog/posts/${encodeURIComponent(slug)}`, {
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);

        if (!active) return;

        if (response.status === 404) {
          setPost(null);
          setMissing(true);
          return;
        }
        if (!response.ok) {
          setError(payload?.error || "Article momentanément indisponible.");
          setPost(null);
          return;
        }

        setPost(payload?.post ?? null);
        setMissing(!payload?.post);
      } catch {
        if (active) setError("Serveur injoignable : vérifiez votre connexion.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto px-4 py-16 animate-pulse">
          <div className="h-8 bg-gray-200 rounded-xl w-3/4 mb-4" />
          <div className="h-4 bg-gray-100 rounded-xl w-1/2 mb-10" />
          <div className="aspect-video bg-gray-200 rounded-3xl mb-8" />
          {[...Array(4)].map((_, index) => (
            <div key={index} className="h-4 bg-gray-100 rounded-xl mb-3" />
          ))}
        </div>
      </MainLayout>
    );
  }

  if (error.length > 0) {
    return (
      <MainLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <span className="material-icons text-5xl text-red-300 mb-4 block" aria-hidden="true">
            error_outline
          </span>
          <h1 className="text-2xl font-bold text-gray-900 mb-3">Article indisponible</h1>
          <p className="text-gray-500 mb-6">{error}</p>
          <Link
            href="/blog"
            className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors"
          >
            Retour au blog
          </Link>
        </div>
      </MainLayout>
    );
  }

  if (missing || !post) {
    return (
      <MainLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <span className="material-icons text-5xl text-gray-300 mb-4 block" aria-hidden="true">
            article
          </span>
          <h1 className="text-2xl font-bold text-gray-900 mb-3">Article introuvable</h1>
          <p className="text-gray-500 mb-6">
            Cet article n&apos;existe pas, a été retiré ou n&apos;est pas encore publié.
          </p>
          <Link
            href="/blog"
            className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors"
          >
            Retour au blog
          </Link>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <article className="max-w-3xl mx-auto px-4 py-10">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6 flex-wrap">
          <Link href="/" className="hover:text-orange-500 transition-colors">
            Accueil
          </Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <Link href="/blog" className="hover:text-orange-500 transition-colors">
            Blog
          </Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <span className="text-gray-800 font-medium line-clamp-1">{post.title}</span>
        </nav>

        {post.category && (
          <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-3 py-1 rounded-full mb-4">
            {post.category}
          </span>
        )}

        <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 mb-4 leading-tight">
          {post.title}
        </h1>

        <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 mb-8 pb-8 border-b border-gray-100">
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">person</span>
            {post.authorName}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">visibility</span>
            {formatNumber(post.views)} lectures
          </span>
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">schedule</span>
            {post.readingMinutes} min de lecture
          </span>
          {post.publishedAt && (
            <span className="flex items-center gap-1.5">
              <span className="material-icons text-base" aria-hidden="true">event</span>
              {formatDate(post.publishedAt)}
            </span>
          )}
        </div>

        {post.coverImageUrl && (
          <div className="aspect-video rounded-3xl overflow-hidden mb-10 shadow-md bg-gray-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={post.coverImageUrl} alt={post.title} className="w-full h-full object-cover" />
          </div>
        )}

        {/* Contenu : texte brut uniquement (une ligne = un paragraphe). */}
        <div className="prose prose-orange max-w-none text-gray-700 leading-relaxed text-base">
          {String(post.content ?? "")
            .split("\n")
            .map((paragraph, index) =>
              paragraph.trim().length === 0 ? (
                <div key={`spacer-${index}`} className="h-2" />
              ) : (
                <p key={index} className="mb-4">
                  {paragraph}
                </p>
              ),
            )}
        </div>

        {(post.tags ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2 mt-10 pt-8 border-t border-gray-100">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="bg-gray-100 text-gray-600 text-xs font-medium px-3 py-1.5 rounded-full"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-10">
          <Link
            href="/blog"
            className="inline-flex items-center gap-2 text-orange-500 font-semibold hover:underline"
          >
            <span className="material-icons text-base" aria-hidden="true">arrow_back</span>
            Retour au blog
          </Link>
        </div>
      </article>
    </MainLayout>
  );
}

