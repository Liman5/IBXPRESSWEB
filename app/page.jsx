"use client";
import { Suspense } from "react";
import Link from "next/link";
import MainLayout from "./components/layout/MainLayout";
import AppFooter from "./components/layout/AppFooter";
import { useDisplayCurrency } from "./lib/useDisplayCurrency";
import { mockProducts, mockSellers, CATEGORIES } from "./lib/mockMarketplace";

function HomeHero() {
  /** Prix affichés dans la devise choisie (les produits sont enregistrés en FCFA). */
  const { money } = useDisplayCurrency();
  return (
    <section className="relative bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 overflow-hidden">
      <div className="absolute inset-0 opacity-10">
        <div className="absolute top-10 left-10 w-32 h-32 bg-white rounded-full blur-3xl" />
        <div className="absolute bottom-10 right-10 w-48 h-48 bg-white rounded-full blur-3xl" />
      </div>
      <div className="relative max-w-7xl mx-auto px-4 py-16 md:py-24 flex flex-col md:flex-row items-center gap-10">
        <div className="flex-1 text-center md:text-left">
          <div className="inline-flex items-center gap-2 bg-white/20 rounded-full px-4 py-1.5 text-sm text-white font-medium mb-6">
            <span className="material-icons text-base" aria-hidden="true">bolt</span>
            Marketplace #1 en Afrique
          </div>
          <div className="flex items-center justify-center md:justify-start gap-3 mb-6">
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-white leading-tight">
              Achetez et vendez<br/>
              <span className="text-amber-200">sans frontières</span>
            </h1>
            <img
              src="/wired-lineal-981-avatars-chatting-hover-conversation.webp"
              alt=""
              aria-hidden="true"
              className="w-16 h-16 md:w-24 md:h-24 lg:w-28 lg:h-28 object-contain shrink-0"
            />
          </div>
          <p className="text-lg text-orange-100 mb-8 max-w-lg">
            Des milliers de produits, des vendeurs vérifiés, des prix imbattables. Livraison partout en Afrique.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
            <Link
              href="/dashboard"
              className="px-8 py-3.5 bg-white text-orange-600 font-bold rounded-full hover:shadow-xl hover:scale-105 transition-all"
            >
              Explorer la marketplace
            </Link>
            <Link
              href="/seller-space"
              className="px-8 py-3.5 bg-transparent border-2 border-white text-white font-bold rounded-full hover:bg-white/10 transition-all"
            >
              Devenir vendeur
            </Link>
          </div>
        </div>
        <div className="flex-1 hidden md:flex justify-end">
          <div className="relative w-80 h-80">
            <div className="absolute inset-0 bg-white/10 rounded-3xl rotate-6" />
            <div className="absolute inset-0 bg-white/10 rounded-3xl -rotate-3" />
            <div className="relative bg-white rounded-3xl p-6 shadow-2xl">
              <div className="grid grid-cols-2 gap-3">
                {mockProducts.slice(0, 4).map((p) => (
                  <div key={p.id} className="bg-gray-50 rounded-xl overflow-hidden">
                    <img src={p.images?.[0] || p.image} alt={p.title} className="w-full h-24 object-cover" />
                    <div className="p-2">
                      <div className="text-xs font-bold text-gray-800 truncate">{p.title}</div>
                      <div className="text-orange-500 font-extrabold text-sm">{money(p.price, p.currency)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Stats bar */}
      <div className="relative bg-white/10 backdrop-blur-sm border-t border-white/20">
        <div className="max-w-7xl mx-auto px-4 py-4 grid grid-cols-2 md:grid-cols-4 gap-4 text-center text-white">
          {[
            { icon: "people", value: "50K+", label: "Acheteurs actifs" },
            { icon: "store", value: "2K+", label: "Vendeurs vérifiés" },
            { icon: "inventory_2", value: "100K+", label: "Produits listés" },
            { icon: "local_shipping", value: "45+", label: "Pays livrés" },
          ].map((s) => (
            <div key={s.label} className="flex flex-col items-center gap-1">
              <span className="material-icons text-amber-200 text-2xl" aria-hidden="true">{s.icon}</span>
              <span className="text-2xl font-extrabold">{s.value}</span>
              <span className="text-xs text-orange-100">{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CategoryStrip() {
  return (
    <section className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-xl font-bold text-gray-900">Catégories populaires</h2>
        <Link href="/dashboard" className="text-orange-500 text-sm font-semibold hover:underline">
          Voir tout →
        </Link>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
        {CATEGORIES.map((cat) => (
          <Link
            key={cat.slug}
            href={`/category/${cat.slug}`}
            className="flex flex-col items-center min-w-[80px] gap-2 p-3 bg-white rounded-2xl border border-gray-100 hover:border-orange-300 hover:shadow-md transition-all group shrink-0"
          >
            <span className="material-icons text-2xl text-orange-400 group-hover:text-orange-500 transition-colors" aria-hidden="true">
              {cat.icon}
            </span>
            <span className="text-xs text-gray-700 font-medium text-center leading-tight">{cat.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function FeaturedProducts() {
  /** Prix affichés dans la devise choisie (les produits sont enregistrés en FCFA). */
  const { money } = useDisplayCurrency();
  const featured = mockProducts.filter((p) => p.rating >= 4.5).slice(0, 8);
  return (
    <section className="max-w-7xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Produits vedettes</h2>
          <p className="text-sm text-gray-500">Les meilleures offres du moment</p>
        </div>
        <Link href="/dashboard" className="text-orange-500 text-sm font-semibold hover:underline">
          Voir tout →
        </Link>
      </div>
      <div className="grid grid-cols-5 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-4">
        {featured.map((p) => (
          <Link
            key={p.id}
            href={`/marketplace/product/${p.id}`}
            className="bg-white rounded-xl sm:rounded-2xl border border-gray-100 hover:border-orange-200 hover:shadow-lg transition-all group overflow-hidden"
          >
            <div className="aspect-square overflow-hidden bg-gray-50">
              <img
                src={p.images?.[0] || p.image}
                alt={p.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="p-1.5 sm:p-3">
              <div className="text-[10px] sm:text-sm font-medium text-gray-800 line-clamp-1 sm:line-clamp-2 mb-1 sm:mb-2">{p.title}</div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-orange-500 font-extrabold text-xs sm:text-base">{money(p.price, p.currency)}</span>
                <div className="hidden sm:flex items-center gap-1">
                  <span className="material-icons text-yellow-400 text-sm" aria-hidden="true">star</span>
                  <span className="text-xs text-gray-500">{typeof p.rating === "number" ? p.rating.toFixed(1) : ""}</span>
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function LiveVendors() {
  const liveSellers = mockSellers.filter((s) => s.isLive);
  if (!liveSellers.length) return null;
  return (
    <section className="bg-gradient-to-r from-red-50 to-orange-50 border-y border-orange-100 py-8">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex items-center gap-3 mb-5">
          <span className="flex items-center gap-1.5 bg-red-500 text-white text-xs font-bold px-3 py-1 rounded-full animate-pulse">
            <span className="w-2 h-2 bg-white rounded-full" />
            LIVE
          </span>
          <h2 className="text-xl font-bold text-gray-900">Vendeurs en direct</h2>
        </div>
        <div className="flex gap-4 overflow-x-auto pb-2">
          {liveSellers.map((s) => (
            <Link
              key={s.id}
              href={`/dashboard/vendor/${s.id}`}
              className="flex flex-col items-center min-w-[120px] gap-2 group"
            >
              <div className="relative">
                <img
                  src={s.avatar}
                  alt={s.name}
                  className="w-16 h-16 rounded-full border-4 border-red-400 object-cover group-hover:scale-105 transition-transform"
                />
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                  LIVE
                </span>
              </div>
              <span className="text-xs font-semibold text-gray-700 text-center truncate w-full px-1">
                {s.name}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function PromoSection() {
  return (
    <section className="max-w-7xl mx-auto px-4 py-8">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2 bg-gradient-to-r from-blue-600 to-blue-500 rounded-3xl p-8 text-white relative overflow-hidden">
          <div className="absolute right-0 top-0 w-40 h-40 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2" />
          <div className="relative">
            <div className="text-sm font-semibold bg-white/20 inline-block px-3 py-1 rounded-full mb-4">Offre spéciale</div>
            <h3 className="text-2xl font-extrabold mb-2">Jusqu&apos;à -60%</h3>
            <p className="text-blue-100 mb-6">Sur les produits électroniques sélectionnés</p>
            <Link
              href="/category/electronics"
              className="inline-block bg-white text-blue-600 font-bold px-6 py-2.5 rounded-full hover:shadow-lg hover:scale-105 transition-all"
            >
              Voir les offres
            </Link>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="bg-gradient-to-br from-orange-500 to-amber-500 rounded-3xl p-6 text-white relative overflow-hidden flex-1">
            <span className="material-icons text-4xl opacity-20 absolute right-3 bottom-3" aria-hidden="true">local_shipping</span>
            <div className="text-xs font-bold bg-white/20 px-2 py-0.5 rounded-full inline-block mb-2">Livraison</div>
            <h4 className="font-extrabold text-lg">Gratuite</h4>
            <p className="text-orange-100 text-sm">à partir de 50€</p>
          </div>
          <div className="bg-gradient-to-br from-purple-500 to-pink-500 rounded-3xl p-6 text-white relative overflow-hidden flex-1">
            <span className="material-icons text-4xl opacity-20 absolute right-3 bottom-3" aria-hidden="true">replay</span>
            <div className="text-xs font-bold bg-white/20 px-2 py-0.5 rounded-full inline-block mb-2">Retours</div>
            <h4 className="font-extrabold text-lg">30 jours</h4>
            <p className="text-purple-100 text-sm">satisfait ou remboursé</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustBadges() {
  const badges = [
    { icon: "verified_user", title: "Paiement sécurisé", desc: "Transactions protégées SSL" },
    { icon: "support_agent", title: "Support 24/7", desc: "Nous sommes toujours là" },
    { icon: "local_shipping", title: "Livraison rapide", desc: "Express 24-48h disponible" },
    { icon: "autorenew", title: "Retours faciles", desc: "Politique 30 jours" },
  ];
  return (
    <section className="bg-white border-t border-gray-100">
      <div className="max-w-7xl mx-auto px-4 py-10 grid grid-cols-2 md:grid-cols-4 gap-6">
        {badges.map((b) => (
          <div key={b.title} className="flex items-start gap-4">
            <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center shrink-0">
              <span className="material-icons text-orange-500 text-2xl" aria-hidden="true">{b.icon}</span>
            </div>
            <div>
              <div className="font-bold text-gray-900 text-sm">{b.title}</div>
              <div className="text-gray-500 text-xs mt-0.5">{b.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <MainLayout>
      <HomeHero />
      <CategoryStrip />
      <Suspense>
        <LiveVendors />
        <FeaturedProducts />
        <PromoSection />
        <TrustBadges />
      </Suspense>

      {/* CTA Blog */}
      <section className="max-w-7xl mx-auto px-4 py-10">
        <div className="bg-gradient-to-r from-gray-900 to-gray-800 rounded-3xl p-8 md:p-12 flex flex-col md:flex-row items-center justify-between gap-6 text-white">
          <div>
            <h3 className="text-2xl font-extrabold mb-2">Lisez notre blog</h3>
            <p className="text-gray-300">Conseils, tendances e-commerce et stratégies pour développer votre activité.</p>
          </div>
          <Link
            href="/blog"
            className="shrink-0 bg-orange-500 text-white font-bold px-8 py-3 rounded-full hover:bg-orange-600 hover:scale-105 transition-all"
          >
            Voir les articles
          </Link>
        </div>
      </section>

      {/* Pied de page : l'accueil est la SEULE page qui le porte. Toutes les
          autres pages gardent la navigation de gauche et rien d'autre. */}
      <AppFooter />
    </MainLayout>
  );
}
