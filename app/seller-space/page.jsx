"use client";
import { useState } from "react";
import Link from "next/link";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import { supabase } from "../lib/supabaseClient";
import { getFreshAccessToken } from "../lib/auth/accessToken";

const BENEFITS = [
  { icon: "trending_up", title: "Croissance rapide", desc: "Accédez à des milliers d'acheteurs dès votre premier jour." },
  { icon: "verified", title: "Badge vendeur vérifié", desc: "Renforcez la confiance avec un badge de certification IBXpress." },
  { icon: "analytics", title: "Analytics avancés", desc: "Tableaux de bord complets pour piloter vos performances." },
  { icon: "support_agent", title: "Support dédié", desc: "Une équipe de support disponible 7j/7 pour vous accompagner." },
  { icon: "payments", title: "Paiements rapides", desc: "Vos revenus versés en 3 jours ouvrables sur votre compte." },
  { icon: "live_tv", title: "Ventes en direct", desc: "Organisez des sessions LIVE pour booster vos ventes en temps réel." },
];

const STEPS = [
  { num: "01", title: "Créez votre compte", desc: "Inscrivez-vous gratuitement en quelques minutes." },
  { num: "02", title: "Vérifiez votre identité", desc: "Soumettez vos documents pour obtenir le badge vendeur." },
  { num: "03", title: "Listez vos produits", desc: "Importez ou créez vos fiches produits facilement." },
  { num: "04", title: "Commencez à vendre", desc: "Recevez vos premières commandes et gérez votre boutique." },
];

export default function SellerSpacePage() {
  const { user } = useAuth() || {};
  const [form, setForm] = useState({ shopName: "", description: "", phone: "", country: "Maroc" });
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const sellerId = user?.uid || ("ibx_" + form.shopName.toLowerCase().replace(/[^a-z0-9]/g, "_") + "_" + Date.now());
    const settings = {
      shopName: form.shopName,
      shopDescription: form.description,
      contactPhone: form.phone,
      shopLogo: "",
      contactEmail: user?.email || "",
      whatsapp: "",
      instagram: "",
      facebook: "",
      sellerId,
      registrationDate: new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" }),
    };

    localStorage.setItem("ibx_seller_status", "pending");
    localStorage.setItem("ibx_seller_settings", JSON.stringify(settings));
    const applications = JSON.parse(localStorage.getItem("ibx_seller_applications") || "[]");
    const application = {
      id: sellerId,
      user_id: user?.uid || sellerId,
      shop_name: form.shopName,
      description: form.description,
      contact_phone: form.phone,
      application_country: form.country,
      application_status: "pending",
      is_verified: false,
      created_at: new Date().toISOString(),
    };

    if (user?.uid) {
      /**
       * Envoi via l'API serveur : elle valide les champs et force le statut
       * « pending » + `is_verified = false`. Auparavant la page écrivait
       * directement dans `seller_profiles`, ce qui permettait à un compte de
       * s'auto-approuver comme vendeur vérifié.
       */
      try {
        // Jeton de session : l'API exige un utilisateur authentifié. Le jeton est
        // renouvelé s'il était sur le point d'expirer — sans quoi une candidature
        // échouait en « Session expirée » alors que la personne était connectée.
        const accessToken = await getFreshAccessToken();
        if (!accessToken) {
          alert("Session expirée : reconnectez-vous puis renvoyez votre candidature.");
          return;
        }

        const response = await fetch("/api/seller/apply", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            shopName: form.shopName,
            description: form.description,
            phone: form.phone,
            country: form.country,
          }),
        });

        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.ok) {
          alert(
            payload?.error
              ? `Impossible d'envoyer la candidature : ${payload.error}`
              : "Impossible d'envoyer la candidature. Réessayez dans un instant.",
          );
          return;
        }
      } catch {
        alert("Serveur injoignable : candidature non envoyée. Vérifiez votre connexion.");
        return;
      }
    }

    localStorage.setItem("ibx_seller_applications", JSON.stringify([
      ...applications.filter((item) => item.user_id !== application.user_id),
      application,
    ]));
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <MainLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <div className="w-24 h-24 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <span className="material-icons text-green-500 text-5xl" aria-hidden="true">check_circle</span>
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900 mb-3">Demande envoyée !</h1>
          <p className="text-gray-500 mb-8">
            Notre équipe va examiner votre candidature et vous contactera dans les 48h par email.
            Vous pourrez accéder à votre tableau de bord vendeur dès son approbation.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/dashboard"
              className="flex items-center justify-center gap-2 bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 transition-colors"
            >
              Retour à la marketplace
            </Link>
          </div>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      {/* Hero */}
      <section className="bg-gradient-to-br from-orange-600 to-amber-500 py-20 text-white relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2" />
        <div className="relative max-w-4xl mx-auto px-4 text-center">
          <span className="inline-flex items-center gap-2 bg-white/20 text-white text-sm font-semibold px-4 py-1.5 rounded-full mb-6">
            <span className="material-icons text-base" aria-hidden="true">storefront</span>
            Espace Vendeur
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold mb-4">Vendez sur IBXpress</h1>
          <p className="text-xl text-orange-100 mb-8">
            Rejoignez +2000 vendeurs qui font confiance à notre plateforme pour développer leur business
          </p>
          <a href="#apply" className="inline-block bg-white text-orange-600 font-bold px-10 py-4 rounded-full hover:shadow-xl hover:scale-105 transition-all">
            Commencer maintenant — Gratuit
          </a>
        </div>
      </section>

      {/* Benefits */}
      <section className="max-w-6xl mx-auto px-4 py-16">
        <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-10">Pourquoi vendre sur IBXpress ?</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {BENEFITS.map((b) => (
            <div key={b.title} className="bg-white rounded-2xl border border-gray-100 p-6 hover:shadow-lg hover:border-orange-200 transition-all group">
              <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center mb-4 group-hover:bg-orange-500 transition-colors">
                <span className="material-icons text-orange-500 text-2xl group-hover:text-white transition-colors" aria-hidden="true">{b.icon}</span>
              </div>
              <h3 className="font-bold text-gray-900 mb-2">{b.title}</h3>
              <p className="text-gray-500 text-sm leading-relaxed">{b.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Steps */}
      <section className="bg-gray-50 py-16">
        <div className="max-w-5xl mx-auto px-4">
          <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-10">Comment ça marche ?</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {STEPS.map((s, i) => (
              <div key={i} className="text-center">
                <div className="w-16 h-16 bg-orange-500 text-white rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl font-extrabold shadow-lg shadow-orange-200">
                  {s.num}
                </div>
                <h3 className="font-bold text-gray-900 mb-2">{s.title}</h3>
                <p className="text-gray-500 text-sm">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Application form */}
      <section id="apply" className="max-w-2xl mx-auto px-4 py-16">
        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-8">
          <h2 className="text-2xl font-extrabold text-gray-900 mb-2 text-center">Ouvrir votre boutique</h2>
          <p className="text-gray-500 text-center text-sm mb-8">Remplissez le formulaire pour lancer votre activité sur IBXpress</p>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">Nom de votre boutique</label>
              <input
                value={form.shopName}
                onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                required
                placeholder="Ex: Ma Super Boutique"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">Description</label>
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                required
                rows={3}
                placeholder="Décrivez votre activité, vos produits..."
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm resize-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Téléphone</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                  placeholder="+212 6 XX XX XX XX"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Pays</label>
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                >
                  {["Maroc", "Sénégal", "Côte d'Ivoire", "Cameroun", "France", "Autre"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors mt-2"
            >
              Soumettre ma candidature
            </button>
          </form>
        </div>
      </section>
    </MainLayout>
  );
}
