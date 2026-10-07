"use client";
import { usePathname } from "next/navigation";
import AppNavbar from "./AppNavbar";
import MobileNavbar from "./MobileNavbar";
import Sidebar, { isPublicRoute } from "../marketplace/Sidebar";

/**
 * IBXpress — coquille des pages « application » (boutique, compte, commandes…).
 *
 * La navigation vit à UN SEUL endroit : la colonne de gauche, partagée avec
 * /dashboard et avec le tiroir mobile (`variant="drawer"`).
 *
 * PAS DE PIED DE PAGE ICI : il est réservé à la page d'accueil, seule page qui
 * le monte explicitement (`app/page.jsx`). Le répéter sur chaque écran noyait le
 * contenu, et l'acheteur retrouvait les mêmes liens partout.
 *
 * RÉSERVATION DE L'ESPACE À GAUCHE (lg:pl-64) : la colonne de gauche disparaît
 * sur les pages publiques (accueil, connexion, pages légales…). Auparavant, la
 * marge de 256px restait réservée même sans colonne : sur l'accueil, le hero
 * orange commençait au milieu de l'écran en laissant un grand vide blanc à
 * gauche. On ne réserve donc cet espace QUE quand la colonne est réellement là
 * (`isPublicRoute`, même règle que le composant Sidebar).
 */
export default function MainLayout({ children }) {
  const pathname = usePathname() || "";
  const showSidebar = !isPublicRoute(pathname);
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <AppNavbar />
      <Sidebar topPx={64} />
      <main
        className={`flex-1 pt-16 pb-20 md:pb-0 ${showSidebar ? "lg:pl-64" : ""}`}
      >
        {children}
      </main>
      <MobileNavbar />
    </div>
  );
}

