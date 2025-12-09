
import React, { useState, useEffect } from "react";
import AdminPayments from "../components/admin/AdminPayments";
import AdminTransactions from "../components/admin/AdminTransactions";
import AdminWithdrawals from "../components/admin/AdminWithdrawals";
import AdminPaymentMethods from "../components/admin/AdminPaymentMethods";
import Users from "../components/admin/Users";
import AuditLogs from "../components/admin/AuditLogs";
import AdminProducts from "../components/admin/AdminProducts";
import AdminOrders from "../components/admin/AdminOrders";
import AdminReleaseRequests from "../components/admin/AdminReleaseRequests";
import { db } from "../firebase";
import { collection, addDoc, serverTimestamp, getDocs, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { useAuth } from "../services/auth";

export default function AdminPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState("blog");
  const [blogSubTab, setBlogSubTab] = useState("create");

  // posts state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [category, setCategory] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [tags, setTags] = useState("");
  const [status, setStatus] = useState("published");
  const [posts, setPosts] = useState([]);
  const [search, setSearch] = useState("");

  // edit state
  const [editId, setEditId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editImageUrl, setEditImageUrl] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editExcerpt, setEditExcerpt] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editStatus, setEditStatus] = useState("published");

  useEffect(() => {
    fetchPosts();
  }, []);

  async function fetchPosts() {
    try {
      const querySnapshot = await getDocs(collection(db, "posts"));
      const postsArray = querySnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      setPosts(postsArray);
    } catch (err) {
      console.error("Erreur fetch posts", err);
    }
  }

  const startEdit = (post) => {
    setEditId(post.id);
    setEditTitle(post.title || "");
    setEditContent(post.content || "");
    setEditImageUrl(post.imageUrl || "");
    setEditCategory(post.category || "");
    setEditExcerpt(post.excerpt || "");
    setEditTags(post.tags ? post.tags.join(", ") : "");
    setEditStatus(post.status || "published");
    setBlogSubTab("manage");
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
    if (!editTitle || !editContent) return alert("Titre et contenu requis");
    try {
      await updateDoc(doc(db, "posts", editId), {
        title: editTitle,
        content: editContent,
        imageUrl: editImageUrl,
        category: editCategory,
        excerpt: editExcerpt,
        tags: editTags.split(",").map((t) => t.trim()).filter(Boolean),
        status: editStatus,
        updatedAt: serverTimestamp(),
      });
      await fetchPosts();
      cancelEdit();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await addDoc(collection(db, "posts"), {
        title,
        content,
        imageUrl,
        category,
        excerpt,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        status,
        author: user?.email || "IBXPRESS",
        createdAt: serverTimestamp(),
      });
      setTitle("");
      setContent("");
      setImageUrl("");
      setCategory("");
      setExcerpt("");
      setTags("");
      setStatus("published");
      await fetchPosts();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Supprimer cet article ?")) return;
    try {
      await deleteDoc(doc(db, "posts", id));
      await fetchPosts();
    } catch (err) {
      console.error(err);
    }
  };

  const allowedEmails = ["limanseidoucairos9@gmail.com", "ibravane128@gmail.com"];
  if (!user || !allowedEmails.includes(user.email)) {
    return (
      <div className="p-6 max-w-lg mx-auto text-center">
        <div className="flex flex-col items-center justify-center">
          <img src="/images/blog/lock.svg" alt="Accès réservé" style={{ width: 80, marginBottom: 16 }} />
          <h2 className="text-2xl font-bold mb-2 text-red-600">Accès réservé</h2>
          <p className="mb-2 text-gray-700">Cette page est strictement réservée aux administrateurs IBXPRESS.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto bg-gradient-to-br from-orange-100 via-blue-50 to-pink-100 rounded-3xl shadow-2xl border border-orange-200 animate-fadein">
      <div className="flex gap-6">
        <aside className="w-64 bg-white/90 p-4 rounded-lg border">
          <h3 className="font-bold mb-3">Admin — Navigation</h3>
          <nav className="flex flex-col gap-2">
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("blog")}>Blog</button>
                <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("products")}>Produits</button>
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("users")}>Users</button>
              <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("audit")}>Audit</button>
                <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("orders")}>Commandes</button>
                <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("releaseRequests")}>Demandes de libération</button>
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("payments")}>Paiements</button>
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("transactions")}>Transactions</button>
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("withdrawals")}>Retraits</button>
            <button className="text-left px-3 py-2 rounded hover:bg-gray-100" onClick={() => setTab("methods")}>Méthodes</button>
          </nav>
        </aside>
        <div className="flex-1">
          <div className="mb-6">
            <h1 className="text-4xl font-extrabold">Espace admin</h1>
            <p className="text-sm text-gray-600">Gérez le contenu, paiements et retraits depuis ce tableau de bord.</p>
          </div>
          <div className="bg-white/80 rounded-xl p-6 border">
            {tab === "blog" && (
              <div>
                <div className="flex gap-3 mb-6">
                  <button onClick={() => setBlogSubTab('create')} className={`px-4 py-2 rounded ${blogSubTab === 'create' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}>Créer</button>
                  <button onClick={() => setBlogSubTab('manage')} className={`px-4 py-2 rounded ${blogSubTab === 'manage' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}>Gérer</button>
                  <button onClick={() => setBlogSubTab('categories')} className={`px-4 py-2 rounded ${blogSubTab === 'categories' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}>Catégories</button>
                  <button onClick={() => setBlogSubTab('tags')} className={`px-4 py-2 rounded ${blogSubTab === 'tags' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}>Tags</button>
                </div>

                {/* Create view */}
                {blogSubTab === 'create' && (
                  <form onSubmit={handleSubmit} className="flex flex-col gap-6 bg-white/80 rounded-xl shadow-lg p-8 border border-blue-100 animate-fadein">
                    <input type="text" placeholder="Titre" value={title} onChange={(e) => setTitle(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl" />
                    <textarea placeholder="Contenu" value={content} onChange={(e) => setContent(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl" rows="6" />
                    <input type="text" placeholder="Image URL (optionnel)" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl" />
                    <input type="text" placeholder="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)} className="border-2 border-orange-300 p-3 rounded-xl" />
                    <input type="text" placeholder="Résumé (excerpt)" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl" />
                    <input type="text" placeholder="Tags (séparés par des virgules)" value={tags} onChange={(e) => setTags(e.target.value)} className="border-2 border-pink-300 p-3 rounded-xl" />
                    <select value={status} onChange={(e) => setStatus(e.target.value)} className="border-2 border-blue-300 p-3 rounded-xl">
                      <option value="published">Publié</option>
                      <option value="draft">Brouillon</option>
                    </select>
                    <button type="submit" className="bg-gradient-to-r from-orange-500 via-pink-500 to-blue-600 text-white py-3 rounded-full font-bold">Publier</button>
                  </form>
                )}

                {/* Manage view */}
                {blogSubTab === 'manage' && (
                  <div className="mt-8">
                    <h2 className="text-2xl font-bold mb-4">Gestion des articles</h2>
                    <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher..." className="border p-2 rounded w-full mb-4" />
                    <ul className="space-y-4">
                      {posts.filter((p) => (p.title || "").toLowerCase().includes(search.toLowerCase()) || (p.content || "").toLowerCase().includes(search.toLowerCase())).map((post) => (
                        <li key={post.id} className="p-4 border rounded">
                          {editId === post.id ? (
                            <div className="space-y-2">
                              <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="border p-2 w-full" />
                              <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} className="border p-2 w-full" rows={4} />
                              <div className="flex gap-2">
                                <button onClick={saveEdit} className="bg-green-600 text-white px-3 py-1 rounded">Enregistrer</button>
                                <button onClick={cancelEdit} className="px-3 py-1 bg-gray-300 rounded">Annuler</button>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <h3 className="font-bold">{post.title}</h3>
                              <p className="text-sm text-gray-600">{post.excerpt || ""}</p>
                              <div className="flex gap-2 mt-2">
                                <button onClick={() => startEdit(post)} className="px-3 py-1 bg-yellow-500 rounded">Modifier</button>
                                <button onClick={() => handleDelete(post.id)} className="px-3 py-1 bg-red-600 text-white rounded">Supprimer</button>
                              </div>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Categories view (simple local management) */}
                {blogSubTab === 'categories' && (
                  <div>
                    <h2 className="text-2xl font-bold mb-4">Catégories</h2>
                    <p className="text-sm text-gray-600">Gestion basique des catégories (en mémoire). Vous pouvez lier à Firestore si nécessaire.</p>
                    {/* placeholder UI - extend later */}
                  </div>
                )}

                {/* Tags view (simple local management) */}
                {blogSubTab === 'tags' && (
                  <div>
                    <h2 className="text-2xl font-bold mb-4">Tags</h2>
                    <p className="text-sm text-gray-600">Gestion basique des tags (en mémoire). Vous pouvez lier à Firestore si nécessaire.</p>
                    {/* placeholder UI - extend later */}
                  </div>
                )}
              </div>
            )}

            {tab === "products" && <AdminProducts />}
            {tab === "orders" && <AdminOrders />}
            {tab === "releaseRequests" && <AdminReleaseRequests />}

            {tab === "users" && <Users />}

            {tab === "audit" && <AuditLogs />}

            {tab === "payments" && <AdminPayments />}
            {tab === "transactions" && <AdminTransactions />}
            {tab === "withdrawals" && <AdminWithdrawals />}
            {tab === "methods" && <AdminPaymentMethods />}
          </div>
        </div>
      </div>
    </div>
  );
}

function ArticlePreview({ post, startEdit, handleDelete }) {
  const [showFull, setShowFull] = useState(false);
  return (
    <div className="animate-fadein">
      <h3 className="font-extrabold text-xl mb-3">{post.title}</h3>
      {post.imageUrl && <img src={post.imageUrl} alt={post.title} className="mb-3 rounded-xl shadow-xl max-h-40" />}
      <p className="text-gray-700 mb-3">{showFull ? post.content : (post.content || "").slice(0, 120) + (post.content && post.content.length > 120 ? "..." : "")}</p>
      <div className="flex gap-2 mt-4">
        <button onClick={() => startEdit(post)} className="px-4 py-2 bg-yellow-400 rounded">Modifier</button>
        <button onClick={() => handleDelete(post.id)} className="px-4 py-2 bg-red-500 text-white rounded">Supprimer</button>
      </div>
    </div>
  );
}

