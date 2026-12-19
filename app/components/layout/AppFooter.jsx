import Link from "next/link";

export default function AppFooter() {
  return (
    <footer className="bg-gray-900 text-gray-400 mt-16">
      <div className="max-w-7xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-10">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <span className="material-icons text-orange-400" aria-hidden="true">storefront</span>
              <span className="text-xl font-extrabold text-white">IBX<span className="text-orange-400">press</span></span>
            </div>
            <p className="text-sm leading-relaxed">
              La marketplace premium pour acheter et vendre en Afrique et dans le monde.
            </p>
          </div>

          {/* Links */}
          <div>
            <h4 className="text-white font-semibold mb-4">Marketplace</h4>
            <ul className="space-y-2 text-sm">
              <li><Link href="/dashboard" className="hover:text-orange-400 transition-colors">Accueil boutique</Link></li>
              <li><Link href="/dashboard/vendors" className="hover:text-orange-400 transition-colors">Nos vendeurs</Link></li>
              <li><Link href="/global-products" className="hover:text-orange-400 transition-colors">Produits globaux</Link></li>
              <li><Link href="/compare" className="hover:text-orange-400 transition-colors">Comparer</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-white font-semibold mb-4">Mon compte</h4>
            <ul className="space-y-2 text-sm">
              <li><Link href="/profile" className="hover:text-orange-400 transition-colors">Profil</Link></li>
              <li><Link href="/my-orders" className="hover:text-orange-400 transition-colors">Mes commandes</Link></li>
              <li><Link href="/cart" className="hover:text-orange-400 transition-colors">Panier</Link></li>
              <li><Link href="/seller-space" className="hover:text-orange-400 transition-colors">Espace vendeur</Link></li>
              <li><Link href="/driver-space" className="hover:text-orange-400 transition-colors">Devenir livreur</Link></li>
              <li><Link href="/driver-dashboard" className="hover:text-orange-400 transition-colors">Espace livreur</Link></li>
              <li><Link href="/notifications" className="hover:text-orange-400 transition-colors">Notifications</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-white font-semibold mb-4">Infos</h4>
            <ul className="space-y-2 text-sm">
              <li><Link href="/about" className="hover:text-orange-400 transition-colors">À propos</Link></li>
              <li><Link href="/blog" className="hover:text-orange-400 transition-colors">Blog</Link></li>
              <li><Link href="/contact" className="hover:text-orange-400 transition-colors">Contact</Link></li>
              <li><Link href="/trust" className="hover:text-orange-400 transition-colors">Centre de confiance et de sécurité</Link></li>
              <li><Link href="/privacy-policy" className="hover:text-orange-400 transition-colors">Confidentialité</Link></li>
              <li><Link href="/terms-of-use" className="hover:text-orange-400 transition-colors">Conditions d&apos;utilisation</Link></li>
            </ul>
          </div>
        </div>

        <div className="border-t border-gray-800 pt-6 flex flex-col sm:flex-row justify-between items-center gap-3">
          <p className="text-sm">© {new Date().getFullYear()} IBXpress. Tous droits réservés.</p>
          <div className="flex items-center gap-4 text-sm">
            <span className="flex items-center gap-1">
              <span className="material-icons text-base text-orange-400" aria-hidden="true">lock</span>
              Paiements sécurisés
            </span>
            <span className="flex items-center gap-1">
              <span className="material-icons text-base text-orange-400" aria-hidden="true">verified</span>
              Vendeurs vérifiés
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
