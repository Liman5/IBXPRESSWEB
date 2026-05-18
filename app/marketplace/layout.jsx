import Sidebar from "../components/marketplace/Sidebar";
import TopNavbar from "../components/marketplace/TopNavbar";

/**
 * Shared layout for /marketplace/** pages (product detail, etc.)
 * Reuses the same sidebar/navbar as the dashboard.
 */
export default function MarketplaceLayout({ children }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <TopNavbar />
      <Sidebar />
      <main className="lg:pl-64 pt-[120px] min-h-screen">
        <div className="max-w-screen-2xl mx-auto px-3 sm:px-4 lg:px-6 pb-20 lg:pb-6">
          {children}
        </div>
      </main>
    </div>
  );
}
