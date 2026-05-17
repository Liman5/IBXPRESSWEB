// Firebase-compat shims (Supabase under the hood)
export { auth, provider, signInWithPopup, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "./supabaseAuth";
export { db } from "./supabaseFirestore";
export { supabase } from "./supabaseClient";
