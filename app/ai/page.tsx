import type { Metadata } from "next";

import MainLayout from "../components/layout/MainLayout";
import IbxAiUnavailable from "../components/ibx-ai/IbxAiUnavailable";
import IbxAiWorkspace from "../components/ibx-ai/IbxAiWorkspace";
import { isIbxAiWorkspaceEnabled } from "../lib/ibx-ai/flags";

/**
 * IBXpress – IBX AI (route `/ai`).
 *
 * COQUILLE DE LA PHASE 0 : aucune IA n'est branchée, aucune route API, aucune
 * table, aucun crédit. La page porte seulement l'interface et le drapeau.
 *
 * RENDU DYNAMIQUE (`force-dynamic`) : le drapeau est lu à CHAQUE requête, donc
 * une désactivation (variable d'environnement) est prise en compte dès que le
 * déploiement est rafraîchi — sans changer le code.
 *
 * La page est un composant SERVEUR : la décision d'afficher l'atelier ou l'écran
 * d'indisponibilité est prise côté serveur. Le composant d'atelier, lui, gère la
 * session (connexion requise) côté navigateur, car l'authentification IBXpress
 * vit dans le client Supabase (`app/lib/AuthContext`).
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "IBX AI – IBXpress",
  description: "Assistant intelligent IBX : votre espace pour gérer et développer votre activité.",
};

export default function IbxAiPage() {
  const enabled = isIbxAiWorkspaceEnabled();

  return <MainLayout>{enabled ? <IbxAiWorkspace /> : <IbxAiUnavailable />}</MainLayout>;
}
