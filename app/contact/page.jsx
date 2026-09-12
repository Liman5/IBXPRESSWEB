"use client";
import { useState } from "react";
import MainLayout from "../components/layout/MainLayout";

const CONTACT_METHODS = [
  { icon: "email", label: "Email", value: "contact@ibxpress.com", href: "mailto:contact@ibxpress.com" },
  { icon: "chat", label: "Chat en direct", value: "Lun–Ven 9h–18h", href: "#" },
  { icon: "phone", label: "Téléphone", value: "+212 6 00 00 00 00", href: "tel:+212600000000" },
];

const FAQ = [
  { q: "Comment devenir vendeur ?", a: "Rendez-vous sur la page Espace Vendeur, remplissez le formulaire et notre équipe validera votre compte sous 48h." },
  { q: "Quels modes de paiement acceptez-vous ?", a: "Nous acceptons les cartes bancaires (Visa, Mastercard), le virement, le paiement mobile (Wave, Orange Money) et le COD." },
  { q: "Comment suivre ma commande ?", a: "Connectez-vous à votre compte, rendez-vous dans 'Mes commandes' et cliquez sur la commande pour voir son suivi en temps réel." },
  { q: "Quelle est votre politique de retour ?", a: "Vous disposez de 30 jours pour retourner tout produit défectueux ou non conforme. Les retours sont gratuits." },
];

export default function ContactPage() {
  const [form, setForm] = useState({ name: "", email: "", subject: "", message: "" });
  const [sent, setSent] = useState(false);
  const [open, setOpen] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  /**
   * Envoi RÉEL du message : `POST /api/contact` enregistre le message dans
   * `public.contact_messages` (migration 30). Auparavant cette page affichait
   * « Message envoyé ! » sans rien transmettre ni enregistrer.
   */
  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSending(true);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.name,
          email: form.email,
          subject: form.subject,
          message: form.message,
          source: "web",
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const details = payload?.errors?.length ? ` ${payload.errors.join(" ")}` : "";
        setError(payload?.error ? `${payload.error}${details}` : "Message non envoyé. Réessayez.");
        return;
      }

      setSent(true);
    } catch {
      setError("Serveur injoignable. Vérifiez votre connexion puis réessayez.");
    } finally {
      setSending(false);
    }
  }

  return (
    <MainLayout>
      {/* Hero */}
      <section className="bg-gradient-to-br from-blue-600 to-blue-500 py-16 text-center text-white">
        <div className="max-w-3xl mx-auto px-4">
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <span className="material-icons text-white text-3xl" aria-hidden="true">support_agent</span>
          </div>
          <h1 className="text-4xl font-extrabold mb-3">Contactez-nous</h1>
          <p className="text-blue-100">Notre équipe est disponible pour vous aider</p>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 py-12">
        <div className="grid lg:grid-cols-3 gap-8">
          {/* Contact info */}
          <div className="flex flex-col gap-5">
            {CONTACT_METHODS.map((m) => (
              <a
                key={m.label}
                href={m.href}
                className="flex items-center gap-4 bg-white rounded-2xl border border-gray-100 p-5 hover:border-orange-200 hover:shadow-md transition-all group"
              >
                <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-500 text-2xl group-hover:scale-110 transition-transform" aria-hidden="true">{m.icon}</span>
                </div>
                <div>
                  <div className="font-bold text-gray-900 text-sm">{m.label}</div>
                  <div className="text-gray-500 text-sm">{m.value}</div>
                </div>
              </a>
            ))}

            {/* FAQ */}
            <div className="bg-white rounded-2xl border border-gray-100 p-5 mt-2">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-orange-500 text-base" aria-hidden="true">help</span>
                FAQ
              </h2>
              <div className="flex flex-col gap-2">
                {FAQ.map((f, i) => (
                  <div key={i} className="border-b border-gray-50 last:border-0 pb-2 last:pb-0">
                    <button
                      onClick={() => setOpen(open === i ? null : i)}
                      className="w-full text-left text-sm font-semibold text-gray-800 flex items-center justify-between gap-2 py-1.5"
                    >
                      <span>{f.q}</span>
                      <span className="material-icons text-gray-400 text-base shrink-0 transition-transform duration-200" style={{ transform: open === i ? "rotate(180deg)" : "none" }} aria-hidden="true">expand_more</span>
                    </button>
                    {open === i && (
                      <p className="text-xs text-gray-500 leading-relaxed pb-2">{f.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Form */}
          <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-100 shadow-sm p-8">
            {sent ? (
              <div className="flex flex-col items-center justify-center py-16 gap-4 text-center">
                <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center">
                  <span className="material-icons text-green-500 text-4xl" aria-hidden="true">check_circle</span>
                </div>
                <h2 className="text-2xl font-extrabold text-gray-900">Message envoyé !</h2>
                <p className="text-gray-500 max-w-sm">
                  Merci de nous avoir contacté. Notre équipe vous répondra dans les 24h.
                </p>
                <button
                  onClick={() => { setSent(false); setForm({ name: "", email: "", subject: "", message: "" }); }}
                  className="mt-2 px-6 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors"
                >
                  Envoyer un autre message
                </button>
              </div>
            ) : (
              <>
                <h2 className="text-xl font-extrabold text-gray-900 mb-6">Envoyez-nous un message</h2>
                {error && (
                  <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-4">
                    <span className="material-icons text-base" aria-hidden="true">error</span>
                    {error}
                  </div>
                )}
                <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">Nom complet</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required
                      placeholder="Votre nom"
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">Email</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      required
                      placeholder="votre@email.com"
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">Sujet</label>
                    <select
                      value={form.subject}
                      onChange={(e) => setForm({ ...form, subject: e.target.value })}
                      required
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                    >
                      <option value="">Choisir un sujet</option>
                      <option>Commande / Livraison</option>
                      <option>Problème paiement</option>
                      <option>Devenir vendeur</option>
                      <option>Signaler un problème</option>
                      <option>Autre</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">Message</label>
                    <textarea
                      value={form.message}
                      onChange={(e) => setForm({ ...form, message: e.target.value })}
                      required
                      rows={5}
                      placeholder="Décrivez votre problème ou question en détail..."
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm resize-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={sending}
                      className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <span className="material-icons text-base" aria-hidden="true">send</span>
                      {sending ? "Envoi…" : "Envoyer le message"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
