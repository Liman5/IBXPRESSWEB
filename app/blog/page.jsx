"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";

const MOCK_CATEGORIES = ["Stratégie", "Marketing", "Logistique", "Tech", "Réseaux sociaux"];

const MOCK_POSTS = [
  { id: "1", title: "10 stratégies pour booster vos ventes en ligne", category: "Stratégie", author: "IBXpress", views: 1240, excerpt: "Découvrez les meilleures pratiques pour augmenter vos conversions et fidéliser vos clients dans le commerce en ligne.", imageUrl: "https://images.pexels.com/photos/3183153/pexels-photo-3183153.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2025-03-15"), tags: ["e-commerce", "ventes", "stratégie"] },
  { id: "2", title: "Guide complet du marketing d'affiliation en Afrique", category: "Marketing", author: "IBXpress", views: 890, excerpt: "L'affiliation est l'un des modèles les plus rentables pour monétiser votre audience. Voici tout ce qu'il faut savoir.", imageUrl: "https://images.pexels.com/photos/7821685/pexels-photo-7821685.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2025-02-28"), tags: ["affiliation", "marketing", "afrique"] },
  { id: "3", title: "Livraison et logistique : les clés du succès", category: "Logistique", author: "IBXpress", views: 670, excerpt: "Une bonne gestion de la chaîne logistique est essentielle pour la satisfaction client. Apprenez les bonnes pratiques.", imageUrl: "https://images.pexels.com/photos/4391470/pexels-photo-4391470.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2025-02-10"), tags: ["logistique", "livraison"] },
  { id: "4", title: "Tendances tech e-commerce 2025", category: "Tech", author: "IBXpress", views: 1540, excerpt: "L'IA, la réalité augmentée et le social commerce transforment le e-commerce. Restez à la pointe avec notre analyse.", imageUrl: "https://images.pexels.com/photos/5632402/pexels-photo-5632402.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2025-01-20"), tags: ["tech", "ia", "innovation"] },
  { id: "5", title: "TikTok Shop : vendre via les réseaux sociaux", category: "Réseaux sociaux", author: "IBXpress", views: 2100, excerpt: "Le social commerce explose. Apprenez comment tirer profit de TikTok Shop et Instagram Shopping pour booster vos ventes.", imageUrl: "https://images.pexels.com/photos/6963944/pexels-photo-6963944.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2025-01-05"), tags: ["tiktok", "instagram", "social"] },
  { id: "6", title: "Comment fidéliser vos clients sur votre boutique", category: "Marketing", author: "IBXpress", views: 780, excerpt: "La rétention est plus rentable que l'acquisition. Découvrez des techniques éprouvées pour fidéliser vos clients.", imageUrl: "https://images.pexels.com/photos/3184292/pexels-photo-3184292.jpeg?auto=compress&w=800&q=80", createdAt: new Date("2024-12-18"), tags: ["fidélisation", "crm", "marketing"] },
];

export default function BlogPage() {
  const [posts, setPosts] = useState(MOCK_POSTS);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [visible, setVisible] = useState(6);

  // Try to load from Firestore in background
  useEffect(() => {
    async function loadFromFirestore() {
      try {
        const { db } = await import("../lib/firebase");
        const { collection, getDocs } = await import("firebase/firestore");
        const snap = await getDocs(collection(db, "posts"));
        if (snap.docs.length > 0) {
          const articles = snap.docs.map((doc) => {
            const d = doc.data();
            return {
              id: doc.id,
              title: d.title,
              imageUrl: d.imageUrl,
              category: d.category,
              author: d.author,
              createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : d.createdAt,
              excerpt: d.excerpt,
              tags: d.tags || [],
              views: d.views || 0,
            };
          });
          setPosts(articles);
        }
      } catch {}
    }
    loadFromFirestore();
  }, []);

  const filtered = posts.filter((p) => {
    const matchCat = !category || p.category === category;
    const matchSearch = !search || p.title.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  const featured = filtered[0];
  const rest = filtered.slice(1, visible);

  return (
    <MainLayout>
      {/* Hero */}
      <div className="relative bg-gradient-to-r from-orange-600 to-orange-500 py-16 md:py-24 overflow-hidden">
        <div className="absolute inset-0 opacity-15">
          <img src="https://images.pexels.com/photos/6995128/pexels-photo-6995128.jpeg?auto=compress&w=1200&q=80" alt="" className="w-full h-full object-cover" />
        </div>
        <div className="relative max-w-4xl mx-auto px-4 text-center z-10">
          <span className="inline-flex items-center gap-2 bg-white/20 text-white text-sm font-semibold px-4 py-1.5 rounded-full mb-6">
            <span className="material-icons text-base" aria-hidden="true">newspaper</span>
            Le blog IBXpress
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold text-white mb-4">
            Conseils & tendances<br/>e-commerce
          </h1>
          <p className="text-orange-100 text-lg mb-8">Développez votre activité grâce à nos experts</p>

          {/* Search */}
          <div className="relative max-w-xl mx-auto">
            <span className="material-icons absolute left-4 top-3 text-gray-400" aria-hidden="true">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un article..."
              className="w-full pl-12 pr-4 py-3 rounded-full bg-white text-gray-800 shadow-lg focus:outline-none focus:ring-2 focus:ring-orange-300"
            />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-10">
        {/* Categories */}
        <div className="flex flex-wrap gap-2 mb-10">
          <button
            onClick={() => setCategory("")}
            className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${!category ? "bg-orange-500 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"}`}
          >
            Tous
          </button>
          {MOCK_CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c === category ? "" : c)}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${category === c ? "bg-orange-500 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-orange-300"}`}
            >
              {c}
            </button>
          ))}
        </div>

        {/* Featured post */}
        {featured && !search && !category && (
          <Link href={`/blog/${featured.id}`} className="group block bg-white rounded-3xl overflow-hidden border border-gray-100 hover:shadow-xl transition-all mb-10">
            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="aspect-video md:aspect-auto overflow-hidden">
                <img
                  src={featured.imageUrl || "https://via.placeholder.com/800x450"}
                  alt={featured.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
              </div>
              <div className="p-8 flex flex-col justify-center">
                <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-3 py-1 rounded-full mb-4">
                  {featured.category}
                </span>
                <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 mb-4 group-hover:text-orange-500 transition-colors">
                  {featured.title}
                </h2>
                <p className="text-gray-500 line-clamp-3 mb-6">{featured.excerpt}</p>
                <div className="flex items-center gap-4 text-sm text-gray-400">
                  <span className="flex items-center gap-1">
                    <span className="material-icons text-base" aria-hidden="true">person</span>
                    {featured.author}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="material-icons text-base" aria-hidden="true">visibility</span>
                    {featured.views?.toLocaleString()}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="material-icons text-base" aria-hidden="true">schedule</span>
                    {featured.createdAt instanceof Date
                      ? featured.createdAt.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
                      : ""}
                  </span>
                </div>
              </div>
            </div>
          </Link>
        )}

        {/* Grid */}
        {filtered.length === 0 ? (
          <div className="text-center py-20">
            <span className="material-icons text-5xl text-gray-300 mb-4 block" aria-hidden="true">search_off</span>
            <h3 className="text-xl font-bold text-gray-700 mb-2">Aucun article trouvé</h3>
            <p className="text-gray-400">Essayez un autre terme ou une autre catégorie.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {rest.map((post) => (
              <Link
                key={post.id}
                href={`/blog/${post.id}`}
                className="group bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-lg hover:border-orange-200 transition-all"
              >
                <div className="aspect-video overflow-hidden bg-gray-50">
                  <img
                    src={post.imageUrl || "https://via.placeholder.com/400x225"}
                    alt={post.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-5">
                  <span className="inline-block bg-orange-100 text-orange-600 text-xs font-bold px-2.5 py-1 rounded-full mb-3">
                    {post.category}
                  </span>
                  <h3 className="font-bold text-gray-900 mb-2 group-hover:text-orange-500 transition-colors line-clamp-2">
                    {post.title}
                  </h3>
                  <p className="text-gray-500 text-sm line-clamp-2 mb-4">{post.excerpt}</p>
                  <div className="flex items-center gap-3 text-xs text-gray-400">
                    <span className="flex items-center gap-1">
                      <span className="material-icons text-sm" aria-hidden="true">visibility</span>
                      {post.views?.toLocaleString()}
                    </span>
                    {post.tags?.slice(0, 2).map((t) => (
                      <span key={t} className="bg-gray-100 px-2 py-0.5 rounded-full">#{t}</span>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Load more */}
        {visible < filtered.length && (
          <div className="flex justify-center mt-10">
            <button
              onClick={() => setVisible((v) => v + 6)}
              className="px-8 py-3 bg-white border-2 border-orange-300 text-orange-500 font-bold rounded-full hover:bg-orange-50 transition-colors"
            >
              Voir plus d&apos;articles
            </button>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
