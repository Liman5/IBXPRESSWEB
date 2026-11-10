/**
 * IBXpress – Stockage : TYPE MIME (module PUR, sans dépendance serveur).
 *
 * POURQUOI CE FICHIER SÉPARÉ : la normalisation est utilisée AUSSI par la
 * validation du chat, qui s'exécute côté navigateur. L'importer depuis
 * `service.ts` embarquerait le SDK R2 (et des secrets) dans le bundle client.
 */

/**
 * Type MIME SANS PARAMÈTRES.
 *
 * Le navigateur annonce souvent `audio/webm;codecs=opus` : la liste blanche
 * contient `audio/webm`, donc une comparaison exacte échouait avec « Format non
 * accepté ». On ne garde que le type de base — c'est lui qui est stocké et relu
 * dans R2.
 */
export function normalizeMimeType(value: unknown): string {
  return String(value ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}
