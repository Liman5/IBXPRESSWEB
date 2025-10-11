
import { useState, useEffect } from "react";
import { db } from "../firebase";
import { collection, addDoc, serverTimestamp, getDocs, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { useAuth } from "../services/auth";

export default function AdminPage() {
  const { user } = useAuth();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [category, setCategory] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [tags, setTags] = useState("");
  const [status, setStatus] = useState("published");
  const [posts, setPosts] = useState([]);
  const [search, setSearch] = useState("");


  // Charger les articles depuis Firestore
  const fetchPosts = async () => {
    const querySnapshot = await getDocs(collection(db, "posts"));
    const postsArray = querySnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    setPosts(postsArray);
  };

  useEffect(() => {
    fetchPosts();
  }, []);

  const [editId, setEditId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editImageUrl, setEditImageUrl] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editExcerpt, setEditExcerpt] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editStatus, setEditStatus] = useState("published");

  const startEdit = (post) => {
  setEditId(post.id);
  setEditTitle(post.title);
  setEditContent(post.content);
  setEditImageUrl(post.imageUrl);
  setEditCategory(post.category || "");
  setEditExcerpt(post.excerpt || "");
  setEditTags(post.tags ? post.tags.join(", ") : "");
  setEditStatus(post.status || "published");
  };

  const cancelEdit = () => {
  setEditId(null);
  setEditTitle("");
  setEditContent("");
  setEditImageUrl("");
  setEditCategory("");
  setEditExcerpt("");
  setEditTags("");
  setEditStatus("published");
  };

  const saveEdit = async () => {
    if (!editTitle || !editContent) {
      alert("Titre et contenu sont requis pour la publication.");
      return;
    }
    await updateDoc(doc(db, "posts", editId), {
      title: editTitle,
      content: editContent,
      imageUrl: editImageUrl,
      category: editCategory,
      excerpt: editExcerpt,
      tags: editTags.split(",").map(t => t.trim()).filter(Boolean),
      status: editStatus,
      updatedAt: serverTimestamp(),
    });
    alert("✅ Article mis à jour avec succès");
    setPosts((prevPosts) =>
      prevPosts.map((post) =>
        post.id === editId
          ? { ...post, title: editTitle, content: editContent, imageUrl: editImageUrl, category: editCategory, excerpt: editExcerpt, tags: editTags.split(",").map(t => t.trim()).filter(Boolean), status: editStatus }
          : post
      )
    );
    cancelEdit();
  };
  // Suppression de l'upload local, on utilise uniquement l'URL

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await addDoc(collection(db, "posts"), {
        title,
        content,
        imageUrl,
        category,
        excerpt,
        tags: tags.split(",").map(t => t.trim()).filter(Boolean),
        status,
        author: user?.email || "IBXPRESS",
        createdAt: serverTimestamp(),
      });
      alert("✅ Article publié avec succès");
  setTitle("");
  setContent("");
  setImageUrl("");
  setCategory("");
  setExcerpt("");
  setTags("");
  setStatus("published");
      fetchPosts(); // Recharge la liste après ajout
    } catch (err) {
      console.error("❌ Erreur:", err);
    }
  };

  const handleDelete = async (id) => {
    if (confirm("Êtes-vous sûr de vouloir supprimer cet article ?")) {
      await deleteDoc(doc(db, "posts", id));
      setPosts(posts.filter((post) => post.id !== id));
      alert("🗑 Article supprimé avec succès");
    }
  };

  const allowedEmails = [
    "limanseidoucairos9@gmail.com",
    "ibravane128@gmail.com"
  ];
  if (!user || !allowedEmails.includes(user.email)) {
    return (
      <div className="p-6 max-w-lg mx-auto text-center">
        <div className="flex flex-col items-center justify-center">
          <img src="/images/blog/lock.svg" alt="Accès réservé" style={{width:80,marginBottom:16}} />
          <h2 className="text-2xl font-bold mb-2 text-red-600">Accès réservé</h2>
          <p className="mb-2 text-gray-700">Cette page est strictement réservée aux administrateurs IBXPRESS.</p>
          <p className="text-sm text-gray-500">Si vous pensez qu'il s'agit d'une erreur, contactez le support ou essayez de vous connecter avec un compte autorisé.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto bg-gradient-to-br from-orange-100 via-blue-50 to-pink-100 rounded-3xl shadow-2xl border border-orange-200 animate-fadein">
      <h2 className="text-4xl font-extrabold mb-8 text-transparent bg-clip-text bg-gradient-to-r from-orange-500 via-blue-600 to-pink-500 flex items-center gap-3 drop-shadow-lg animate-bounce">
        <span className="material-icons text-pink-500 text-5xl animate-spin">edit_note</span>
        Publier un nouvel article
      </h2>
      <form onSubmit={handleSubmit} className="flex flex-col gap-6 bg-white/80 rounded-xl shadow-lg p-8 border border-blue-100 animate-fadein">
        <input type="text" placeholder="Titre" value={title} onChange={e => setTitle(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl focus:ring-2 focus:ring-orange-400 transition" />
        <textarea placeholder="Contenu" value={content} onChange={e => setContent(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl focus:ring-2 focus:ring-blue-400 transition" rows="6" />
        <input type="text" placeholder="Image URL (optionnel)" value={imageUrl} onChange={e => setImageUrl(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl focus:ring-2 focus:ring-pink-400 transition" />
        <input type="text" placeholder="Catégorie" value={category} onChange={e => setCategory(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl focus:ring-2 focus:ring-orange-400 transition" />
        <input type="text" placeholder="Résumé (excerpt)" value={excerpt} onChange={e => setExcerpt(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl focus:ring-2 focus:ring-blue-400 transition" />
        <input type="text" placeholder="Tags (séparés par des virgules)" value={tags} onChange={e => setTags(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl focus:ring-2 focus:ring-pink-400 transition" />
        <select value={status} onChange={e => setStatus(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl focus:ring-2 focus:ring-blue-400 transition">
          <option value="published">Publié</option>
          <option value="draft">Brouillon</option>
        </select>
        <button type="submit" className="bg-gradient-to-r from-orange-500 via-pink-500 to-blue-600 text-white py-3 rounded-full font-bold shadow-lg hover:scale-105 transition-all duration-200 flex items-center gap-2 animate-pulse">
          <span className="material-icons align-middle mr-1 text-lg animate-bounce">send</span> Publier
        </button>
      </form>

      <div className="mt-14">
        <h2 className="text-3xl font-extrabold mb-8 text-transparent bg-clip-text bg-gradient-to-r from-pink-500 via-blue-600 to-orange-500 flex items-center gap-3 drop-shadow-lg animate-fadein">
          <span className="material-icons text-blue-500 text-4xl animate-spin">manage_search</span>
          Gestion des articles
        </h2>
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher par titre ou contenu..." className="border-2 border-pink-300 p-3 rounded-full w-full mb-8 shadow focus:ring-2 focus:ring-pink-400 transition animate-fadein" />
        <ul className="space-y-8">
          {posts.filter(post =>
            post.title.toLowerCase().includes(search.toLowerCase()) ||
            post.content.toLowerCase().includes(search.toLowerCase())
          ).map((post) => (
            <li key={post.id} className="border-2 border-blue-100 bg-white/90 p-6 rounded-2xl shadow-xl hover:shadow-2xl transition-all duration-200 animate-fadein">
              {editId === post.id ? (
                <div className="space-y-4">
                  <input type="text" value={editTitle} onChange={e => setEditTitle(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-orange-400 transition" />
                  <textarea value={editContent} onChange={e => setEditContent(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-blue-400 transition" rows="4" />
                  <input type="text" value={editImageUrl} onChange={e => setEditImageUrl(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-pink-400 transition" placeholder="Image URL (optionnel)" />
                  <input type="text" value={editCategory} onChange={e => setEditCategory(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-orange-400 transition" placeholder="Catégorie" />
                  <input type="text" value={editExcerpt} onChange={e => setEditExcerpt(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-blue-400 transition" placeholder="Résumé (excerpt)" />
                  <input type="text" value={editTags} onChange={e => setEditTags(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-pink-400 transition" placeholder="Tags (séparés par des virgules)" />
                  <select value={editStatus} onChange={e => setEditStatus(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl w-full focus:ring-2 focus:ring-blue-400 transition">
                    <option value="published">Publié</option>
                    <option value="draft">Brouillon</option>
                  </select>
                  <div className="flex gap-2 mt-4">
                    <button onClick={saveEdit} className="px-4 py-2 bg-gradient-to-r from-green-400 via-green-600 to-green-700 text-white rounded-full font-bold shadow-lg hover:scale-105 transition-all duration-200 flex items-center gap-2 animate-pulse">
                      <span className="material-icons text-lg animate-bounce">save</span> Enregistrer
                    </button>
                    <button onClick={cancelEdit} className="px-4 py-2 bg-gray-300 text-gray-700 rounded-full font-bold shadow hover:scale-105 transition flex items-center gap-2">
                      <span className="material-icons text-lg">close</span> Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <ArticlePreview post={post} startEdit={startEdit} handleDelete={handleDelete} />
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Composant ArticlePreview pour le voir plus
function ArticlePreview({ post, startEdit, handleDelete }) {
  const [showFull, setShowFull] = useState(false);
  return (
    <div className="animate-fadein">
      <h3 className="font-extrabold text-xl mb-3 text-transparent bg-clip-text bg-gradient-to-r from-orange-500 via-blue-600 to-pink-500 flex items-center gap-2 drop-shadow-lg animate-bounce">
        <span className="material-icons text-orange-400 animate-spin">article</span>
        {post.title}
      </h3>
      {post.imageUrl && (
        <img src={post.imageUrl} alt={post.title} className="mb-3 rounded-xl shadow-xl max-h-40 border-2 border-pink-200 hover:scale-105 transition-all duration-200" />
      )}
      <div className="mb-3 text-sm text-gray-500 flex gap-2 flex-wrap">
        {post.category && <span className="bg-orange-100 text-orange-700 px-3 py-1 rounded-full font-bold animate-pulse">{post.category}</span>}
        {post.status && <span className={`px-3 py-1 rounded-full font-bold ${post.status === 'published' ? 'bg-green-100 text-green-700 animate-pulse' : 'bg-gray-200 text-gray-700'}`}>{post.status === 'published' ? 'Publié' : 'Brouillon'}</span>}
        {post.tags && post.tags.length > 0 && post.tags.map(tag => (
          <span key={tag} className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full font-bold animate-pulse">#{tag}</span>
        ))}
      </div>
      {post.excerpt && <p className="italic text-pink-600 mb-2 animate-fadein">{post.excerpt}</p>}
      <p className="text-gray-700 mb-3 animate-fadein">
        {showFull ? post.content : post.content.slice(0, 120) + (post.content.length > 120 ? "..." : "")}
      </p>
      {post.content.length > 120 && (
        <button
          onClick={() => setShowFull(v => !v)}
          className="text-blue-600 underline mb-2 font-bold animate-bounce"
        >
          {showFull ? "Voir moins" : "Voir plus"}
        </button>
      )}
      <div className="flex gap-2 mt-4">
        <button
          onClick={() => startEdit(post)}
          className="px-4 py-2 bg-gradient-to-r from-yellow-400 via-pink-400 to-yellow-600 text-white rounded-full font-bold shadow-lg hover:scale-105 transition-all duration-200 flex items-center gap-2 animate-pulse"
        >
          <span className="material-icons text-lg animate-bounce">edit</span> Modifier
        </button>
        <button
          onClick={() => handleDelete(post.id)}
          className="px-4 py-2 bg-gradient-to-r from-red-400 via-pink-400 to-red-700 text-white rounded-full font-bold shadow-lg hover:scale-105 transition-all duration-200 flex items-center gap-2 animate-pulse"
        >
          <span className="material-icons text-lg animate-bounce">delete</span> Supprimer
        </button>
      </div>
    </div>
  );
}

// Composant ArticlePreview pour le voir plus
