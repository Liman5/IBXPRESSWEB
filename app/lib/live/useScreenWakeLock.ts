"use client";

/**
 * IBXpress – Live shopping : garder l'écran ALLUMÉ pendant la diffusion.
 *
 * Un live se regarde sans toucher l'écran : sans ce verrou, le téléphone ou la
 * tablette s'éteint au bout de quelques dizaines de secondes et la personne
 * perd le direct (et le son). On demande donc l'API Screen Wake Lock.
 *
 * POINTS IMPORTANTS
 *   - le navigateur RELÂCHE le verrou dès que l'onglet passe en arrière-plan :
 *     on le redemande au retour, sinon il ne tiendrait que quelques secondes ;
 *   - l'API n'existe pas partout (Safari < 16.4, navigateurs anciens) : dans ce
 *     cas la fonction ne fait RIEN et le visionnage reste possible ;
 *   - un refus (batterie faible, politique d'entreprise) est ignoré : on ne
 *     harcèle pas l'utilisateur avec une erreur pour un simple confort.
 */

import { useEffect } from "react";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface WakeLockLike {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

/**
 * @param active true tant que le live est visible (spectateur ou régie).
 */
export function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || typeof document === "undefined") return;

    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock || typeof wakeLock.request !== "function") return;

    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (sentinel && !sentinel.released) return;
      try {
        sentinel = await wakeLock.request("screen");
      } catch {
        /* Refusé par le navigateur : le live reste regardable, rien à signaler. */
      }
    };

    void acquire();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {
          /* déjà relâché par le navigateur */
        });
      }
      sentinel = null;
    };
  }, [active]);
}
