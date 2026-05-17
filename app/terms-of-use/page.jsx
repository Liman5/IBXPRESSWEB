import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";

export const metadata = {
  title: "Conditions d'utilisation — IBXpress",
};

export default function TermsOfUsePage() {
  const sections = [
    { title: "Acceptation des conditions", content: "En utilisant IBXpress, vous acceptez les présentes conditions d'utilisation. Si vous n'êtes pas d'accord, veuillez cesser d'utiliser la plateforme." },
    { title: "Utilisation de la plateforme", content: "IBXpress est une marketplace mettant en relation acheteurs et vendeurs. Vous vous engagez à utiliser la plateforme de manière légale et à ne pas publier de contenu frauduleux ou illicite." },
    { title: "Comptes vendeurs", content: "Pour vendre sur IBXpress, vous devez fournir des informations exactes, respecter les règles de qualité des produits et traiter les commandes dans les délais impartis." },
    { title: "Responsabilité", content: "IBXpress agit comme intermédiaire. Nous ne sommes pas responsables des litiges entre acheteurs et vendeurs, mais nous disposons d'un service de médiation." },
    { title: "Propriété intellectuelle", content: "Tout le contenu d'IBXpress (logo, design, textes) est protégé par les droits de propriété intellectuelle. Toute reproduction non autorisée est interdite." },
    { title: "Modifications", content: "IBXpress se réserve le droit de modifier ces conditions à tout moment. Les utilisateurs seront notifiés par email des changements importants." },
  ];

  return (
    <MainLayout>
      <section className="bg-gradient-to-r from-gray-800 to-gray-900 py-14 text-center text-white">
        <div className="max-w-3xl mx-auto px-4">
          <span className="material-icons text-4xl text-orange-400 mb-3 block" aria-hidden="true">gavel</span>
          <h1 className="text-3xl font-extrabold mb-2">Conditions d&apos;utilisation</h1>
          <p className="text-gray-300 text-sm">Dernière mise à jour : Octobre 2025</p>
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="flex flex-col gap-8">
          {sections.map((s, i) => (
            <div key={i} className="bg-white rounded-2xl border border-gray-100 p-6">
              <h2 className="font-bold text-gray-900 text-lg mb-3 flex items-center gap-2">
                <span className="w-7 h-7 bg-orange-100 text-orange-600 rounded-lg flex items-center justify-center text-sm font-extrabold shrink-0">{i + 1}</span>
                {s.title}
              </h2>
              <p className="text-gray-600 leading-relaxed">{s.content}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 text-center">
          <Link href="/contact" className="text-orange-500 font-semibold hover:underline">
            Des questions ? Contactez-nous →
          </Link>
        </div>
      </div>
    </MainLayout>
  );
}
