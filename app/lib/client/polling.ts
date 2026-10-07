"use client";

/**
 * IBXpress – Interrogation PÉRIODIQUE SOBRE (navigateur uniquement).
 *
 * POURQUOI CE MODULE
 *   Un `setInterval` qui appelle la base toutes les 5 s, sans condition, ouvre la
 *   porte à des dizaines de milliers de requêtes par jour — et fait exploser un
 *   plan Supabase gratuit — pour un onglet simplement laissé ouvert.
 *
 * Ce que fait ce sondage, à la place :
 *   1. **il s'ARRÊTE quand l'onglet est masqué** (aucune requête tant que la
 *      personne ne regarde pas) ;
 *   2. **il rattrape au retour** : un seul appel dès que l'onglet redevient
 *      visible, pour ne pas afficher une donnée périmée ;
 *   3. **il ralentit après un échec** (×2, ×3, ×4 au maximum) au lieu de marteler
 *      une route en panne ;
 *   4. **il ne se superpose jamais** : une seule requête en vol à la fois.
 *
 * Il ne connaît ni la base ni le réseau : il appelle la fonction qu'on lui donne.
 * Les décisions de cadence sont donc testables (`nextPollDelayMs`).
 */

export interface PollingOptions {
  /** Cadence demandée, en millisecondes. */
  intervalMs: number;
  /** Exécuter une première fois immédiatement (défaut : oui). */
  runImmediately?: boolean;
  /** Ralentissement maximal après des échecs (défaut : ×4). */
  maxBackoffFactor?: number;
}

export interface PollingHandle {
  /** Arrête définitivement le sondage (à appeler au démontage). */
  stop: () => void;
  /** Force un appel immédiat (retour d'action utilisateur, par exemple). */
  runNow: () => Promise<void>;
}

/**
 * Délai avant le prochain appel (PUR, testable).
 *
 * Un échec ralentit progressivement, sans dépasser `maxBackoffFactor` : inutile
 * d'interroger dix fois par minute une route qui vient de refuser quatre fois.
 */
export function nextPollDelayMs(
  intervalMs: number,
  failures: number,
  maxBackoffFactor = 4,
): number {
  const base = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 60_000;
  const factor = Math.min(Math.max(1, Math.trunc(failures) + 1), Math.max(1, maxBackoffFactor));
  return base * factor;
}

/** L'onglet est-il visible ? (vrai aussi côté serveur : on ne bloque pas un rendu) */
function isHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export function startPolling(
  task: () => Promise<unknown> | unknown,
  options: PollingOptions,
): PollingHandle {
  let stopped = false;
  let running = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const schedule = () => {
    if (stopped) return;
    clear();
    timer = setTimeout(() => void run(), nextPollDelayMs(options.intervalMs, failures, options.maxBackoffFactor));
  };

  async function run(): Promise<void> {
    // Onglet masqué : on ne consomme rien et on repousse l'appel.
    if (stopped || running || isHidden()) {
      schedule();
      return;
    }

    running = true;
    try {
      await task();
      failures = 0;
    } catch {
      failures += 1;
    } finally {
      running = false;
      schedule();
    }
  }

  /** Retour sur l'onglet : on rattrape TOUT DE SUITE, une seule fois. */
  const onVisibilityChange = () => {
    if (isHidden()) return;
    failures = 0;
    void run();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  if (options.runImmediately === false) schedule();
  else void run();

  return {
    stop() {
      stopped = true;
      clear();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    },
    runNow: run,
  };
}
