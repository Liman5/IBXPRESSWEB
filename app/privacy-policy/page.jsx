import MainLayout from "../components/layout/MainLayout";
import Link from "next/link";

export const metadata = {
  title: "Politique de confidentialité — IBXpress",
};

export default function PrivacyPolicyPage() {
  const sections = [
    { title: "Collecte des données", content: "Nous collectons les informations que vous nous fournissez directement (nom, email, adresse) ainsi que des données de navigation anonymisées pour améliorer votre expérience." },
    { title: "Utilisation des données", content: "Vos données sont utilisées pour : traiter vos commandes, vous envoyer des confirmations, améliorer nos services, et vous contacter si nécessaire." },
    { title: "Partage des données", content: "Nous ne vendons jamais vos données personnelles. Nous partageons uniquement les informations nécessaires avec nos partenaires logistiques pour la livraison de vos commandes." },
    { title: "Localisation des livreurs", content: "Lorsqu'un livreur IBXpress prend en charge une livraison, sa position est enregistrée uniquement pendant la durée de la mission, dans le but d'assurer le suivi de la livraison, la sécurité des personnes et le traitement des incidents. Aucune position n'est collectée en dehors d'une mission active. L'acheteur et le vendeur ne reçoivent qu'une position approximative (arrondie) ; la position exacte n'est accessible qu'à l'équipe IBXpress, pour traiter une réclamation. Les positions sont conservées 90 jours maximum, puis supprimées par une tâche de purge planifiée. Le suivi peut être interrompu par le livreur à tout moment : sans localisation, il ne peut plus accepter de nouvelle mission pendant la mission en cours." },
    { title: "Conservation des données", content: "Nous conservons vos données uniquement le temps nécessaire aux finalités décrites : données de commande et preuves de livraison pour la gestion des litiges, positions des livreurs pendant 90 jours maximum, documents de vérification des livreurs pendant la durée de leur activité sur la plateforme. Ces durées pourront être précisées dans les conditions générales et adaptées aux obligations légales applicables dans chaque pays." },
    { title: "Sécurité", content: "Nous utilisons un chiffrement SSL/TLS pour toutes les transactions. Vos données de paiement ne sont jamais stockées sur nos serveurs." },
    { title: "Cookies", content: "Nous utilisons des cookies essentiels au fonctionnement du site et des cookies analytiques anonymes. Vous pouvez les désactiver dans les paramètres de votre navigateur." },
    { title: "Vos droits", content: "Conformément au RGPD, vous disposez d'un droit d'accès, de rectification, d'effacement et de portabilité de vos données. Contactez-nous à privacy@ibxpress.com." },
  ];

  return (
    <MainLayout>
      <section className="bg-gradient-to-r from-gray-800 to-gray-900 py-14 text-center text-white">
        <div className="max-w-3xl mx-auto px-4">
          <span className="material-icons text-4xl text-orange-400 mb-3 block" aria-hidden="true">privacy_tip</span>
          <h1 className="text-3xl font-extrabold mb-2">Politique de confidentialité</h1>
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
