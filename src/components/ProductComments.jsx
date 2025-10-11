import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import { collection, query, where, orderBy, updateDoc, doc, onSnapshot, arrayUnion, arrayRemove } from "firebase/firestore";
import { Star } from "lucide-react";
import { Heart } from "lucide-react";
import AddComment from './AddComment';
import { useAuth } from "../services/auth";

export default function ProductComments({ productId, adminIds = [], onRequireAuth = () => {} }) {
  const [replyingId, setReplyingId] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { user } = useAuth();

  useEffect(() => {
    setLoading(true);
    const q = query(
      collection(db, "comments"),
      where("productId", "==", String(productId)),
      orderBy("createdAt", "desc")
    );
    const unsub = onSnapshot(q, snap => {
      setComments(snap.docs.map(d => ({ ...d.data(), commentId: d.id, likes: d.data().likes || [], replies: d.data().replies || [] })));
      setLoading(false);
      setError(null);
    }, (err) => {
      console.error('Comments snapshot error:', err);
      setError(err);
      setLoading(false);
    });
    return () => unsub();
  }, [productId]);

  const handleFlag = async (commentId) => {
  // Fonction inutilisée, remplacée par like
  };

  const handleDelete = async (commentId) => {
    // Suppression réservée à l'admin
    await updateDoc(doc(db, "comments", commentId), { deleted: true });
    setComments(comments => comments.filter(c => c.commentId !== commentId));
    };

    // Toggle like atomique
    const handleLike = async (commentId) => {
      if (!user) {
        onRequireAuth();
        return;
      }
      const comment = comments.find(c => c.commentId === commentId);
      const has = comment?.likes?.includes(user.uid);
      const commentRef = doc(db, "comments", commentId);
      try {
        if (has) {
          await updateDoc(commentRef, { likes: arrayRemove(user.uid) });
        } else {
          await updateDoc(commentRef, { likes: arrayUnion(user.uid) });
        }
      } catch (e) {
        console.error('Like error', e);
      }
    };

    // Répliquer à un commentaire
    const handleReply = async (commentId) => {
      if (!replyText.trim()) return;
      if (!user) {
        onRequireAuth();
        return;
      }
      const commentRef = doc(db, "comments", commentId);
      const newReply = {
        id: `${user.uid}_${Date.now()}`,
        userId: user.uid,
        userName: user.displayName || user.email || 'User',
        text: replyText.trim(),
        createdAt: Date.now(),
      };
      try {
        await updateDoc(commentRef, { replies: arrayUnion(newReply) });
        setReplyText("");
        setReplyingId(null);
      } catch (e) {
        console.error('Reply error', e);
      }
  };

    // Supprimer une réponse (par son objet)
    const handleDeleteReply = async (commentId, reply) => {
      if (!user) return;
      if (reply.userId !== user.uid && !adminIds.includes(user.uid)) return;
      const commentRef = doc(db, "comments", commentId);
      try {
        await updateDoc(commentRef, { replies: arrayRemove(reply) });
      } catch (e) {
        console.error('Delete reply error', e);
      }
    };

  if (loading) return <div className="text-center py-4">Chargement...</div>;

  return (
    <div className="space-y-6">
  <AddComment productId={productId} onCommentAdded={() => { /* listener refreshes automatically */ }} />
  {comments.length === 0 && !error && <div className="text-gray-400 text-center italic">Aucun commentaire.</div>}
      {comments.filter(c => !c.deleted).map((c) => (
        <div key={c.commentId} className={`bg-white dark:bg-gray-800 rounded-xl shadow p-4 flex flex-col md:flex-row gap-4 items-start ${c.flagged ? 'opacity-60' : ''}`}>\
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="font-bold text-orange-600">{c.userName}</span>
              <span className="flex gap-0.5">
                {Array.from({ length: c.rating }).map((_, i) => <Star key={i} className="w-4 h-4 text-yellow-400 fill-yellow-400" />)}
                {Array.from({ length: 5 - c.rating }).map((_, i) => <Star key={i} className="w-4 h-4 text-gray-300" />)}
              </span>
              <span className="text-xs text-gray-400 ml-2">{c.createdAt?.toDate ? c.createdAt.toDate().toLocaleDateString() : ''}</span>
              {c.flagged && <span className="ml-2 bg-red-100 text-red-700 px-2 py-0.5 rounded-full text-xs font-semibold">Signalé</span>}
            </div>
            <div className="text-gray-700 dark:text-gray-200 text-base leading-relaxed mb-2">{c.text}</div>
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => handleLike(c.commentId)}
                className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded transition-all focus:outline-none ${c.likes?.includes(user?.uid) ? 'bg-pink-100 text-pink-600' : 'bg-gray-100 text-gray-500 hover:bg-pink-50 hover:text-pink-500'}`}
                aria-label={c.likes?.includes(user?.uid) ? 'Aimé' : 'Aimer'}
              >
                <Heart className={`w-4 h-4 ${c.likes?.includes(user?.uid) ? 'fill-pink-500 text-pink-500' : 'text-gray-400'}`} fill={c.likes?.includes(user?.uid) ? '#ec4899' : 'none'} />
                {c.likes?.length || 0}
              </button>
              <button onClick={() => setReplyingId(c.commentId)} className="text-xs text-blue-500 hover:underline">Répliquer</button>
              {adminIds.includes(user?.uid) && <button onClick={() => handleDelete(c.commentId)} className="text-xs text-gray-500 hover:underline">Supprimer</button>}
            </div>
            {replyingId === c.commentId && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={e => setReplyText(e.target.value)}
                  placeholder="Votre réponse..."
                  className="border rounded px-2 py-1 text-sm flex-1"
                />
                <button onClick={() => handleReply(c.commentId)} className="bg-blue-500 text-white px-3 py-1 rounded font-bold hover:bg-blue-600 transition text-sm">Envoyer</button>
                <button onClick={() => { setReplyingId(null); setReplyText(""); }} className="text-gray-400 text-xs">Annuler</button>
              </div>
            )}
            {/* Affichage des réponses */}
            {c.replies && c.replies.length > 0 && (
              <div className="mt-2 ml-4 border-l-2 border-blue-200 pl-2">
                {c.replies.map((r, i) => (
                  <div key={r.id || i} className="text-sm text-blue-700 mb-1 flex items-center justify-between">
                    <div><span className="font-bold">{r.userName}:</span> {r.text}</div>
                    {(r.userId === user?.uid || adminIds.includes(user?.uid)) && (
                      <button onClick={() => handleDeleteReply(c.commentId, r)} className="text-xs text-red-500 hover:underline ml-2">Supprimer</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
