import { requireSupabase, supabase } from "./supabaseClient";

let currentUser = null;
let bridgeInitialized = false;
const listeners = new Set();

function mapUser(user) {
  if (!user) return null;
  return {
    uid: user.id,
    email: user.email,
    displayName: user.user_metadata?.displayName || user.user_metadata?.full_name || null,
    photoURL: user.user_metadata?.avatar_url || null,
    raw: user,
  };
}

function notify(user) {
  currentUser = mapUser(user);
  for (const cb of listeners) {
    try {
      cb(currentUser);
    } catch (e) {
      console.error("Auth listener error:", e);
    }
  }
}

async function initBridge() {
  if (bridgeInitialized) return;
  bridgeInitialized = true;

  if (!supabase) {
    notify(null);
    return;
  }

  const { data } = await supabase.auth.getSession();
  notify(data?.session?.user || null);

  supabase.auth.onAuthStateChange((_event, session) => {
    notify(session?.user || null);
  });
}

export class GoogleAuthProvider {
  constructor() {
    this.providerId = "google";
  }
}

export const provider = new GoogleAuthProvider();

export const auth = {
  get currentUser() {
    return currentUser;
  },
  onAuthStateChanged(callback) {
    return onAuthStateChanged(null, callback);
  },
};

export function getAuth() {
  return auth;
}

export function onAuthStateChanged(_authInstance, callback) {
  initBridge().catch((e) => console.error(e));
  listeners.add(callback);
  callback(currentUser);
  return () => listeners.delete(callback);
}

export async function signInWithEmailAndPassword(_authInstance, email, password) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  notify(data?.user || null);
  return { user: mapUser(data?.user || null) };
}

export async function createUserWithEmailAndPassword(_authInstance, email, password) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  notify(data?.user || null);
  return { user: mapUser(data?.user || null) };
}

export async function signInWithPopup(_authInstance, authProvider) {
  const client = requireSupabase();
  const providerName = authProvider?.providerId || "google";
  const { data, error } = await client.auth.signInWithOAuth({
    provider: providerName,
    options: {
      redirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
  return { data };
}

export async function signOut(_authInstance) {
  const client = requireSupabase();
  const { error } = await client.auth.signOut();
  if (error) throw error;
  notify(null);
}

export async function updateProfile(_user, data) {
  const client = requireSupabase();
  const { error } = await client.auth.updateUser({ data });
  if (error) throw error;
}

export async function updateEmail(_user, email) {
  const client = requireSupabase();
  const { error } = await client.auth.updateUser({ email });
  if (error) throw error;
}
