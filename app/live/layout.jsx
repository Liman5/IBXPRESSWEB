import { notFound } from "next/navigation";

import { isLiveEnabled } from "../lib/live/config";

/**
 * Rendu DYNAMIQUE obligatoire : le drapeau `LIVE_ENABLED` doit être lu à CHAQUE
 * requête, pas figé au moment du build. Sans cela, une page pré-rendue avec le
 * live fermé continuerait de répondre 404 après activation.
 */
export const dynamic = "force-dynamic";

/**
 * IBXpress – Verrou d'acces aux ecrans de live.
 *
 * `LIVE_ENABLED` vaut FAUX par defaut : /live, /live/[liveId] et /live/start
 * repondent alors 404, et AUCUN composant de live (donc aucun module
 * `livekit-client`) n'est rendu ni telecharge. Le drapeau est lu cote serveur :
 * impossible de l'activer depuis le navigateur.
 */
export default function LiveLayout({ children }) {
  if (!isLiveEnabled()) notFound();
  return children;
}
