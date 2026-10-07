import Sidebar from "../components/marketplace/Sidebar";
import TopNavbar from "../components/marketplace/TopNavbar";

/**
 * Dashboard layout — wraps every /dashboard/** page.
 * Sidebar is hidden on mobile (slide-in drawer handled inside TopNavbar).
 */
export default function DashboardLayout({ children }) {
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Fixed top navbar */}
      <TopNavbar />

      {/* Colonne de gauche : la MÊME que sur le reste du site (topPx = hauteur
          réelle de la barre du haut de la marketplace : 120 px). */}
      <Sidebar topPx={120} />

      {/* Scrollable main content pushed right of sidebar */}
      <main className="lg:pl-64 pt-[120px] min-h-screen">
        <div className="max-w-screen-2xl mx-auto px-3 sm:px-4 lg:px-6 pb-20 lg:pb-6">
          {children}
        </div>
      </main>
    </div>
  );
}
