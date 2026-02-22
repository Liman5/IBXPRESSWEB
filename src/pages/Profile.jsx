import React, { useState, useEffect } from 'react';
import UserProfileCard from '../components/profile/UserProfileCard';
import EditProfileForm from '../components/profile/EditProfileForm';
import SettingsPanel from '../components/profile/SettingsPanel';
import FavoritesList from '../components/profile/FavoritesList';
import SecurityPanel from '../components/profile/SecurityPanel';
import InfoPanel from '../components/profile/InfoPanel';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { getUser, updateUser } from '../services/auth';
import { auth, db } from '../firebase';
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
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />
      
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-8 gap-4">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-3">
              <span className="material-icons text-4xl">person</span>
              Mon Profil
            </h1>
            <p className="text-gray-600 mt-1">Gérez vos informations et paramètres</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <button
              onClick={() => navigate('/seller-space')}
              className="flex items-center justify-center sm:justify-start gap-2 bg-white border-2 border-orange-200 hover:bg-orange-50 text-orange-600 font-semibold px-4 py-2 rounded-lg transition flex-1 sm:flex-none"
            >
              <span className="material-icons">storefront</span>
              <span>Espace vendeur</span>
            </button>
            <button
              onClick={() => navigate('/my-orders')}
              className="flex items-center justify-center sm:justify-start gap-2 bg-white border-2 border-blue-200 hover:bg-blue-50 text-blue-600 font-semibold px-4 py-2 rounded-lg transition flex-1 sm:flex-none"
            >
              <span className="material-icons">receipt_long</span>
              <span>Mes commandes</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center items-center py-16">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500 mx-auto mb-4"></div>
              <p className="text-gray-600 font-semibold">Chargement du profil...</p>
            </div>
          </div>
        ) : (
          <>
            {/* Success Message */}
            {showSuccess && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="bg-white rounded-xl shadow-xl p-6 flex flex-col items-center gap-3 border-l-4 border-green-500 max-w-sm animate-pulse">
                  <span className="material-icons text-green-500 text-5xl">check_circle</span>
                  <h3 className="text-lg font-bold text-green-700">Succès!</h3>
                  <p className="text-gray-600 text-center text-sm">Vos modifications ont été enregistrées.</p>
                </div>
              </div>
            )}

            {/* Main Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left Column - Profile Card */}
              <div className="lg:col-span-1">
                <div className="sticky top-24">
                  <UserProfileCard user={user} preferences={preferences} onPhotoChange={handlePhotoChange} />
                </div>
              </div>

              {/* Right Column - Edit & Settings */}
              <div className="lg:col-span-2 space-y-6">
                <EditProfileForm user={user} onChange={handleProfileChange} onSave={handleProfileSave} />
                
                <SettingsPanel preferences={preferences} onPrefChange={handlePrefChange} />
                
                <FollowedShops />
                
                <FavoritesList favorites={favorites} history={history} reviews={reviews} />
                
                <SecurityPanel onChangePassword={handleChangePassword} onLogout={() => setShowLogoutConfirm(true)} />
                
                <InfoPanel />
              </div>
            </div>

            {/* Logout Confirmation */}
            {showLogoutConfirm && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
                <div className="bg-white rounded-xl shadow-2xl p-8 max-w-sm w-full">
                  <div className="flex justify-center mb-4">
                    <span className="material-icons text-red-500 text-5xl">logout</span>
                  </div>
                  <h3 className="text-xl font-bold text-gray-900 text-center mb-2">Confirmer la déconnexion ?</h3>
                  <p className="text-gray-600 text-center mb-6">Vous serez déconnecté de votre compte.</p>
                  <div className="flex gap-3">
                    <button 
                      onClick={() => setShowLogoutConfirm(false)}
                      className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-900 font-semibold py-2 rounded-lg transition"
                    >
                      Annuler
                    </button>
                    <button 
                      onClick={handleLogout}
                      className="flex-1 bg-red-500 hover:bg-red-600 text-white font-semibold py-2 rounded-lg transition"
                    >
                      Déconnecter
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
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
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-gradient-to-r from-blue-500 to-blue-600">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <span className="material-icons">favorite</span>
          Boutiques Suivies
        </h3>
      </div>
      <div className="p-6">
        {shops.length === 0 ? (
          <div className="text-center py-8">
            <span className="material-icons text-gray-400 text-5xl mb-3 inline-block">storefront</span>
            <p className="text-gray-600">Vous ne suivez aucune boutique pour le moment.</p>
            <Link to="/" className="inline-flex items-center gap-2 text-blue-600 hover:text-blue-700 font-semibold mt-3">
              <span className="material-icons text-base">explore</span>
              Découvrir des boutiques
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {shops.map(id => (
              <div key={id} className="flex items-center justify-between p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition group">
                <div>
                  <Link to={`/store/${id}`} className="font-bold text-gray-900 hover:text-blue-600 flex items-center gap-2">
                    <span className="material-icons text-base">store</span>
                    {id}
                  </Link>
                  <p className="text-sm text-gray-500">Boutique suivie</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link 
                    to={`/store/${id}`}
                    className="flex items-center gap-1 bg-blue-50 hover:bg-blue-100 text-blue-600 px-3 py-1 rounded text-sm font-semibold transition"
                  >
                    <span className="material-icons text-base">arrow_forward</span>
                    <span className="hidden sm:inline">Visiter</span>
                  </Link>
                  <button 
                    onClick={() => handleUnfollow(id)}
                    className="flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-600 px-3 py-1 rounded text-sm font-semibold transition"
                  >
                    <span className="material-icons text-base">close</span>
                    <span className="hidden sm:inline">Désabonner</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
