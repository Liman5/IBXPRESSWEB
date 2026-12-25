"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../../lib/AuthContext";
import { useChatUnread } from "../../lib/chat/useChat";
import { useLiveEnabled } from "../../lib/live/featureFlag";

/**
 * IBXpress — navigation latérale UNIQUE du site, et du tiroir mobile.
 *
 * POURQUOI UN SEUL COMPOSANT
 *   Les boutons de navigation étaient dispersés : une partie dans la barre du
 *   haut, une autre dans chaque page, une troisième dans un menu flottant — et
 *   la page Profil affichait en plus des raccourcis vers le portefeuille et les
 *   adresses. Ici, TOUT ce qui sert à naviguer vit au même endroit, à gauche.
 *   Le bureau affiche la colonne fixe, le téléphone ouvre le même contenu en
 *   tiroir : une seule liste, donc impossible qu'elles divergent.
 *
 * DEUX FORMES, UN SEUL CONTENU
 *   variant="fixed"  → colonne fixe, bureau uniquement (lg et plus)
 *   variant="drawer" → contenu du tiroir mobile (ouvert par la barre du haut)
 *
 * Les pages publiques (vitrine, pages légales, connexion, administration) ne
 * montrent PAS la colonne : la navigation d'un compte n'y aurait aucun sens.
 */

/** Pages sans barre latérale (chemin exact). */
const NO_SIDEBAR_EXACT = ["/", "/login", "/register"];
/** Pages sans barre latérale (chemin et sous-chemins). */
const NO_SIDEBAR_PREFIX = [
  "/about",
  "/blog",
  "/contact",
  "/privacy-policy",
  "/terms-of-use",
  "/admin",
];

const MAIN_ITEMS = [
  /* IBX AI : entrée principale, en tête de navigation (visible partout). */
  { href: "/ai", icon: "auto_awesome", label: "IBX AI", highlight: true },
  { href: "/dashboard", icon: "storefront", label: "Boutique" },
  { href: "/live", icon: "live_tv", label: "Lives" },
  { href: "/category/all", icon: "category", label: "Catégories" },
  { href: "/cart", icon: "shopping_cart", label: "Mon panier" },
  { href: "/my-orders", icon: "receipt_long", label: "Mes commandes" },
  { href: "/messages", icon: "forum", label: "Messages", unread: true },
  { href: "/notifications", icon: "notifications", label: "Notifications" },
  { href: "/compare", icon: "compare_arrows", label: "Comparateur" },
];

const ACCOUNT_ITEMS = [
  { href: "/profile", icon: "person", label: "Mon profil" },
  { href: "/affiliation", icon: "share", label: "Affiliation IBXpress" },
  { href: "/wallet", icon: "account_balance_wallet", label: "Mon portefeuille" },
  { href: "/addresses", icon: "location_on", label: "Mes adresses" },
  { href: "/deliveries", icon: "local_shipping", label: "Mes livraisons" },
];

const SELLER_ITEMS = [
  { href: "/my-shop", icon: "inventory_2", label: "Ma boutique" },
  { href: "/seller-dashboard", icon: "insights", label: "Espace vendeur" },
  // Espace publicitaire : sa propre page, comme les autres espaces du compte.
  { href: "/promotion", icon: "campaign", label: "Promouvoir" },
];

/** Vrai sur les pages qui ne doivent PAS montrer de navigation de compte. */
export function isPublicRoute(pathname) {
  if (!pathname) return true;
  if (NO_SIDEBAR_EXACT.includes(pathname)) return true;
  return NO_SIDEBAR_PREFIX.some(
    (base) => pathname === base || pathname.startsWith(`${base}/`),
  );
}

/** « /dashboard » ne s'active que sur lui-même, pas sur ses sous-pages. */
function isActive(href, pathname) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SectionTitle({ children }) {
  return (
    <p className="px-3 mt-4 mb-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
      {children}
    </p>
  );
}

function Item({ item, pathname, unread, onNavigate }) {
  const active = isActive(item.href, pathname);
  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        /*
         * PAS de préchargement : la colonne se re-rend en continu (l'idée de
         * recherche de la barre du haut change toutes les 2,6 s) et Next.js
         * relançait alors le préchargement de CHAQUE lien à chaque rendu — des
         * centaines de rendus de page inutiles côté serveur (journal de
         * développement : `/addresses` redemandé en boucle). Le clic reste
         * instantané : la page est déjà en cache après une première visite.
         */
        prefetch={false}
        aria-current={active ? "page" : undefined}
        className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
          active
            ? "bg-orange-500 text-white shadow-sm shadow-orange-200"
            : "text-gray-600 hover:bg-orange-50 hover:text-orange-600"
        }`}
      >
        <span
          aria-hidden="true"
          className={`material-icons text-xl ${
            active ? "text-white" : "text-gray-400 group-hover:text-orange-500"
          }`}
          style={{ lineHeight: 1 }}
        >
          {item.icon}
        </span>
        <span className="truncate">{item.label}</span>
        {item.unread && unread > 0 && (
          <span
            className={`ml-auto min-w-[20px] h-5 px-1.5 text-[10px] font-bold rounded-full flex items-center justify-center ${
              active ? "bg-white text-orange-600" : "bg-orange-500 text-white"
            }`}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Link>
    </li>
  );
}

export default function Sidebar({ variant = "fixed", topPx = 64, onNavigate }) {
  const pathname = usePathname() || "";
  const { user, logout } = useAuth() || {};
  const unread = useChatUnread(Boolean(user));
  /**
   * LIVE_ENABLED=false : l'entree « Lives » disparait totalement du menu.
   * Le drapeau vient du serveur (voir app/layout.jsx) : il ne peut pas etre
   * active depuis la console du navigateur.
   */
  const liveEnabled = useLiveEnabled();
  const mainItems = liveEnabled
    ? MAIN_ITEMS
    : MAIN_ITEMS.filter((item) => item.href !== "/live");

  // Les hooks sont appelés AVANT ce retour : la colonne disparaît sur les pages
  // publiques, mais l'ordre des hooks reste le même d'un rendu à l'autre.
  if (variant === "fixed" && isPublicRoute(pathname)) return null;

  const displayName = user?.displayName || user?.email?.split("@")[0] || "";
  const initials = (displayName || "U").slice(0, 2).toUpperCase();
  const isSeller = user?.role === "seller";

  const content = (
    <>
      <nav className="flex-1 min-h-0 overflow-y-auto px-3 pt-1 pb-2">
        <SectionTitle>Navigation</SectionTitle>
        <ul className="space-y-0.5">
          {mainItems.map((item) => (
            <Item key={item.href} item={item} pathname={pathname} unread={unread} onNavigate={onNavigate} />
          ))}
        </ul>

        {user && (
          <>
            <SectionTitle>Mon compte</SectionTitle>
            <ul className="space-y-0.5">
              {ACCOUNT_ITEMS.map((item) => (
                <Item key={item.href} item={item} pathname={pathname} unread={unread} onNavigate={onNavigate} />
              ))}
            </ul>
          </>
        )}

        {/* Espace vendeur : le tableau de bord n'apparaît qu'à un compte vendeur ;
            sinon on propose simplement de le devenir. */}
        <SectionTitle>{isSeller ? "Espace vendeur" : "Vendre"}</SectionTitle>
        <ul className="space-y-0.5">
          {isSeller ? (
            SELLER_ITEMS.map((item) => (
              <Item key={item.href} item={item} pathname={pathname} unread={unread} onNavigate={onNavigate} />
            ))
          ) : (
            <Item
              item={{ href: "/seller-space", icon: "sell", label: "Vendre sur IBX" }}
              pathname={pathname}
              unread={unread}
              onNavigate={onNavigate}
            />
          )}
        </ul>
        {/* La liste complète des catégories a été RETIRÉE d'ici : elle existait
            aussi dans la barre du haut de la boutique et sur la page catégorie.
            « Catégories » (ci-dessus) mène au catalogue complet, trié et
            chiffré — une seule liste, donc aucun désordre. */}
      </nav>
      {/* Bloc compte : la personne connectée (nom réel, jamais « Guest User »),
          la déconnexion, ou les deux boutons d'accès. */}
      <div className="border-t border-gray-100 px-3 py-3">
        {user ? (
          <>
            <Link
              href="/profile"
              onClick={onNavigate}
              className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-gray-50 transition-colors"
            >
              <span className="w-9 h-9 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
                {initials}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-gray-800 truncate">
                  {displayName || "Utilisateur"}
                </span>
                <span className="block text-[10px] text-gray-400 truncate">{user.email}</span>
              </span>
            </Link>
            <button
              type="button"
              onClick={async () => {
                onNavigate?.();
                await logout?.();
              }}
              className="mt-1 w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50 transition-colors"
            >
              <span className="material-icons text-xl" aria-hidden="true" style={{ lineHeight: 1 }}>
                logout
              </span>
              Déconnexion
            </button>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <Link
              href="/login"
              onClick={onNavigate}
              className="px-4 py-2 rounded-full text-center text-sm font-semibold text-orange-500 border border-orange-300 hover:bg-orange-50 transition-colors"
            >
              Connexion
            </Link>
            <Link
              href="/register"
              onClick={onNavigate}
              className="px-4 py-2 rounded-full text-center text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 transition-colors"
            >
              Inscription
            </Link>
          </div>
        )}
      </div>
    </>
  );

  if (variant === "drawer") {
    // `flex-1 min-h-0` : dans le tiroir, ce bloc occupe l'espace RESTANT sous
    // l'en-tête et la recherche, et son pied (« Déconnexion ») reste visible.
    return <div className="flex flex-col flex-1 min-h-0">{content}</div>;
  }

  return (
    <aside
      className="hidden lg:flex flex-col fixed left-0 bottom-0 w-64 bg-white border-r border-gray-100 shadow-sm z-30"
      style={{ top: topPx }}
      aria-label="Navigation principale"
    >
      {content}
    </aside>
  );
}
