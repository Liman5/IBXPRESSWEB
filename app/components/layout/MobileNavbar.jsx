"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", icon: "home", label: "Accueil" },
  { href: "/dashboard", icon: "storefront", label: "Boutique" },
  { href: "/cart", icon: "shopping_cart", label: "Panier" },
  { href: "/my-orders", icon: "receipt_long", label: "Commandes" },
  { href: "/profile", icon: "person", label: "Profil" },
];

export default function MobileNavbar() {
  const pathname = usePathname();
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200 md:hidden">
      <div className="flex justify-around">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-2 px-3 text-xs font-medium transition-colors ${
                active ? "text-orange-500" : "text-gray-500 hover:text-orange-400"
              }`}
            >
              <span className="material-icons text-xl mb-0.5" aria-hidden="true">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
