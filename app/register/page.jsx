"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import SearchSelect from "../components/delivery/SearchSelect";
import {
  CURRENCY_OPTIONS,
  DEFAULT_CURRENCY,
  rememberPreferredCurrency,
} from "../lib/currency";

const ROLES = [
  {
    value: "buyer",
    label: "Acheteur",
    icon: "shopping_bag",
    hint: "Commander et se faire livrer.",
  },
  {
    value: "seller",
    label: "Vendeur",
    icon: "storefront",
    hint: "Vendre des produits : un dossier vendeur sera à compléter.",
  },
  {
    value: "delivery_driver",
    label: "Livreur IBXpress",
    icon: "delivery_dining",
    hint: "Livrer des colis : dossier, véhicule et documents seront demandés.",
  },
];

const ROLE_REDIRECT = {
  buyer: "/dashboard",
  seller: "/seller-space",
  delivery_driver: "/driver-space",
};

function normalizePhone(raw) {
  return String(raw ?? "").replace(/[^\d+]/g, "");
}

function isPlausiblePhone(raw) {
  const digits = normalizePhone(raw).replace(/\+/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

export default function RegisterPage() {
  const router = useRouter();
  const { loginWithGoogle } = useAuth() || {};
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("buyer");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [confirmationSent, setConfirmationSent] = useState(false);
  /**
   * Devise d'AFFICHAGE choisie dès l'inscription (FCFA par défaut).
   * Elle est enregistrée dans `profiles.preferred_currency` par le trigger
   * `handle_new_user` (migration 63) : la base reste en FCFA, l'interface convertit.
   */
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setInfo("");

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = normalizePhone(phone);

    if (cleanName.length < 3) {
      setError("Indiquez votre nom complet (3 caractères minimum).");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setError("Adresse e-mail invalide.");
      return;
    }
    if (cleanPhone.length > 0 && !isPlausiblePhone(cleanPhone)) {
      setError("Numéro de téléphone invalide (8 à 15 chiffres).");
      return;
    }
    if (password !== confirm) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (password.length < 6) {
      setError("Le mot de passe doit contenir au moins 6 caractères.");
      return;
    }
    if (!acceptTerms) {
      setError(
        "Vous devez accepter les conditions d'utilisation et la politique de confidentialité.",
      );
      return;
    }

    setLoading(true);
    try {
      const { createUserWithEmailAndPassword, updateOwnProfile, auth: authRef } = await import(
        "../lib/supabaseAuth"
      );

      const result = await createUserWithEmailAndPassword(authRef, cleanEmail, password, {
        full_name: cleanName,
        displayName: cleanName,
        phone: cleanPhone || null,
        role,
        // Devise d'affichage : reprise par `handle_new_user` en base (migration 63).
        currency,
      });

      /**
       * Le téléphone et le rôle vivent dans `public.profiles` : ils sont
       * indispensables au contact de livraison et à l'orientation de l'espace.
       * Si l'e-mail doit être confirmé, aucune session n'existe encore : le
       * profil sera complété à la première connexion.
       */
      if (result?.session) {
        try {
          await updateOwnProfile({ fullName: cleanName, phone: cleanPhone, role, currency });
        } catch (profileError) {
          console.error("[register] profil:", profileError?.message || profileError);
        }
      }

      // La devise choisie est aussi mémorisée sur l'appareil : les écrans de
      // navigation (panier, fiches produit) s'affichent tout de suite dans la
      // bonne devise, sans attendre la relecture du profil.
      rememberPreferredCurrency(currency);

      if (result?.needsEmailConfirmation) {
        setConfirmationSent(true);
        setInfo(
          "Compte créé. Confirmez votre adresse e-mail (un message vient de vous être envoyé) "
            + `pour activer votre espace ${role === "delivery_driver" ? "livreur" : role === "seller" ? "vendeur" : "acheteur"}.`,
        );
        return;
      }

      // Vérification : la destination dépend du rôle réellement enregistré.
      try {
        const { resolveUserLanding } = await import("../lib/supabaseAuth");
        const landing = await resolveUserLanding();
        router.push(landing.path === "/dashboard" ? (ROLE_REDIRECT[role] ?? "/dashboard") : landing.path);
      } catch {
        router.push(ROLE_REDIRECT[role] ?? "/dashboard");
      }
    } catch (err) {
      const message = String(err?.message ?? "");
      setError(
        /already registered|already exists|user already/i.test(message)
          ? "Un compte existe déjà avec cette adresse e-mail."
          : message || "Erreur lors de l'inscription.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function resendConfirmation() {
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const { resendConfirmationEmail } = await import("../lib/supabaseAuth");
      await resendConfirmationEmail(email.trim().toLowerCase());
      setInfo("Un nouvel e-mail de confirmation vient d'être envoyé.");
    } catch (err) {
      setError(err?.message || "Impossible de renvoyer l'e-mail de confirmation.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError("");
    setLoading(true);
    try {
      await loginWithGoogle?.();
      router.push(ROLE_REDIRECT[role] ?? "/dashboard");
    } catch (err) {
      setError(err.message?.replace("Firebase: ", "") || "Erreur connexion Google");
    } finally {
      setLoading(false);
    }
  }

  const strength = password.length === 0 ? 0 : password.length < 6 ? 1 : password.length < 10 ? 2 : 3;
  const strengthLabel = ["", "Faible", "Moyen", "Fort"];
  const strengthColor = ["", "bg-red-400", "bg-amber-400", "bg-green-400"];

  return (
    <MainLayout>
      <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-8 py-10 text-center">
              <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <span className="material-icons text-white text-3xl" aria-hidden="true">person_add</span>
              </div>
              <h1 className="text-2xl font-extrabold text-white">Créer un compte</h1>
              <p className="text-orange-100 text-sm mt-1">Rejoignez la communauté IBXpress</p>
            </div>

            <div className="px-8 py-8">
              {error && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-6">
                  <span className="material-icons text-base" aria-hidden="true">error</span>
                  {error}
                </div>
              )}

              {info && (
                <div className="flex items-start gap-2 bg-green-50 border border-green-200 text-green-800 rounded-xl p-3 text-sm mb-6">
                  <span className="material-icons text-base" aria-hidden="true">mark_email_read</span>
                  <span>{info}</span>
                </div>
              )}

              {confirmationSent && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 mb-6">
                  <p className="text-sm font-bold text-amber-900 mb-1">
                    Confirmation de votre e-mail requise
                  </p>
                  <p className="text-xs text-amber-800 mb-3">
                    Nous avons envoyé un lien de confirmation à <strong>{email}</strong>. Sans cette
                    confirmation, votre compte n&apos;est pas actif et vous ne pourrez pas vous
                    connecter. Pensez à vérifier vos courriers indésirables.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={resendConfirmation}
                      disabled={loading}
                      className="text-xs font-bold px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                    >
                      Renvoyer l&apos;e-mail
                    </button>
                    <Link href="/login" className="text-xs font-bold text-orange-600 hover:underline">
                      Aller à la connexion
                    </Link>
                  </div>
                </div>
              )}

              {/* Google */}
              <button
                onClick={handleGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 py-3 rounded-xl border-2 border-gray-200 font-semibold text-gray-700 hover:bg-gray-50 transition-all mb-6 disabled:opacity-60"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                S&apos;inscrire avec Google
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-xs text-gray-400 font-medium">ou par email</span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">Nom complet</label>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">person</span>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Votre nom et prénom"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">Email</label>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">email</span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="vous@exemple.com"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                    Téléphone <span className="text-gray-400 font-normal">(recommandé)</span>
                  </label>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">phone</span>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+228 90 00 00 00"
                      className={`w-full pl-10 pr-4 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm ${
                        phone && !isPlausiblePhone(phone) ? "border-red-300 bg-red-50" : "border-gray-200"
                      }`}
                    />
                  </div>
                  <p className="text-xs text-gray-400 mt-1">
                    Utilisé comme contact de livraison : le livreur doit pouvoir vous joindre.
                  </p>
                  {phone && !isPlausiblePhone(phone) && (
                    <p className="text-xs text-red-500 mt-1">Numéro invalide (8 à 15 chiffres).</p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                    Je m&apos;inscris comme
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {ROLES.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setRole(option.value)}
                        aria-pressed={role === option.value}
                        className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                          role === option.value
                            ? "border-orange-400 bg-orange-50"
                            : "border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="material-icons text-base text-orange-500" aria-hidden="true">
                            {option.icon}
                          </span>
                          <span className="text-xs font-bold text-gray-800">{option.label}</span>
                        </span>
                        <span className="block text-[11px] text-gray-500 mt-1">{option.hint}</span>
                      </button>
                    ))}
                  </div>
                  {role !== "buyer" && (
                    <p className="text-xs text-gray-500 mt-2">
                      Après l&apos;inscription, un dossier à compléter vous sera présenté
                      {role === "delivery_driver"
                        ? " (identité, véhicule, documents, conditions). Un livreur non approuvé ne reçoit aucune mission."
                        : " (activité, documents)."}
                    </p>
                  )}
                </div>

                {/* Devise d'AFFICHAGE (les montants restent enregistrés en FCFA). */}
                <div>
                  <SearchSelect
                    label="Ma devise (prix affichés)"
                    value={currency}
                    options={CURRENCY_OPTIONS}
                    onChange={setCurrency}
                    searchPlaceholder="Rechercher une devise (XOF, euro, dollar…)"
                    hint="Tous les prix sont enregistrés en FCFA : cette devise ne change que l'affichage. Modifiable à tout moment dans vos Paramètres."
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">Mot de passe</label>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">lock</span>
                    <input
                      type={showPwd ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    />
                    <button type="button" onClick={() => setShowPwd((v) => !v)} className="absolute right-3 top-2.5 text-gray-400">
                      <span className="material-icons text-lg" aria-hidden="true">{showPwd ? "visibility_off" : "visibility"}</span>
                    </button>
                  </div>
                  {password && (
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex gap-1 flex-1">
                        {[1, 2, 3].map((l) => (
                          <div key={l} className={`h-1 flex-1 rounded-full transition-colors ${strength >= l ? strengthColor[strength] : "bg-gray-200"}`} />
                        ))}
                      </div>
                      <span className="text-xs text-gray-500">{strengthLabel[strength]}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">Confirmer le mot de passe</label>
                  <div className="relative">
                    <span className="material-icons absolute left-3 top-2.5 text-gray-400 text-lg" aria-hidden="true">lock_clock</span>
                    <input
                      type={showPwd ? "text" : "password"}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      required
                      placeholder="••••••••"
                      className={`w-full pl-10 pr-4 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm ${
                        confirm && confirm !== password ? "border-red-300 bg-red-50" : "border-gray-200"
                      }`}
                    />
                  </div>
                  {confirm && confirm !== password && (
                    <p className="text-xs text-red-500 mt-1">Les mots de passe ne correspondent pas</p>
                  )}
                </div>

                <div className="flex items-start gap-2.5 bg-gray-50 border border-gray-200 rounded-xl p-3">
                  <input
                    id="accept-terms"
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-orange-500"
                  />
                  <label htmlFor="accept-terms" className="text-xs text-gray-600 leading-relaxed">
                    J&apos;accepte les{" "}
                    <Link href="/terms-of-use" className="text-orange-600 font-semibold hover:underline">
                      conditions d&apos;utilisation
                    </Link>{" "}
                    et la{" "}
                    <Link href="/privacy-policy" className="text-orange-600 font-semibold hover:underline">
                      politique de confidentialité
                    </Link>
                    , y compris le traitement des données nécessaires à la livraison (adresses et,
                    pour les livreurs, position pendant une mission active).
                  </label>
                </div>
                <Link className="text-sm text-orange-700 underline" href="/trust?context=registration">Centre de confiance et de sécurité</Link>

                <button
                  type="submit"
                  disabled={loading || !acceptTerms || (confirm && confirm !== password)}
                  className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors disabled:opacity-60 mt-2"
                >
                  {loading ? "Inscription…" : "Créer mon compte"}
                </button>
              </form>

              <p className="text-center text-sm text-gray-500 mt-6">
                Déjà un compte ?{" "}
                <Link href="/login" className="text-orange-500 font-bold hover:underline">
                  Se connecter
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
