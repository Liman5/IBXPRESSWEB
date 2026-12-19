// Génération locale d'une copie de relecture. Aucune connexion au registre.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const base = "docs/trust-safety/";
const projects = JSON.parse(readFileSync("app/lib/trust/drafts.json", "utf8"));
const file = base + "DRAFTS_REVIEW.md";
const register = readFileSync(base + "LEGAL_POLICIES.md", "utf8").replaceAll(
  "\r\n",
  "\n",
);
let count = 0;
const index = [],
  content = [];
for (const [i, project] of projects.entries()) {
  const code = i < 25 ? String.fromCharCode(65 + i) : "Z." + (i - 24);
  const title = code + " — " + project.title;
  assert(register.includes("### " + title + "\n"), title);
  const anchor = "projet-" + project.slug;
  index.push("- [" + title + "](#" + anchor + ")");
  const body = [
    '<a id="' + anchor + '"></a>',
    "## " + title,
    "> Projet non publié · " + project.category,
  ];
  let article = 0;
  for (const line of project.body.split("\n")) {
    if (line.startsWith("# ")) body.push("### " + line.slice(2));
    else if (line.startsWith("## ")) {
      const heading = line.slice(3);
      article++;
      count++;
      assert(
        register.includes("\n" + article + ". " + heading + "\n"),
        heading,
      );
      body.push("#### Article " + article + " — " + heading);
    } else if (line.trim()) body.push(line);
  }
  content.push(body.join("\n\n"));
}
const result =
  [
    "# IBXpress · Projets de règlements pour relecture",
    "**Document de travail privé. Aucun texte de ce recueil ne vaut publication ou certification juridique.**",
    "Les " +
      projects.length +
      " projets regroupent " +
      count +
      " articles. Pour chaque réserve, indiquez la lettre du projet, le numéro de l’article, la modification attendue et la personne chargée de la vérifier. Les éléments à confirmer figurent dans le [registre juridique](LEGAL_POLICIES.md).",
    "## Sommaire",
    index.join("\n"),
    ...content,
  ].join("\n\n") + "\n";
if (process.argv.includes("--check"))
  assert.equal(readFileSync(file, "utf8").replaceAll("\r\n", "\n"), result);
else writeFileSync(file, result);
console.log(projects.length, "projets,", count, "articles");
