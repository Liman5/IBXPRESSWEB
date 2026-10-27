import { notFound } from "next/navigation";

import { isLiveEnabled } from "../../lib/live/config";

/** Lu à chaque requête (voir app/live/layout.jsx). */
export const dynamic = "force-dynamic";

/**
 * Administration : la surveillance des lives n'existe que si le live est actif.
 * Inutile d'exposer un ecran (et ses appels API) pour une fonctionnalite
 * fermee : /admin/lives renvoie 404 quand `LIVE_ENABLED` est faux.
 */
export default function AdminLivesLayout({ children }) {
  if (!isLiveEnabled()) notFound();
  return children;
}
