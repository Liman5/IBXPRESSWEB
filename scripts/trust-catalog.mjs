import { writeFileSync } from "node:fs";
export async function objects(db) {
  const sql = `select 'Déclencheur' kind,tgrelid::regclass::text rel,tgname::text item,pg_get_triggerdef(oid,true) detail from pg_trigger where not tgisinternal and tgrelid in(select oid from pg_class where relnamespace='public'::regnamespace)
 union all select 'Contrainte',conrelid::regclass::text,conname::text,pg_get_constraintdef(oid,true) from pg_constraint where connamespace='public'::regnamespace and conrelid<>0
 union all select 'Index unique',tablename,indexname,indexdef from pg_indexes where schemaname='public' and indexdef like 'CREATE UNIQUE%' order by 1,2,3`;
  return new Map(
    (await db.query(sql)).rows.map((r) => [
      [r.kind, r.rel, r.item].join("/"),
      r.detail,
    ]),
  );
}
export function diff(old, current, file, changes) {
  for (const [key, definition] of current)
    if (old.get(key) !== definition) changes.set(key, [file, definition]);
  for (const [key] of old)
    if (!current.has(key)) changes.set(key, [file, "SUPPRIMÉ"]);
}
export function report(changes) {
  let lines = [
    "# Objets SQL actifs dès migration",
    "",
    "Résultat du différentiel du catalogue public sur le laboratoire sans la suppression optionnelle 73. Pour chaque objet, la dernière migration qui a changé sa définition. Les actions conditionnelles restent soumises aux prédicats des fonctions. Les options du serveur ne désinstallent aucun de ces objets. Les contraintes et index de l’historique inchangés sont exclus. Les colonnes NOT NULL du catalogue PostgreSQL 19 peuvent apparaître comme contraintes.",
    "",
    "|Migration|Type|Relation|Nom|Définition effective|",
    "|---|---|---|---|---|",
  ];
  for (const [key, [f, sql]] of [...changes].sort(
    (a, b) => a[1][0].localeCompare(b[1][0]) || a[0].localeCompare(b[0]),
  ))
    lines.push(
      "|" +
        [
          f,
          ...key.split("/"),
          sql.replace(/\\s+/g, " ").replaceAll("|", "&#124;"),
        ].join("|") +
        "|",
    );
  writeFileSync("docs/trust-safety/SQL_ACTIVE.md", lines.join("\n") + "\n");
  console.log("Catalogue différentiel", changes.size);
}
