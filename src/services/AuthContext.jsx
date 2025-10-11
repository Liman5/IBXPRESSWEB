import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth } from '../firebase';
import { signInWithPopup, signOut, createUserWithEmailAndPassword } from 'firebase/auth';
import { provider } from '../firebase';

const AuthContext = createContext();

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(u => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Connexion Google
  const loginWithGoogle = async () => {
    await signInWithPopup(auth, provider);
  };

  // Déconnexion
  const logout = async () => {
    await signOut(auth);
  };

  // Inscription email
  const register = async (email, password) => {
    await createUserWithEmailAndPassword(auth, email, password);
  };

  const value = {
    user,
    loading,
    loginWithGoogle,
    logout,
    register,
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}
