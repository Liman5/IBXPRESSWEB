"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/dashboard", icon: "home", label: "Home" },
  { href: "/dashboard/categories", icon: "category", label: "Categories" },
  { href: "/my-orders", icon: "local_shipping", label: "Orders" },
  { href: "/dashboard/vendors", icon: "storefront", label: "Vendors" },
  { href: "/seller-space", icon: "sell", label: "Sell on IBX" },
];

const BOTTOM_ITEMS = [
  { href: "/profile", icon: "manage_accounts", label: "Account" },
  { href: "/profile#settings", icon: "settings", label: "Settings" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const isActive = (href) => href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);

  return (
    <aside className="hidden lg:flex flex-col fixed left-0 top-0 bottom-0 w-64 bg-white border-r border-gray-100 shadow-sm z-30 overflow-y-auto">
      <div className="flex items-center gap-2 px-5 h-16 border-b border-gray-100 flex-shrink-0">
        <Link href="/dashboard" className="flex items-center gap-1">
          <span className="text-2xl font-extrabold leading-none"><span className="text-orange-500">IB</span><span className="text-gray-800">Xpress</span></span>
        </Link>
        <span className="ml-auto text-[10px] font-bold text-orange-500 bg-orange-50 px-2 py-0.5 rounded-full uppercase tracking-wide">Market</span>
      </div>
      <nav className="flex-1 px-3 py-4 overflow-y-auto">
        <p className="px-3 mb-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Navigation</p>
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <li key={item.href}>
                <Link href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${active ? "bg-orange-500 text-white shadow-sm shadow-orange-200" : "text-gray-600 hover:bg-orange-50 hover:text-orange-600"}`}>
                  <span aria-hidden="true" className={`material-icons text-xl ${active ? "text-white" : "text-gray-400"}`} style={{ lineHeight: 1 }}>{item.icon}</span>
                  {item.label}
                  {item.label === "Orders" && (
                    <span className="ml-auto bg-red-500 text-white text-[10px] font-bold rounded-full px-1.5 py-0.5 leading-none">3</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="mt-6">
          <p className="px-3 mb-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Top Categories</p>
          <ul className="space-y-0.5">
            {[
              { label: "Electronics", icon: "devices", slug: "Electronics" },
              { label: "Fashion", icon: "checkroom", slug: "Fashion" },
              { label: "Beauty", icon: "spa", slug: "Beauty" },
              { label: "Sports", icon: "fitness_center", slug: "Sports" },
              { label: "Home & Garden", icon: "weekend", slug: "Home & Garden" },
            ].map((cat) => (
              <li key={cat.slug}>
                <Link href={`/dashboard?category=${encodeURIComponent(cat.slug)}`}
                  className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-gray-500 hover:bg-gray-50 hover:text-orange-600 transition-colors">
                  <span aria-hidden="true" className="material-icons text-base text-gray-300" style={{ lineHeight: 1 }}>{cat.icon}</span>
                  {cat.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div className="border-t border-gray-100 px-3 py-3">
        <ul className="space-y-0.5">
          {BOTTOM_ITEMS.map((item) => (
            <li key={item.href}>
              <Link href={item.href}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 hover:text-orange-600 transition-colors">
                <span aria-hidden="true" className="material-icons text-xl text-gray-400" style={{ lineHeight: 1 }}>{item.icon}</span>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-3 px-3 py-2 mt-1 rounded-xl bg-gray-50">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">U</div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gray-800 truncate">Guest User</p>
            <p className="text-[10px] text-gray-400 truncate">Sign in to your account</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
