import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { auth, db } from '../../firebase';
import { doc, updateDoc, collection, onSnapshot, query, where } from 'firebase/firestore';

export default function FavoritesList({ favorites, history, reviews }) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const [newFavorite, setNewFavorite] = useState("");
  const [liveFavorites, setLiveFavorites] = useState(favorites || []);
  const [liveHistory, setLiveHistory] = useState(history || []);
  const [liveReviews, setLiveReviews] = useState(reviews || []);

  // Ecoute Firestore en temps réel pour favoris/historique
  useEffect(() => {
    if (!auth.currentUser) return;
    const userDocRef = doc(db, 'users', auth.currentUser.uid);
    const unsub = onSnapshot(userDocRef, (docSnap) => {
      const data = docSnap.data();
      setLiveFavorites(data?.favorites || []);
      setLiveHistory(data?.history || []);
    });
    return () => unsub();
  }, []);

  // Ecoute Firestore en temps réel pour avis
  useEffect(() => {
    if (!auth.currentUser) return;
    const commentsQuery = query(
      collection(db, 'comments'),
      where('userId', '==', auth.currentUser.uid)
    );
    const unsub = onSnapshot(commentsQuery, (snap) => {
      setLiveReviews(snap.docs.map(doc => doc.data()));
    });
    return () => unsub();
  }, []);

  // Retirer un favori
  const handleRemoveFavorite = async (title) => {
    if (!auth.currentUser) return;
    const newFavs = liveFavorites.filter(f => f.title !== title);
    await updateDoc(doc(db, 'users', auth.currentUser.uid), { favorites: newFavs });
    // Pas de reload, Firestore listener met à jour automatiquement
  };

  // Ajouter un favori (mock: par nom)
  const handleAddFavorite = async () => {
    if (!auth.currentUser || !newFavorite.trim()) return;
    const already = liveFavorites.find(f => f.title === newFavorite.trim());
    if (already) return;
    const newFavs = [...liveFavorites, { title: newFavorite.trim() }];
    await updateDoc(doc(db, 'users', auth.currentUser.uid), { favorites: newFavs });
    setNewFavorite("");
  };

  return (
    <div className="bg-gradient-to-br from-pink-50 via-orange-50 to-blue-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      {/* Activité utilisateur */}
      <div className="font-extrabold text-xl mb-4 text-pink-600 flex items-center gap-2">
        <span className="material-icons text-pink-400">favorite</span>
        {t('User Activity')}
      </div>
      {/* Produits favoris */}
      <div className="mb-4">
        <div className="font-semibold text-orange-600 flex items-center gap-1 mb-1">
          <span className="material-icons text-orange-400">star</span>{t('Favorite Products')}
        </div>
        <div className="flex gap-2 mb-2">
          <input
            type="text"
            value={newFavorite}
            onChange={e => setNewFavorite(e.target.value)}
            placeholder={t('Add a product by name')}
            className="border rounded px-2 py-1 text-sm"
          />
          <button
            onClick={handleAddFavorite}
            className="bg-orange-500 text-white px-3 py-1 rounded font-bold hover:bg-orange-600 transition text-sm"
          >{t('Add')}</button>
        </div>
        {liveFavorites.length === 0
          ? <div className="text-gray-400 text-sm italic">{t('No favorites')}</div>
          : <ul className="flex flex-wrap gap-2">
              {liveFavorites.map((p, i) => (
                <li key={i} className="bg-orange-100 text-orange-700 px-3 py-1 rounded-full text-sm font-semibold shadow-sm hover:bg-orange-200 transition flex items-center gap-2">
                  {p.title}
                  <button onClick={() => handleRemoveFavorite(p.title)} className="ml-1 text-red-500 hover:text-red-700 font-bold">×</button>
                </li>
              ))}
            </ul>
        }
      </div>
      {/* Historique */}
      <div className="mb-4">
        <div className="font-semibold text-blue-600 flex items-center gap-1 mb-1">
          <span className="material-icons text-blue-400">history</span>{t('Product View History')}
        </div>
        {liveHistory.length === 0
          ? <div className="text-gray-400 text-sm italic">{t('No products viewed')}</div>
          : <ul className="flex flex-wrap gap-2">
              {liveHistory.map((p, i) => (
                <li key={i} className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-sm font-semibold shadow-sm hover:bg-blue-200 transition flex items-center gap-2">
                  {p.title}
                  <button onClick={async () => {
                    if (!auth.currentUser) return;
                    const newHistory = liveHistory.filter(h => h.title !== p.title);
                    await updateDoc(doc(db, 'users', auth.currentUser.uid), { history: newHistory });
                    // Pas de reload, Firestore listener met à jour automatiquement
                  }} className="ml-1 text-red-500 hover:text-red-700 font-bold">×</button>
                </li>
              ))}
            </ul>
        }
      </div>
      {/* Avis */}
      <div>
        <div className="font-semibold text-green-600 flex items-center gap-1 mb-1">
          <span className="material-icons text-green-400">rate_review</span>{t('Published Reviews')}
        </div>
        {liveReviews.length === 0
          ? <div className="text-gray-400 text-sm italic">{t('No reviews')}</div>
          : <ul className="flex flex-col gap-1">
              {liveReviews.map((r, i) => (
                <li key={i} className="bg-green-100 text-green-800 px-3 py-1 rounded-lg text-sm font-medium shadow-sm flex items-center gap-2">
                  <span className="font-bold">{r.productTitle}</span>
                  <span className="italic">{r.comment}</span>
                  <span className="text-yellow-500 font-bold">{r.rating}★</span>
                </li>
              ))}
            </ul>
        }
      </div>
    </div>
  );
}
