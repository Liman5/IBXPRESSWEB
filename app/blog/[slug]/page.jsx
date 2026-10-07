"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import MainLayout from "../../components/layout/MainLayout";
import { formatNumber } from "../../lib/formatNumber";

export default function BlogPostPage() {
  const { slug } = useParams();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const { fetchBlogPostById } = await import("../../lib/fetchBlogPostById");
        const p = await fetchBlogPostById(slug);
        if (p) { setPost(p); return; }
      } catch {}
      // Fallback mock
      setPost({
        id: slug,
        title: "Article du blog IBXpress",
        content: "Le contenu de cet article est en cours de chargement. Revenez bientôt pour découvrir nos conseils e-commerce.",
        category: "Blog",
        author: "IBXpress",
        views: 0,
        imageUrl: "https://images.pexels.com/photos/3183153/pexels-photo-3183153.jpeg?auto=compress&w=1200&q=80",
        createdAt: new Date(),
        tags: [],
      });
    }
    if (slug) { load().finally(() => setLoading(false)); }
  }, [slug]);

  if (loading) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto px-4 py-16 animate-pulse">
          <div className="h-8 bg-gray-200 rounded-xl w-3/4 mb-4" />
          <div className="h-4 bg-gray-100 rounded-xl w-1/2 mb-10" />
          <div className="aspect-video bg-gray-200 rounded-3xl mb-8" />
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-4 bg-gray-100 rounded-xl mb-3" />
          ))}
        </div>
      </MainLayout>
    );
  }

  if (!post) {
    return (
      <MainLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <span className="material-icons text-5xl text-gray-300 mb-4 block" aria-hidden="true">article</span>
          <h1 className="text-2xl font-bold text-gray-900 mb-3">Article introuvable</h1>
          <p className="text-gray-500 mb-6">Cet article n&apos;existe pas ou a été supprimé.</p>
          <Link href="/blog" className="bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors">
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
        <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6">
          <Link href="/" className="hover:text-orange-500 transition-colors">Accueil</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <Link href="/blog" className="hover:text-orange-500 transition-colors">Blog</Link>
          <span className="material-icons text-base" aria-hidden="true">chevron_right</span>
          <span className="text-gray-800 font-medium line-clamp-1">{post.title}</span>
        </nav>

        {/* Category */}
        <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-3 py-1 rounded-full mb-4">
          {post.category}
        </span>

        {/* Title */}
        <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 mb-4 leading-tight">{post.title}</h1>

        {/* Meta */}
        <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 mb-8 pb-8 border-b border-gray-100">
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">person</span>
            {post.author}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">visibility</span>
            {formatNumber(post.views)} lectures
          </span>
          <span className="flex items-center gap-1.5">
            <span className="material-icons text-base" aria-hidden="true">schedule</span>
            {post.createdAt instanceof Date
              ? post.createdAt.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
              : ""}
          </span>
        </div>

        {/* Hero image */}
        {post.imageUrl && (
          <div className="aspect-video rounded-3xl overflow-hidden mb-10 shadow-md">
            <img src={post.imageUrl} alt={post.title} className="w-full h-full object-cover" />
          </div>
        )}

        {/* Content */}
        <div className="prose prose-orange max-w-none text-gray-700 leading-relaxed text-base">
          {post.content?.split("\n").map((para, i) => (
            <p key={i} className="mb-4">{para}</p>
          ))}
        </div>

        {/* Tags */}
        {post.tags?.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-10 pt-8 border-t border-gray-100">
            {post.tags.map((t) => (
              <span key={t} className="bg-gray-100 text-gray-600 text-xs font-medium px-3 py-1.5 rounded-full">
                #{t}
              </span>
            ))}
          </div>
        )}

        {/* Back */}
        <div className="mt-10">
          <Link href="/blog" className="inline-flex items-center gap-2 text-orange-500 font-semibold hover:underline">
            <span className="material-icons text-base" aria-hidden="true">arrow_back</span>
            Retour au blog
          </Link>
        </div>
      </article>
    </MainLayout>
  );
}
