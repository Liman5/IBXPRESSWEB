import { auth } from '../firebase';
import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Navbar from '../components/Navbar';
import { db } from '../firebase';
import { collection, getDocs } from 'firebase/firestore';

const mockCategories = ["Stratégie", "Marketing", "Logistique", "Tech", "Réseaux sociaux"];

export default function Blog() {
  const [user, setUser] = useState(null);
  const [posts, setPosts] = useState([]);
  const [visible, setVisible] = useState(6);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    async function fetchPosts() {
      const querySnapshot = await getDocs(collection(db, "posts"));
      const articles = querySnapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          title: data.title,
          imageUrl: data.imageUrl,
          category: data.category,
          author: data.author,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt,
          excerpt: data.excerpt,
          content: data.content,
          tags: data.tags || [],
          views: data.views || 0,
          status: data.status || 'published',
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : data.updatedAt,
        };
      });
      setPosts(articles);
    }
    fetchPosts();
  }, []);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(u => setUser(u));
    return () => unsubscribe();
  }, []);

  const filteredPosts = posts.filter(p => {
    const matchCategory = !selectedCategory || p.category === selectedCategory;
    const matchSearch = !searchTerm || p.title.toLowerCase().includes(searchTerm.toLowerCase());
    return matchCategory && matchSearch;
  });

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={true} />
      
      {/* Hero Section */}
      <div className="relative bg-gradient-to-r from-orange-600 to-orange-500 py-12 md:py-20 shadow-lg overflow-hidden">
        <div className="absolute inset-0 opacity-20">
          <img src="https://images.pexels.com/photos/6995128/pexels-photo-6995128.jpeg?auto=compress&w=1200&q=80" alt="bg" className="w-full h-full object-cover" />
        </div>
        <div className="relative max-w-7xl mx-auto px-4 text-center z-10">
          <div className="mb-4 flex justify-center">
            <span className="material-icons text-white text-5xl md:text-6xl">newspaper</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-white mb-3">Blog IBXpress</h1>
          <p className="text-lg md:text-xl text-orange-100">Actualités, conseils et tendances e-commerce pour développer votre boutique</p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 md:py-12">
        {/* Search & Categories */}
        <div className="mb-12">
          {/* Search Bar */}
          <div className="mb-6">
            <div className="relative">
              <span className="material-icons absolute left-4 top-3 text-gray-400">search</span>
              <input 
                type="text" 
                placeholder="Rechercher un article..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-12 pr-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {/* Categories Filter */}
          <div>
            <p className="text-sm font-semibold text-gray-600 mb-3 uppercase">Catégories</p>
            <div className="flex flex-wrap gap-2">
              <button
                className={`px-4 py-2 rounded-full font-semibold transition ${!selectedCategory ? 'bg-orange-500 text-white shadow-md' : 'bg-white border border-gray-300 text-gray-700 hover:border-orange-500'}`}
                onClick={() => setSelectedCategory("")}
              >
                Tous les articles
              </button>
              {mockCategories.map(cat => (
                <button
                  key={cat}
                  className={`px-4 py-2 rounded-full font-semibold transition ${selectedCategory === cat ? 'bg-orange-500 text-white shadow-md' : 'bg-white border border-gray-300 text-gray-700 hover:border-orange-500'}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          {/* Sidebar */}
          <aside className="md:col-span-1">
            {/* Popular Tags */}
            <div className="bg-white rounded-xl shadow-md p-6 mb-6 border border-gray-200">
              <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-orange-600">local_offer</span>
                Tags populaires
              </h3>
              <div className="flex flex-wrap gap-2">
                {['SEO', 'Conversion', 'Logistique', 'Shopify', 'Facebook Ads'].map(tag => (
                  <span key={tag} className="bg-orange-100 text-orange-700 px-3 py-1 rounded-full text-xs font-semibold hover:bg-orange-200 transition cursor-pointer">#{tag}</span>
                ))}
              </div>
            </div>

            {/* Recent Posts */}
            <div className="bg-white rounded-xl shadow-md p-6 mb-6 border border-gray-200">
              <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-orange-600">schedule</span>
                Articles récents
              </h3>
              <ul className="space-y-4">
                {posts.slice(0, 4).map(post => (
                  <li key={post.id} className="border-b border-gray-100 pb-4 last:border-0">
                    <Link to={`/blog/${post.id}`} className="block">
                      <p className="font-semibold text-gray-800 hover:text-orange-600 transition line-clamp-2 text-sm">{post.title}</p>
                      <p className="text-xs text-gray-500 mt-2">
                        {post.createdAt ? new Date(post.createdAt.seconds ? post.createdAt.seconds * 1000 : post.createdAt).toLocaleDateString('fr-FR') : ''}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Newsletter */}
            <div className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-xl shadow-md p-6 border border-orange-400">
              <h3 className="text-lg font-bold text-white mb-3 flex items-center gap-2">
                <span className="material-icons">mail</span>
                Newsletter
              </h3>
              <p className="text-orange-100 text-sm mb-4">Recevez nos derniers articles et conseils e-commerce</p>
              <form className="space-y-3">
                <input 
                  type="email" 
                  placeholder="Votre email" 
                  className="w-full px-3 py-2 border border-orange-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-white text-sm"
                />
                <button type="submit" className="w-full bg-white text-orange-600 py-2 rounded-lg font-bold hover:bg-orange-50 transition shadow-md">S'inscrire</button>
              </form>
            </div>
          </aside>

          {/* Main Content */}
          <main className="md:col-span-3">
            {filteredPosts.length === 0 ? (
              <div className="col-span-3 bg-white rounded-xl shadow-md p-12 text-center">
                <span className="material-icons text-6xl text-gray-300 mx-auto block mb-4">search_off</span>
                <p className="text-gray-500 text-lg">Aucun article trouvé. Essayez avec d'autres filtres.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredPosts.slice(0, visible).map(post => (
                    <BlogCard key={post.id} post={post} />
                  ))}
                </div>

                {/* Load More */}
                {visible < filteredPosts.length && (
                  <div className="flex justify-center mt-10">
                    <button
                      onClick={() => setVisible(v => v + 6)}
                      className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-bold px-6 md:px-8 py-3 rounded-lg shadow-lg transition"
                    >
                      <span>Charger plus d'articles</span>
                      <span className="material-icons">expand_more</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

function BlogCard({ post }) {
  return (
    <div className="bg-white rounded-xl shadow-md hover:shadow-xl transition-all overflow-hidden border border-gray-200 group h-full flex flex-col">
      {/* Image */}
      {post.imageUrl && (
        <div className="relative h-40 md:h-48 overflow-hidden bg-gray-100">
          <img src={post.imageUrl} alt={post.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
          <span className="absolute top-3 right-3 bg-orange-500 text-white px-3 py-1 rounded-full text-xs font-semibold">{post.category}</span>
        </div>
      )}
      
      {/* Content */}
      <div className="p-4 md:p-5 flex-1 flex flex-col">
        {/* Meta */}
        <div className="flex items-center justify-between text-xs text-gray-500 mb-3">
          <div className="flex items-center gap-1">
            <span className="material-icons text-sm">person</span>
            <span>{post.author || 'IBXpress'}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="material-icons text-sm">event</span>
            <span>{post.createdAt ? new Date(post.createdAt.seconds ? post.createdAt.seconds * 1000 : post.createdAt).toLocaleDateString('fr-FR') : ''}</span>
          </div>
        </div>

        {/* Title */}
        <h3 className="text-lg font-bold text-gray-900 mb-2 line-clamp-2 hover:text-orange-600 transition">
          <Link to={`/blog/${post.id}`}>{post.title}</Link>
        </h3>

        {/* Excerpt */}
        <p className="text-gray-600 text-sm mb-4 line-clamp-2 flex-grow">{post.excerpt}</p>

        {/* Tags */}
        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-4">
            {post.tags.slice(0, 2).map(tag => (
              <span key={tag} className="bg-gray-100 text-gray-600 px-2 py-1 rounded text-xs">#{tag}</span>
            ))}
          </div>
        )}

        {/* Read More Link */}
        <Link
          to={`/blog/${post.id}`}
          className="inline-flex items-center gap-2 text-orange-600 font-bold hover:text-orange-700 transition mt-auto"
        >
          Lire la suite
          <span className="material-icons text-sm">arrow_forward</span>
        </Link>
      </div>
    </div>
  );
}
