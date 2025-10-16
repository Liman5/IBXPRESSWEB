import React, { useState, useEffect } from 'react';
import UserProfileCard from '../components/profile/UserProfileCard';
import EditProfileForm from '../components/profile/EditProfileForm';
import SettingsPanel from '../components/profile/SettingsPanel';
import FavoritesList from '../components/profile/FavoritesList';
import SecurityPanel from '../components/profile/SecurityPanel';
import InfoPanel from '../components/profile/InfoPanel';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { getUser, updateUser } from '../services/auth';
import { auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import Navbar from '../components/Navbar';
import { Link, useNavigate } from 'react-router-dom';

// MOCK DATA pour démo
const MOCK_USER = {
  photoURL: '',
  fullName: 'Jean Dupont',
  email: 'jean.dupont@email.com',
  phone: '+33 6 12 34 56 78',
  address: { country: 'France', city: 'Paris', zip: '75000' },
};
const MOCK_PREFS = { darkMode: false, lang: 'fr', notifications: true };

export default function Profile({ preferences, setPreferences }) {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [user, setUser] = useState(MOCK_USER);
  const [loading, setLoading] = useState(true);
  // Appliquer le dark mode globalement et sauvegarder les préférences
  useEffect(() => {
    if (preferences.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('preferences', JSON.stringify(preferences));
  }, [preferences]);
  const [favorites, setFavorites] = useState([]);
  const [history, setHistory] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showCreateShop, setShowCreateShop] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const navigate = useNavigate();

  // Recharge automatique du profil quand l'utilisateur change
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        try {
          const data = await getUser(currentUser.uid);
          setUser({ ...data, email: currentUser.email });
          if (data && data.settings) {
            setPreferences(data.settings);
          }
          if (data && data.favorites) setFavorites(data.favorites);
          if (data && data.history) setHistory(data.history);
        } catch (e) {
          console.error('Erreur chargement profil Firestore:', e);
          setUser(u => ({ ...u, email: currentUser.email }));
        }
        try {
          const q = query(collection(db, 'comments'), where('userId', '==', currentUser.uid));
          const snap = await getDocs(q);
          setReviews(snap.docs.map(doc => doc.data()));
        } catch (e) {
          setReviews([]);
        }
      } else {
        setUser(MOCK_USER);
        setFavorites([]);
        setHistory([]);
        setReviews([]);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Gestion photo de profil
  const handlePhotoChange = e => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setUser(u => ({ ...u, photoURL: reader.result }));
      reader.readAsDataURL(file);
    }
  };

  // Gestion édition profil
  const handleProfileChange = e => {
    const { name, value } = e.target;
    if (["country", "city", "zip"].includes(name)) {
      setUser(u => ({ ...u, address: { ...u.address, [name]: value } }));
    } else if (name === "currency") {
      setUser(u => ({ ...u, currency: value }));
    } else {
      setUser(u => ({ ...u, [name]: value }));
    }
  };
  const handleProfileSave = async e => {
    e.preventDefault();
    if (auth.currentUser) {
      try {
        await updateUser(auth.currentUser.uid, user);
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 2000);
      } catch (err) {
        alert('Erreur lors de la sauvegarde du profil');
      }
    }
  };

  // Préférences utilisateur
  const handlePrefChange = (key, value) => {
    setPreferences(p => {
      const newPrefs = { ...p, [key]: value };
      // Sauvegarder dans Firestore si connecté
      if (auth.currentUser) {
        updateUser(auth.currentUser.uid, { settings: newPrefs });
      }
      localStorage.setItem('preferences', JSON.stringify(newPrefs));
      return newPrefs;
    });
  };

  // Sécurité
  const handleChangePassword = () => {
    if (auth.currentUser) {
      auth.sendPasswordResetEmail(auth.currentUser.email)
        .then(() => alert('Email de réinitialisation envoyé !'))
        .catch(() => alert('Erreur lors de l’envoi de l’email.'));
    }
  };
  const handleLogout = () => {
    auth.signOut().then(() => window.location.reload());
    setShowLogoutConfirm(false);
  };

  return (
    <>
      <Navbar title="Mon Profil" icon="person" variant="profile" position="left" style={{ background: 'linear-gradient(90deg, #ff8c00 0%, #ffb347 100%)', boxShadow: '0 4px 24px 0 rgba(255,140,0,0.15)' }} />
      {/* Seller space compact button */}
      <div className="flex justify-center gap-4 my-6">
        <button
          className="flex flex-col items-center gap-1 bg-white rounded-xl shadow border border-orange-200 px-4 py-3 hover:bg-orange-50 transition-all"
          onClick={() => navigate('/seller-space')}
        >
          {/* Icône boutique style Material, noir */}
          <span className="material-icons text-3xl text-black">storefront</span>
          <span className="text-sm font-semibold text-orange-600">Espace vendeur</span>
        </button>
        <button
          className="flex flex-col items-center gap-1 bg-white rounded-xl shadow border border-blue-200 px-4 py-3 hover:bg-blue-50 transition-all"
          onClick={() => navigate('/my-orders')}
        >
          {/* Icône commandes style Material, noir */}
          <span className="material-icons text-3xl text-black">receipt_long</span>
          <span className="text-sm font-semibold text-blue-600">Voir mes commandes</span>
        </button>
      </div>
      <div className="max-w-2xl mx-auto mt-10 p-4 relative">
        {loading ? (
          <div className="text-center py-10 text-lg animate-pulse text-orange-500">Chargement du profil...</div>
        ) : (
          <>
            <h2 className="text-2xl font-bold mb-4 text-center animate-bounce text-orange-500 drop-shadow-lg">Mon IBXpress</h2>
            {showSuccess && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 animate-fade-in">
                <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl px-8 py-6 flex flex-col items-center border-2 border-green-400 animate-fade-in-up">
                  <span className="material-icons text-green-500 text-5xl mb-2">check_circle</span>
                  <div className="text-lg font-bold text-green-700 mb-1">Modification enregistrée avec succès !</div>
                  <div className="text-gray-500 text-sm">Vos informations ont bien été mises à jour.</div>
                </div>
              </div>
            )}
            <UserProfileCard user={user} preferences={preferences} onPhotoChange={handlePhotoChange} />
            <EditProfileForm user={user} onChange={handleProfileChange} onSave={handleProfileSave} />
            <SettingsPanel preferences={preferences} onPrefChange={handlePrefChange} />
            <FavoritesList favorites={favorites} history={history} reviews={reviews} />
            {/* Boutiques suivies */}
            <FollowedShops />
            
            <SecurityPanel onChangePassword={handleChangePassword} onLogout={() => setShowLogoutConfirm(true)} />
            {/* Nouveau panneau d'informations et règlements */}
            <InfoPanel />
            {/* Pop-up confirmation déconnexion */}
            {showLogoutConfirm && (
              <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
                <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center gap-4 min-w-[300px]">
                  <span className="material-icons text-red-500 text-4xl">logout</span>
                  <div className="text-lg font-bold text-gray-800">Confirmer la déconnexion ?</div>
                  <div className="flex gap-4 mt-2">
                    <button onClick={handleLogout} className="bg-red-500 text-white px-4 py-2 rounded font-bold hover:bg-red-600 transition">Se déconnecter</button>
                    <button onClick={() => setShowLogoutConfirm(false)} className="bg-gray-200 text-gray-700 px-4 py-2 rounded font-bold hover:bg-gray-300 transition">Annuler</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

// Add FollowedShops component at the end of file
function FollowedShops() {
  const [shops, setShops] = React.useState([]);

  React.useEffect(() => {
    try {
      const keys = Object.keys(localStorage || {});
      const followed = keys
        .filter(k => k.startsWith('follow_vendor_') && localStorage.getItem(k) === '1')
        .map(k => k.replace('follow_vendor_', ''));
      setShops(followed);
    } catch (e) {
      setShops([]);
    }
  }, []);

  const handleUnfollow = (id) => {
    try { localStorage.setItem(`follow_vendor_${id}`, '0'); } catch(e) {}
    setShops(s => s.filter(x => x !== id));
  };

  return (
    <div className="bg-gradient-to-br from-blue-50 via-orange-50 to-pink-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      <h3 className="text-xl font-bold mb-3 text-orange-600">Boutiques suivies</h3>
      {shops.length === 0 ? (
        <div className="text-gray-500">Vous ne suivez aucune boutique pour le moment.</div>
      ) : (
        <ul className="space-y-3">
          {shops.map(id => (
            <li key={id} className="flex items-center justify-between bg-white rounded-md p-3 shadow-sm">
              <div>
                <Link to={`/store/${id}`} className="font-medium text-blue-600 hover:underline">{id}</Link>
                <div className="text-sm text-gray-500">Boutique suivie</div>
              </div>
              <div className="flex items-center gap-2">
                <Link to={`/store/${id}`} className="text-sm text-gray-600 hover:underline">Voir</Link>
                <button onClick={() => handleUnfollow(id)} className="px-3 py-1 text-sm bg-red-100 text-red-700 rounded">Se désabonner</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
