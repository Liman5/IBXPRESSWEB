"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";

export default function LoginPage() {
  const router = useRouter();
  const { loginWithGoogle } = useAuth() || {};
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { signInWithEmailAndPassword, auth, resolveUserLanding } = await import(
        "../lib/supabaseAuth"
      );
      await signInWithEmailAndPassword(auth, email.trim(), password);

      // §8 : un livreur doit arriver dans SON espace, un vendeur dans le sien.
      // En cas d'échec (mode local sans Supabase), on retombe sur l'accueil.
      let destination = "/dashboard";
      try {
        const landing = await resolveUserLanding();
        destination = landing.path;
      } catch (landingError) {
        console.error("[login] redirection:", landingError?.message || landingError);
      }
      router.push(destination);
    } catch (err) {
      setError(err.message || "Identifiants incorrects. Vérifiez votre email et mot de passe.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError("");
    setLoading(true);
    try {
      await loginWithGoogle?.();
      let destination = "/dashboard";
      try {
        const { resolveUserLanding } = await import("../lib/supabaseAuth");
        const landing = await resolveUserLanding();
        destination = landing.path;
      } catch (landingError) {
        console.error("[login] redirection Google:", landingError?.message || landingError);
      }
      router.push(destination);
    } catch (err) {
      setError(err.message?.replace("Firebase: ", "") || "Erreur connexion Google");
    } finally {
      setLoading(false);
    }
  }

  return (
    <MainLayout>
      <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          {/* Card */}
          <div className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-8 py-10 text-center">
              <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <span className="material-icons text-white text-3xl" aria-hidden="true">lock_open</span>
              </div>
              <h1 className="text-2xl font-extrabold text-white">Bon retour !</h1>
              <p className="text-orange-100 text-sm mt-1">Connectez-vous à votre compte IBXpress</p>
            </div>

            <div className="px-8 py-8">
              {error && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-6">
                  <span className="material-icons text-base" aria-hidden="true">error</span>
                  {error}
                </div>
              )}

              {/* Google */}
              <button
                onClick={handleGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 py-3 rounded-xl border-2 border-gray-200 font-semibold text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all mb-6 disabled:opacity-60"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                Continuer avec Google
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-xs text-gray-400 font-medium">ou par email</span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
                    <button
                      type="button"
                      onClick={() => setShowPwd((v) => !v)}
                      className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600"
                    >
                      <span className="material-icons text-lg" aria-hidden="true">{showPwd ? "visibility_off" : "visibility"}</span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors disabled:opacity-60 mt-2"
                >
                  {loading ? "Connexion…" : "Se connecter"}
                </button>
              </form>

              <p className="text-center text-sm text-gray-500 mt-6">
                Pas encore de compte ?{" "}
                <Link href="/register" className="text-orange-500 font-bold hover:underline">
                  S&apos;inscrire
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
