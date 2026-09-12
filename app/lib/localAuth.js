const USERS_KEY = "ibx_users";
const SESSION_KEY = "ibx_session";
const listeners = new Set();

function readUsers() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
  } catch {
    return [];
  }
}

function mapUser(user) {
  return user ? { uid: user.uid, email: user.email, displayName: user.displayName || null, photoURL: null } : null;
}

function currentSession() {
  if (typeof window === "undefined") return null;
  try {
    return mapUser(JSON.parse(localStorage.getItem(SESSION_KEY) || "null"));
  } catch {
    return null;
  }
}

function notify(user) {
  listeners.forEach((listener) => listener(mapUser(user)));
}

export const auth = {
  get currentUser() {
    return currentSession();
  },
  onAuthStateChanged(callback) {
    listeners.add(callback);
    callback(currentSession());
    return () => listeners.delete(callback);
  },
};

export class GoogleAuthProvider {}
export const provider = new GoogleAuthProvider();

export function onAuthStateChanged(_auth, callback) {
  return auth.onAuthStateChanged(callback);
}

export function getAuth() {
  return auth;
}

export async function signInWithEmailAndPassword(_auth, email, password) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const user = readUsers().find((candidate) => String(candidate.email || "").trim().toLowerCase() === normalizedEmail && candidate.password === password);
  if (!user) throw new Error("Identifiants incorrects. Vérifiez votre email et mot de passe.");
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  notify(user);
  return { user: mapUser(user) };
}

export async function createUserWithEmailAndPassword(_auth, email, password) {
  const users = readUsers();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (users.some((candidate) => String(candidate.email || "").trim().toLowerCase() === normalizedEmail)) throw new Error("Cette adresse email est déjà utilisée.");
  const user = { uid: `local_${Date.now()}`, email: normalizedEmail, password, displayName: "" };
  localStorage.setItem(USERS_KEY, JSON.stringify([...users, user]));
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  notify(user);
  return { user: mapUser(user) };
}

export async function signInWithPopup() {
  const user = { uid: `google_${Date.now()}`, email: "google-user@local.test", displayName: "Utilisateur Google" };
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  notify(user);
  return { user: mapUser(user) };
}

export async function signOut() {
  localStorage.removeItem(SESSION_KEY);
  notify(null);
}

export async function updateProfile(user, data) {
  const users = readUsers().map((candidate) => candidate.uid === user?.uid ? { ...candidate, ...data, displayName: data.displayName || data.full_name || candidate.displayName } : candidate);
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  const session = { ...JSON.parse(localStorage.getItem(SESSION_KEY) || "{}"), ...data };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  notify(session);
}
