/**
 * IBXpress – Régie : NETTOYAGE des visuels de bannière jamais utilisés.
 *
 * POURQUOI CE NETTOYAGE EXISTE
 *   Un visuel est envoyé au stockage AVANT que la campagne n'existe (il faut
 *   bien une image pour créer la bannière). Si l'administration ferme la page
 *   sans valider — ou importe une photo puis la retire —, le fichier reste dans
 *   R2 : personne ne le référence, mais il est facturé.
 *
 * RÈGLE DE SÉCURITÉ
 *   * on ne regarde QUE le dossier `banners/` — jamais un produit, une boutique
 *     ou une conversation ;
 *   * on ne supprime QUE ce qu'AUCUNE campagne ne référence ;
 *   * on ne touche JAMAIS un fichier de moins de `OLDER_THAN_HOURS` heures :
 *     une photo importée il y a 3 minutes peut être en train d'être publiée ;
 *   * `dryRun` (par défaut) se contente de COMPTER : l'administration voit
 *     d'abord ce qui serait supprimé, puis confirme.
 *
 * Les entrées/sorties sont injectées : la règle est donc testable sans réseau.
 */

/** Dossier surveillé. Rien d'autre n'est touché. */
export const BANNER_PREFIX = "banners/";

/** Délai de grâce : en deçà, un visuel peut encore être utilisé. */
export const OLDER_THAN_HOURS = 24;

export interface PurgeDeps {
  /** Fichiers présents dans le dossier des bannières. */
  list: () => Promise<{ key: string; lastModified: Date | null }[]>;
  /** Clés de visuel référencées par TOUTES les campagnes (existantes ou non). */
  referencedKeys: () => Promise<string[]>;
  /** Supprime un fichier ; `false` = le stockage a refusé. */
  remove: (key: string) => Promise<boolean | void>;
  /** Horodatage de référence (injectable pour les tests). */
  now?: number;
  olderThanHours?: number;
}

export interface PurgeReport {
  /** Mode « on compte seulement » : rien n'a été supprimé. */
  dryRun: boolean;
  scanned: number;
  referenced: number;
  /** Fichiers sans référence ET assez anciens. */
  unused: number;
  deleted: number;
  failed: number;
  /** Aperçu (limité) des clés concernées. */
  keys: string[];
  note: string;
}

/** Nombre d'aperçus renvoyés à l'écran d'administration. */
const PREVIEW_LIMIT = 20;

export async function purgeUnusedBannerImages(
  deps: PurgeDeps,
  { dryRun = true }: { dryRun?: boolean } = {},
): Promise<PurgeReport> {
  const now = Number(deps.now) || Date.now();
  const graceMs = Math.max(1, Number(deps.olderThanHours) || OLDER_THAN_HOURS) * 3600 * 1000;

  const [files, referenced] = await Promise.all([deps.list(), deps.referencedKeys()]);
  const referencedSet = new Set((referenced ?? []).map((key) => String(key)));

  const candidates = (files ?? []).filter((file) => {
    const key = String(file?.key ?? "");
    if (!key.startsWith(BANNER_PREFIX)) return false; // sécurité : dossier only
    if (referencedSet.has(key)) return false; // encore utilisée
    const stamp = file?.lastModified ? new Date(file.lastModified).getTime() : 0;
    // Une date illisible = on NE supprime PAS (prudence).
    return Number.isFinite(stamp) && stamp > 0 && now - stamp >= graceMs;
  });

  const report: PurgeReport = {
    dryRun,
    scanned: (files ?? []).length,
    referenced: referencedSet.size,
    unused: candidates.length,
    deleted: 0,
    failed: 0,
    keys: candidates.slice(0, PREVIEW_LIMIT).map((file) => file.key),
    note: "",
  };

  if (dryRun || candidates.length === 0) {
    report.note =
      candidates.length === 0
        ? "Aucun visuel inutilisé : rien à nettoyer."
        : `${candidates.length} visuel(s) ne sont utilisés par aucune campagne.`;
    return report;
  }

  for (const file of candidates) {
    try {
      const removed = await deps.remove(file.key);
      if (removed === false) report.failed += 1;
      else report.deleted += 1;
    } catch {
      report.failed += 1;
    }
  }

  report.note =
    report.failed > 0
      ? `${report.deleted} visuel(s) supprimé(s), ${report.failed} refusé(s) par le stockage.`
      : `${report.deleted} visuel(s) supprimé(s) du stockage.`;

  return report;
}
