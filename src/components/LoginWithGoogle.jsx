
import React from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, provider } from '../firebase';
import { useNavigate } from 'react-router-dom';

const LoginWithGoogle = () => {
  const navigate = useNavigate();
  const handleGoogleLogin = async () => {
    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      console.log("Utilisateur connecté :", user);
  navigate('/blog'); // Redirection vers la page blog après connexion
    } catch (error) {
      console.error("Erreur lors de la connexion Google :", error);
    }
  };

  return (
    <button
      onClick={handleGoogleLogin}
      className="flex items-center gap-2 bg-white border border-gray-300 shadow hover:shadow-lg text-gray-700 font-semibold px-4 py-2 rounded-full transition duration-200 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-400"
    >
      <svg className="w-5 h-5" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <g clipPath="url(#clip0_17_40)">
          <path d="M47.5 24.5C47.5 22.8 47.3 21.2 47 19.7H24V28.3H37.2C36.6 31.2 34.7 33.6 32 35.1V40.1H39.6C44.1 36.1 47.5 30.8 47.5 24.5Z" fill="#4285F4"/>
          <path d="M24 48C30.5 48 35.9 45.9 39.6 40.1L32 35.1C30.1 36.3 27.7 37.1 24 37.1C17.7 37.1 12.3 32.9 10.5 27.3H2.7V32.5C6.4 40.1 14.5 48 24 48Z" fill="#34A853"/>
          <path d="M10.5 27.3C9.9 25.4 9.5 23.3 9.5 21.1C9.5 18.9 9.9 16.8 10.5 14.9V9.7H2.7C0.9 13.1 0 16.9 0 21.1C0 25.3 0.9 29.1 2.7 32.5L10.5 27.3Z" fill="#FBBC05"/>
          <path d="M24 9.7C27.7 9.7 30.1 11.1 31.3 12.2L39.7 4.1C35.9 0.5 30.5-2.1 24-2.1C14.5-2.1 6.4 5.9 2.7 13.5L10.5 18.7C12.3 13.1 17.7 9.7 24 9.7Z" fill="#EA4335"/>
        </g>
        <defs>
          <clipPath id="clip0_17_40">
            <rect width="48" height="48" fill="white"/>
          </clipPath>
        </defs>
      </svg>
      Se connecter avec Google
    </button>
  );
};

export default LoginWithGoogle;
