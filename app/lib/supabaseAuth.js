import { requireSupabase, supabase } from "./supabaseClient";
import { isSupportedCurrency, normalizeCurrency } from "./currency";

function mapUser(user) {
  if (!user) return null;
  return {
    uid: user.id,
    email: user.email,
    displayName: user.user_metadata?.displayName || user.user_metadata?.full_name || null,
    photoURL: user.user_metadata?.avatar_url || null,
    /**
     * Devise choisie à l'inscription (métadonnées Supabase). `public.profiles`
     * reste la source de vérité ; cette valeur sert au premier affichage, avant
     * même que le profil ne soit relu.
     */
    preferredCurrency: isSupportedCurrency(user.user_metadata?.currency)
      ? String(user.user_metadata.currency).toUpperCase()
      : null,
    raw: user,
  };
}

let currentUser = null;
let initialized = false;
const listeners = new Set();

async function initialize() {
  if (initialized || !supabase) return;
  initialized = true;
  const { data } = await supabase.auth.getSession();
  currentUser = mapUser(data?.session?.user || null);
  listeners.forEach((listener) => listener(currentUser));
  supabase.auth.onAuthStateChange((_event, session) => {
    currentUser = mapUser(session?.user || null);
    listeners.forEach((listener) => listener(currentUser));
  });
}

export const auth = {
  get currentUser() {
    return currentUser;
  },
  onAuthStateChanged(callback) {
    initialize().catch((error) => console.error("Supabase auth error:", error));
    listeners.add(callback);
    callback(currentUser);
    return () => listeners.delete(callback);
  },
};

export class GoogleAuthProvider {
  constructor() {
    this.providerId = "google";
  }
}

export const provider = new GoogleAuthProvider();

export async function signInWithEmailAndPassword(_auth, email, password) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  currentUser = mapUser(data.user);
  return { user: currentUser };
}

export async function createUserWithEmailAndPassword(_auth, email, password, metadata = {}) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: metadata },
  });
  if (error) throw error;
  currentUser = mapUser(data.user);
  return {
    user: currentUser,
    session: data.session ?? null,
    /**
     * true lorsque Supabase exige la confirmation de l'e-mail : aucune session
     * n'est ouverte et l'utilisateur ne doit PAS être redirigé comme s'il était
     * connecté (il verrait une page vide).
     */
    needsEmailConfirmation: !data.session && Boolean(data.user),
    raw: data,
  };
}

/**
 * Complète le profil applicatif (public.profiles) après l'inscription.
 * La RLS `profiles_update_own` autorise l'utilisateur à modifier SA ligne.
 */
export async function updateOwnProfile({ fullName, phone, role, currency }) {
  const client = requireSupabase();
  const { data } = await client.auth.getUser();
  const userId = data?.user?.id;
  if (!userId) throw new Error("Aucun utilisateur connecté : profil non enregistré.");

  const patch = {};
  if (typeof fullName === "string" && fullName.trim().length > 0) {
    patch.full_name = fullName.trim();
  }
  if (typeof phone === "string" && phone.trim().length > 0) {
    patch.phone = phone.trim();
  }
  if (typeof role === "string" && role.trim().length > 0) {
    patch.role = role.trim();
  }
  /**
   * Devise d'affichage choisie à l'inscription. Un code inconnu n'est jamais
   * écrit tel quel : il retombe sur le FCFA (contrainte `profiles_preferred_currency_check`).
   */
  if (isSupportedCurrency(currency)) {
    patch.preferred_currency = normalizeCurrency(currency);
  }

  if (Object.keys(patch).length === 0) return null;

  const { data: updated, error } = await client
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (error) throw error;
  return updated ?? null;
}

/** Renvoi de l'e-mail de confirmation (Supabase). */
export async function resendConfirmationEmail(email) {
  const client = requireSupabase();
  const { error } = await client.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
  });
  if (error) throw error;
  return true;
}

/** Espace dédié à chaque rôle. */
export const ROLE_LANDING_PATHS = {
  buyer: "/dashboard",
  seller: "/seller-space",
  delivery_driver: "/driver-dashboard",
  admin: "/admin",
};

export function landingPathForRole(role) {
  return ROLE_LANDING_PATHS[role] ?? "/dashboard";
}

/**
 * Destination RÉELLE de l'utilisateur connecté, selon son rôle.
 *
 * Corrige le cas « je me suis inscrit comme livreur mais j'arrive sur l'accueil » :
 *  1. le rôle est lu dans `public.profiles` ;
 *  2. s'il n'y a pas encore été écrit (inscription faite avant confirmation de
 *     l'e-mail : aucune session n'existait alors), il est complété depuis les
 *     métadonnées du compte, ainsi que le téléphone ;
 *  3. le chemin de l'espace correspondant est renvoyé.
 */
export async function resolveUserLanding() {
  const client = requireSupabase();
  const { data } = await client.auth.getUser();
  const user = data?.user ?? null;

  if (!user) return { role: null, path: "/login", completed: false };

  const metadataRole =
    typeof user.user_metadata?.role === "string" ? user.user_metadata.role : null;
  const metadataPhone =
    typeof user.user_metadata?.phone === "string" && user.user_metadata.phone.length > 0
      ? user.user_metadata.phone
      : null;
  const metadataName =
    typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null;

  const { data: profile } = await client
    .from("profiles")
    .select("role, phone, full_name")
    .eq("id", user.id)
    .maybeSingle();

  let role = profile?.role ?? null;

  /**
   * Rattrapage du rôle choisi à l'inscription.
   *
   * ⚠️ Les métadonnées sont écrites par le CLIENT : elles ne doivent JAMAIS
   * accorder `admin` (les droits d'administration viennent de la table
   * `admins` — voir `is_admin()`), et elles ne doivent PAS écraser un rôle
   * délibéré (un vendeur dont l'inscription disait `delivery_driver` resterait
   * vendeur). On ne complète donc qu'un rôle absent ou resté par défaut.
   */
  const patch = {};
  const metadataRoleApplicable =
    (metadataRole === "seller" || metadataRole === "delivery_driver") &&
    (role === null || role === "buyer");
  if (metadataRoleApplicable) patch.role = metadataRole;
  if (!profile?.phone && metadataPhone) patch.phone = metadataPhone;
  if (!profile?.full_name && metadataName) patch.full_name = metadataName;

  if (Object.keys(patch).length > 0) {
    const { error } = await client.from("profiles").update(patch).eq("id", user.id);
    if (error) {
      console.error("[auth] complétion du profil:", error.message);
    } else if (patch.role) {
      role = patch.role;
    }
  }

  return { role, path: landingPathForRole(role), completed: Object.keys(patch).length > 0 };
}

export async function signInWithPopup(_auth, authProvider) {
  const client = requireSupabase();
  const { error } = await client.auth.signInWithOAuth({
    provider: authProvider?.providerId || "google",
    options: { redirectTo: window.location.origin },
  });
  if (error) throw error;
}

export async function signOut() {
  const client = requireSupabase();
  const { error } = await client.auth.signOut();
  if (error) throw error;
  currentUser = null;
}

export async function updateProfile(_user, data) {
  const client = requireSupabase();
  const { error } = await client.auth.updateUser({ data });
  if (error) throw error;

  let nextCurrency = null;

  if (_user?.uid) {
    /**
     * `full_name` n'est écrit que s'il est fourni : enregistrer un autre réglage
     * (la devise, par exemple) ne doit pas effacer le nom du compte.
     */
    const patch = {
      full_name: data.full_name || data.displayName || _user.displayName || null,
      avatar_url: data.avatar_url || data.photoURL || null,
    };

    // Devise d'affichage : validée avant écriture (contrainte de la migration 63).
    if (isSupportedCurrency(data.preferred_currency)) {
      patch.preferred_currency = normalizeCurrency(data.preferred_currency);
      nextCurrency = patch.preferred_currency;
    }

    const { error: profileError } = await client
      .from("profiles")
      .update(patch)
      .eq("id", _user.uid);
    if (profileError) throw profileError;
  }

  currentUser = {
    ...currentUser,
    displayName: data.displayName || data.full_name || currentUser?.displayName || null,
    preferredCurrency: nextCurrency ?? currentUser?.preferredCurrency ?? null,
  };
  listeners.forEach((listener) => listener(currentUser));
  return currentUser;
}