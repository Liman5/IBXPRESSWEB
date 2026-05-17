import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";

export const metadata = {
  title: "À propos — IBXpress",
  description: "Découvrez la mission et l'histoire d'IBXpress, la marketplace premium pour l'Afrique.",
};

export default function AboutPage() {
  return (
    <MainLayout>
      {/* Hero */}
      <section className="bg-gradient-to-br from-orange-600 to-amber-500 py-20 text-center text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_70%_30%,white,transparent)]" />
        <div className="relative max-w-4xl mx-auto px-4">
          <div className="w-20 h-20 bg-white/20 rounded-3xl flex items-center justify-center mx-auto mb-6">
            <span className="material-icons text-white text-4xl" aria-hidden="true">info</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-extrabold mb-4">À propos d&apos;IBXpress</h1>
          <p className="text-xl text-orange-100">
            La marketplace pensée pour l&apos;Afrique et le monde
          </p>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 py-14">
        {/* Mission */}
        <div className="grid md:grid-cols-2 gap-10 mb-14 items-center">
          <div>
            <span className="text-orange-500 font-bold text-sm uppercase tracking-wide">Notre mission</span>
            <h2 className="text-3xl font-extrabold text-gray-900 mt-2 mb-4">
              Connecter acheteurs et vendeurs sans frontières
            </h2>
            <p className="text-gray-600 leading-relaxed mb-4">
              IBXpress est née d&apos;une conviction simple : le commerce en ligne doit être accessible à tous, partout en Afrique et dans le monde. Notre plateforme met en relation des milliers de vendeurs vérifiés avec des acheteurs exigeants.
            </p>
            <p className="text-gray-600 leading-relaxed">
              Grâce à notre technologie de pointe, notre service client dédié et notre réseau logistique étendu, nous rendons possible ce qui semblait autrefois complexe.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[
              { icon: "people", value: "50K+", label: "Acheteurs actifs" },
              { icon: "store", value: "2K+", label: "Vendeurs vérifiés" },
              { icon: "inventory_2", value: "100K+", label: "Produits" },
              { icon: "language", value: "45+", label: "Pays" },
            ].map((s) => (
              <div key={s.label} className="bg-white rounded-2xl border border-gray-100 p-5 text-center shadow-sm">
                <span className="material-icons text-orange-500 text-3xl mb-2 block" aria-hidden="true">{s.icon}</span>
                <div className="text-2xl font-extrabold text-gray-900">{s.value}</div>
                <div className="text-xs text-gray-500 mt-1">{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Values */}
        <div className="mb-14">
          <h2 className="text-2xl font-extrabold text-gray-900 text-center mb-8">Nos valeurs</h2>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              { icon: "verified", title: "Confiance", desc: "Tous nos vendeurs sont vérifiés manuellement. Zéro arnaque, zéro compromis." },
              { icon: "bolt", title: "Innovation", desc: "Nous intégrons les dernières technologies pour une expérience d'achat fluide et moderne." },
              { icon: "favorite", title: "Communauté", desc: "IBXpress c'est avant tout une famille de vendeurs et d'acheteurs partageant les mêmes valeurs." },
            ].map((v) => (
              <div key={v.title} className="bg-white rounded-2xl border border-gray-100 p-6 hover:shadow-md transition-shadow">
                <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center mb-4">
                  <span className="material-icons text-orange-500 text-2xl" aria-hidden="true">{v.icon}</span>
                </div>
                <h3 className="font-bold text-gray-900 mb-2">{v.title}</h3>
                <p className="text-gray-500 text-sm leading-relaxed">{v.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* CTA */}
        <div className="bg-gradient-to-r from-orange-500 to-amber-500 rounded-3xl p-10 text-center text-white">
          <h2 className="text-2xl font-extrabold mb-3">Rejoignez l&apos;aventure IBXpress</h2>
          <p className="text-orange-100 mb-6">Que vous soyez acheteur ou vendeur, il y a une place pour vous.</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/register" className="bg-white text-orange-600 font-bold px-8 py-3 rounded-full hover:shadow-lg transition-all">
              Créer un compte
            </Link>
            <Link href="/contact" className="border-2 border-white text-white font-bold px-8 py-3 rounded-full hover:bg-white/10 transition-all">
              Nous contacter
            </Link>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
