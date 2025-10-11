import { auth } from '../firebase';
import LoginWithGoogle from '../components/LoginWithGoogle';
import React, { useState, useEffect } from "react";
import Footer from "../components/Footer";
import { Link } from "react-router-dom";

// Récupération des articles depuis Firestore
import { db } from '../firebase';
import { collection, getDocs } from 'firebase/firestore';


const mockCategories = ["Stratégie", "Marketing", "Logistique", "Tech", "Réseaux sociaux"];
const mockPopular = [];

export default function Blog() {
  const [user, setUser] = useState(null);
  const [posts, setPosts] = useState([]);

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
  const [visible, setVisible] = useState(6);
  const [selectedCategory, setSelectedCategory] = useState("");

  const filteredPosts = selectedCategory
    ? posts.filter(p => p.category === selectedCategory)
    : posts;
const mockPopular = posts.slice(0, 2);

  return (
    <div className="bg-gradient-to-br from-orange-50 via-white to-orange-100 min-h-screen">
      {/* Bannière personnalisée en haut comme Navbar */}
      <div className="w-full fixed top-0 left-0 z-50 bg-blue-900 py-6 flex flex-col items-center justify-center shadow-lg">
        <div className="w-full flex flex-row items-center justify-between px-4 md:px-8">
          <h1 className="text-3xl md:text-4xl font-extrabold text-white tracking-wide drop-shadow-lg mb-2">Blog-IBXpress</h1>
            <div className="ml-4">
              {user ? (
                <button onClick={() => window.location.pathname !== '/login' && window.location.replace('/login')} className="inline-flex items-center gap-1 bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded-full text-xs font-bold shadow transition">
                  <span className="material-icons" style={{fontSize: '14px'}}>logout</span>
                  Déconnecter
                </button>
              ) : (
                <a href="/register" className="inline-flex items-center gap-1 bg-orange-500 text-white px-2 py-1 rounded-full text-xs font-bold shadow hover:bg-orange-600 transition">
                  <span className="material-icons" style={{fontSize: '14px'}}>person_add</span>
                  Créer un compte
                </a>
              )}
            </div>
        </div>
        <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-thin scrollbar-thumb-blue-400 scrollbar-track-blue-900 mt-2">
          <button
            className={`px-4 py-2 rounded-full whitespace-nowrap border font-semibold transition-all duration-150 ${!selectedCategory ? 'bg-gradient-to-r from-blue-700 to-blue-500 text-white border-blue-700 shadow-lg' : 'hover:bg-blue-50 border-gray-200 text-blue-100'}`}
            onClick={() => setSelectedCategory("")}
          >
            Toutes
          </button>
          {mockCategories.map(cat => (
            <button
              key={cat}
              className={`px-4 py-2 rounded-full whitespace-nowrap border font-semibold transition-all duration-150 ${selectedCategory === cat ? 'bg-gradient-to-r from-blue-700 to-blue-500 text-white border-blue-700 shadow-lg' : 'hover:bg-blue-50 border-gray-200 text-blue-100'}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>
      <div className="h-20 md:h-24"></div>
      {/* Header Blog avec image de fond Pexels Kindel Media sans overlay */}
      <header className="relative py-10 mb-8 rounded-b-3xl border-b border-orange-100 overflow-hidden">
        <div className="absolute inset-0 w-full h-full">
          <img src="https://images.pexels.com/photos/6995128/pexels-photo-6995128.jpeg?auto=compress&w=1200&q=80" alt="E-commerce background" className="w-full h-full object-cover opacity-60" style={{zIndex:1}} />
        </div>
        <div className="relative max-w-5xl mx-auto px-4 text-center z-10">
          <h1 className="text-4xl font-extrabold text-orange-700 mb-2 drop-shadow-lg">Le Blog IBXpress</h1>
          <p className="text-lg text-gray-800">Actualités, conseils et tendances e-commerce</p>
        </div>
      </header>
      <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 md:grid-cols-4 gap-8">
        {/* Sidebar */}
        <aside className="md:col-span-1">
          {/* Barre de recherche */}
          <div className="bg-white/70 backdrop-blur-md rounded-xl shadow-lg p-6 mb-8 border border-orange-100">
            <input type="text" placeholder="Rechercher un article..." className="w-full px-3 py-2 border border-orange-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-400" />
          </div>
          {/* Tags populaires */}
          <div className="bg-white/70 backdrop-blur-md rounded-xl shadow-lg p-6 mb-8 border border-orange-100">
            <h3 className="text-lg font-bold mb-4 text-orange-600">Tags populaires</h3>
            <div className="flex flex-wrap gap-2">
              {['SEO', 'Conversion', 'Logistique', 'Shopify', 'Facebook Ads'].map(tag => (
                <span key={tag} className="bg-gradient-to-r from-orange-200 to-orange-400 text-orange-900 px-2 py-1 rounded text-xs font-semibold shadow">#{tag}</span>
              ))}
            </div>
          </div>
          {/* Articles récents */}
          <div className="bg-white/70 backdrop-blur-md rounded-xl shadow-lg p-6 mb-8 border border-orange-100">
            <h3 className="text-lg font-bold mb-4 text-orange-600">Articles récents</h3>
            <ul className="space-y-4">
              {posts.slice(0, 3).map(post => (
                <li key={post.id}>
                  <Link to={`/blog/${post.id}`} className="font-semibold text-gray-800 hover:text-orange-600">
                    {post.title}
                  </Link>
                  <div className="text-xs text-gray-400">{post.date}</div>
                </li>
              ))}
            </ul>
          </div>
          {/* Encart pub */}
          <div className="bg-white/70 backdrop-blur-md rounded-xl shadow-lg p-6 mb-8 border border-orange-100 flex items-center justify-center">
            <span className="text-gray-400">[Publicité]</span>
          </div>
          {/* Newsletter */}
          <div className="bg-white/70 backdrop-blur-md rounded-xl shadow-lg p-6 border border-orange-100">
            <h3 className="text-lg font-bold mb-4 text-orange-600">Newsletter</h3>
            <form className="space-y-2">
              <input type="email" placeholder="Votre email" className="w-full px-3 py-2 border border-orange-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-400" />
              <button type="submit" className="w-full bg-gradient-to-r from-orange-500 to-orange-600 text-white py-2 rounded font-bold shadow hover:scale-105 transition">S'inscrire</button>
            </form>
          </div>
        </aside>
        {/* Grille d'articles */}
        <main className="md:col-span-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {filteredPosts.length === 0 ? (
              <div className="col-span-3 text-center text-gray-500">Aucun article pour le moment.</div>
            ) : (
              filteredPosts.slice(0, visible).map(post => (
                <BlogCard key={post.id} post={post} />
              ))
            )}
          </div>
          {/* Pagination / Load More */}
          {visible < filteredPosts.length && (
            <div className="flex justify-center mt-8">
              <button
                onClick={() => setVisible(v => v + 6)}
                className="px-6 py-2 bg-gradient-to-r from-orange-500 to-orange-600 text-white rounded font-bold shadow-lg hover:scale-105 transition"
              >
                Charger plus d'articles
              </button>
            </div>
          )}
        </main>
      </div>
      <div className="bg-gray-900 text-gray-200 py-8 mt-8">
        <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <h4 className="font-bold mb-2">À propos</h4>
            <p className="text-sm">IBXpress est le blog dédié à l’e-commerce, la logistique et le marketing digital.</p>
          </div>
          <div>
            <h4 className="font-bold mb-2">Liens utiles</h4>
            <ul className="text-sm space-y-1">
              <li><a href="#" className="hover:underline">Contact</a></li>
              <li><a href="#" className="hover:underline">Mentions légales</a></li>
              <li><a href="#" className="hover:underline">Partenaires</a></li>
            </ul>
          </div>
          <div>
            <h4 className="font-bold mb-2">Suivez-nous</h4>
            <div className="flex gap-3 mt-2">
              <a href="#" className="hover:text-orange-500">Twitter</a>
              <a href="#" className="hover:text-orange-500">LinkedIn</a>
              <a href="#" className="hover:text-orange-500">Facebook</a>
            </div>
          </div>
        </div>
        <div className="text-center text-xs text-gray-500 mt-6">© 2025 IBXpress. Tous droits réservés.</div>
      </div>
    </div>
  );
}

function BlogCard({ post }) {
  return (
    <div className="bg-white/80 backdrop-blur-md rounded-2xl shadow-xl overflow-hidden flex flex-col border border-orange-100 hover:scale-[1.03] transition-all duration-200">
      {post.imageUrl && (
        <img src={post.imageUrl} alt={post.title} className="h-48 w-full object-cover" />
      )}
      <div className="p-6 flex-1 flex flex-col">
        <span className="text-xs font-semibold text-orange-600 uppercase mb-2">{post.category}</span>
        <h3 className="text-lg font-bold text-gray-900 mb-2">
          <Link to={`/blog/${post.id}`} className="hover:underline">{post.title}</Link>
        </h3>
        <p className="mb-2 text-gray-700">{post.excerpt}</p>
        <div className="flex items-center justify-between text-xs text-gray-400 mt-auto">
          <span>IBXpress</span>
          <span>{
            post.createdAt
              ? new Date(post.createdAt.seconds ? post.createdAt.seconds * 1000 : post.createdAt).toLocaleString('fr-FR', {
                  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                })
              : ''
          }</span>
        </div>
        <Link
          to={`/blog/${post.id}`}
          className="mt-4 inline-block text-orange-600 font-bold hover:underline hover:scale-105 transition"
        >
          Lire la suite
        </Link>
      </div>
    </div>
  );
}
