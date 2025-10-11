import { useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../firebase';
import { useNavigate } from 'react-router-dom';
import LoginWithGoogle from '../components/LoginWithGoogle';
import Navbar from '../components/Navbar';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-100 via-orange-50 to-pink-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <div className="w-full max-w-md mx-auto">
        <form onSubmit={handleLogin} className="bg-white dark:bg-gray-800 rounded-3xl shadow-2xl px-8 py-8 flex flex-col gap-4 border border-orange-200 animate-fade-in">
          <div className="flex flex-col items-center mb-2">
            <span className="material-icons text-blue-400 text-5xl mb-2">login</span>
            <h2 className="text-2xl font-extrabold text-orange-600 mb-1">Connexion</h2>
          </div>
          {error && <div className="bg-red-100 text-red-700 rounded px-3 py-2 text-sm font-semibold text-center animate-pop-in">{error}</div>}
          <label className="font-semibold text-gray-700 dark:text-gray-200">Email</label>
          <input
            type="email"
            placeholder="Votre email"
            className="w-full p-3 border rounded-full focus:outline-none focus:ring-2 focus:ring-orange-400 text-base"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <label className="font-semibold text-gray-700 dark:text-gray-200">Mot de passe</label>
          <input
            type="password"
            placeholder="Mot de passe"
            className="w-full p-3 border rounded-full focus:outline-none focus:ring-2 focus:ring-orange-400 text-base"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="submit" className="w-full bg-gradient-to-r from-orange-500 to-pink-500 text-white font-bold py-3 rounded-full shadow-lg hover:from-orange-600 hover:to-pink-600 transition-all text-lg tracking-wide animate-fade-in-up">
            Se connecter
          </button>
          <div className="mt-2 text-center">
            <span className="text-gray-600 dark:text-gray-300 text-sm">Pas encore de compte ? </span>
            <a href="/register" className="text-orange-600 hover:underline font-semibold">S'inscrire</a>
          </div>
        </form>
        <div className="flex flex-col items-center w-full mt-6">
          <LoginWithGoogle />
        </div>
      </div>
    </div>
  );
}
