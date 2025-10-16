// --- useAuth universel pour React (sans JSX) ---
import { useEffect, useState, useContext, createContext } from "react";
import { getAuth, onAuthStateChanged } from "firebase/auth";

export const AuthContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}
import { updateProfile, updateEmail } from "firebase/auth";
// Met à jour les infos utilisateur dans Firestore et Auth
export const updateUser = async (uid, data) => {
  try {
    // Mettre à jour Firestore
    await setDoc(doc(db, "users", uid), data, { merge: true });
    // Mettre à jour le profil Auth si besoin (sauf email)
    if (auth.currentUser && auth.currentUser.uid === uid) {
      if (data.fullName || data.photoURL) {
        // N'envoyer photoURL à Firebase Auth que si c'est une vraie URL (http/https)
        const updateObj = { displayName: data.fullName || auth.currentUser.displayName };
        if (data.photoURL && (data.photoURL.startsWith('http://') || data.photoURL.startsWith('https://'))) {
          updateObj.photoURL = data.photoURL;
        }
        await updateProfile(auth.currentUser, updateObj);
      }
      // Ne pas mettre à jour l'email dans Auth ici (Firebase impose vérification)
    }
    return true;
  } catch (e) {
    console.error("Erreur updateUser:", e.message);
    throw e;
  }
};
import { createUserWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc, serverTimestamp, getDoc } from "firebase/firestore";
import { auth, db } from "../firebase";

export const registerUser = async (email, password, username) => {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;

    // Ajout dans Firestore
    await setDoc(doc(db, "users", user.uid), {
      uid: user.uid,
      email: user.email,
      username,
      photoURL: user.photoURL || "",
      createdAt: serverTimestamp(),
      lastLogin: serverTimestamp(),
      isAdmin: false,
      favorites: [],
      phoneNumber: "",
      address: { city: "", country: "" },
      settings: { darkMode: false }
    });

    console.log("Utilisateur inscrit et ajouté à Firestore");
    return user;
  } catch (error) {
    console.error("Erreur inscription :", error.message);
    throw error;
  }
};

export const getUser = async (uid) => {
  const docRef = doc(db, "users", uid);
  const docSnap = await getDoc(docRef);

  if (docSnap.exists()) {
    console.log("Données utilisateur :", docSnap.data());
    return docSnap.data();
  } else {
    console.log("Aucun document trouvé");
    return null;
  }
};
