import AppNavbar from "./AppNavbar";
import AppFooter from "./AppFooter";
import MobileNavbar from "./MobileNavbar";

export default function MainLayout({ children }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <AppNavbar />
      <main className="flex-1 pt-16 pb-20 md:pb-0">{children}</main>
      <AppFooter />
      <MobileNavbar />
    </div>
  );
}
