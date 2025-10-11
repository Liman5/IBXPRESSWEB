import React, { useState } from "react";
import { db } from "../firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { Star } from "lucide-react";
import { useAuth } from "../services/auth";
import { filterBadWords } from "../utils/filterBadWords";

export default function AddComment({ productId, onCommentAdded }) {
  const { user } = useAuth();
  const [text, setText] = useState("");
  const [rating, setRating] = useState(5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!user) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!text.trim()) return setError("Le commentaire ne peut pas être vide.");
    setLoading(true);
    try {
      await addDoc(collection(db, "comments"), {
        productId: String(productId),
        userId: user.uid,
        userName: user.displayName || user.email,
        rating,
        text: filterBadWords(text),
        createdAt: serverTimestamp(),
        flagged: false,
      });
      setText("");
      setRating(5);
      if (onCommentAdded) onCommentAdded();
    } catch (e) {
      console.error('AddComment error', e);
      setError(e?.message || "Erreur lors de l'envoi.");
    }
    setLoading(false);
  };

  return (
    <form onSubmit={handleSubmit} className="mb-6 bg-white dark:bg-gray-800 rounded-xl shadow p-4 flex flex-col gap-2">
      <label className="font-semibold">Votre avis :</label>
      <textarea
        className="border rounded p-2 resize-none min-h-[60px]"
        value={text}
        onChange={e => setText(e.target.value)}
        maxLength={500}
        required
      />
      <div className="flex items-center gap-2 mt-2">
        <span className="font-semibold">Note :</span>
        {[1,2,3,4,5].map(n => (
          <button type="button" key={n} onClick={() => setRating(n)}>
            <Star className={`w-6 h-6 ${n <= rating ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300'}`} />
          </button>
        ))}
      </div>
      {error && <div className="text-red-500 text-sm">{error}</div>}
      <button type="submit" disabled={loading} className="mt-2 px-4 py-2 bg-orange-500 text-white rounded font-bold hover:bg-orange-600 transition disabled:opacity-50">
        {loading ? "Envoi..." : "Envoyer"}
      </button>
    </form>
  );
}
