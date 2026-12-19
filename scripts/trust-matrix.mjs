import { readFileSync, writeFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/trust-safety/";
const read = (file) => readFileSync(dir + file, "utf8");
const source = read("MISSION.md").split(/\r?\n/);
const mapping = [
  [3, 0, "docs/trust-safety/MASTER_PLAN.md"],
  [8, 1, "app/api/trust/legal, prisma/sql/163_trust_legal.sql"],
  [
    13,
    2,
    "app/lib/delivery/driverDocuments.ts, driverLevels.ts, networkView.ts",
  ],
  [
    18,
    4,
    "app/lib/orders/codService.ts, prisma/sql/157_delivery_wallet_integrity.sql",
  ],
  [22, 3, "app/lib/wallet, prisma/sql/65_wallet_ledger.sql"],
  [
    30,
    5,
    "app/lib/ops/deliveryMaintenance.ts, app/lib/wallet/orderWalletService.ts",
  ],
  [
    35,
    6,
    "app/lib/delivery/caseService.ts, prisma/sql/23_delivery_returns_disputes.sql",
  ],
  [39, 7, "app/lib/chat, app/lib/storage"],
  [
    47,
    8,
    "app/lib/orders/orderRefundService.ts, app/lib/delivery/caseService.ts",
  ],
  [53, 9, "app/lib/delivery/casePolicy.ts, app/lib/wallet/walletGuards.ts"],
  [57, 10, "app/admin, app/lib/delivery/adminPolicy.ts"],
  [61, 11, "app/components, IBXpressMobile/src/app"],
  [63, 11, "app/lib/notifications, app/lib/chat/realtime.ts"],
  [66, 12, "tests, scripts"],
  [70, 13, "docs/trust-safety/PROGRESS.md"],
];
const states = [
  "À analyser",
  "Existant vérifié",
  "À implémenter",
  "En cours",
  "Implémenté",
  "Testé",
  "Validé",
  "Bloqué",
];
let section = 0,
  sub = "",
  context = "",
  rows = [],
  tests = [],
  count = 0;
const path = "REQUIREMENTS_MATRIX.md";
const previous = new Map(
  (existsSync(dir + path) ? read(path) : "")
    .split("\n")
    .filter((x) => x.startsWith("|TS-"))
    .map((x) => [x.split("|")[1], x]),
);
for (const [i, raw] of source.entries()) {
  const line = raw.trim().replaceAll("|", "&#124;");
  if (!line || line === "---") continue;
  if (/^## \d+\./.test(line)) {
    section = Number(line.match(/\d+/)[0]);
    sub = context = "";
    count = 0;
    continue;
  }
  if (!section) continue;
  if (line.startsWith("### ")) {
    sub = line.slice(4);
    context = "";
    continue;
  }
  if (line.startsWith("# ")) {
    if (line.includes("FINALE")) {
      section = 70;
      sub = "Instruction finale";
      context = "";
    }
    continue;
  }
  if (line.endsWith(":") && !line.startsWith("- ")) {
    context = line;
    continue;
  }
  const id =
    "TS-" +
    String(section).padStart(2, "0") +
    "-" +
    String(++count).padStart(3, "0");
  const [, phase, files] = mapping.find(([max]) => section <= max);
  const desc = [
    sub,
    line.startsWith("- ") ? context : "",
    line.replace(/^- /, ""),
  ]
    .filter(Boolean)
    .join(" · ");
  const test = section >= 64 && section <= 66;
  const priority =
    section === 61
      ? "P2"
      : section <= 3 ||
          section === 6 ||
          section === 8 ||
          (section >= 14 && section <= 25) ||
          [33, 38, 41, 42, 56, 57, 65, 68].includes(section)
        ? "P0"
        : "P1";
  const row =
    previous.get(id) ??
    [
      "",
      id,
      desc,
      priority,
      phase,
      files,
      section <= 3 ? "En cours" : "À implémenter",
      test ? "V-" + id : "§64–66 • P" + phase,
      "—",
      "À vérifier ligne " + (i + 1),
      "",
    ].join("|");
  assert.equal(row.split("|")[2], desc, id);
  assert(states.includes(row.split("|")[6]));
  rows.push(row);
  if (test) tests.push("|V-" + id + "|" + desc + "|Non exécuté|—|");
}
assert.equal(new Set(rows.map((r) => r.split("|")[1].slice(3, 5))).size, 70);
const valid = rows.filter((r) => r.split("|")[6] === "Validé").length;
const coverage =
  valid +
  "/" +
  rows.length +
  " = " +
  ((100 * valid) / rows.length).toFixed(2) +
  " %";
console.log(coverage, tests.length, "scénarios et consignes");
const doc =
  "# Matrice des exigences\n\nSource figée dans MISSION.md. Une ligne par puce, phrase autonome ou élément numéroté, y compris exemples et restrictions. Les titres et introductions structurent les descriptions. TS-SS-NNN renvoie à la section SS. P0 critique, P1 fonctionnel, P2 présentation. Les fichiers désignent aussi les cibles prévues. Les scénarios par phase sont détaillés dans TEST_MATRIX.md. Validation stricte, seuls les statuts Validé comptent. Couverture " +
  coverage +
  ".\n\n|ID|Description|Priorité|Phase|Fichiers|État|Tests|Preuve|Limite|\n|---|---|---|---|---|---|---|---|---|\n" +
  rows.join("\n") +
  "\n";
if (process.argv.includes("--check")) {
  assert.equal(read(path).replaceAll("\r\n", "\n"), doc);
  assert.equal(previous.size, rows.length);
  const actual = read("TEST_MATRIX.md")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|V-TS-"));
  assert.equal(actual.length, tests.length);
  for (const [index, line] of actual.entries()) {
    const cells = line.split("|");
    assert.equal(cells.length, 6);
    assert.equal(
      cells.slice(1, 3).join("|"),
      tests[index].split("|").slice(1, 3).join("|"),
    );
    assert(cells[3] === "Non exécuté" || cells[4].length > 1);
  }
} else writeFileSync(dir + path, doc);
if (!existsSync(dir + "TEST_MATRIX.md"))
  writeFileSync(
    dir + "TEST_MATRIX.md",
    "# Recette\n\nChaque ligne exige la totalité du scénario. Les résultats partiels sont consignés séparément. Après chaque mouvement vérifier somme des débits = somme des crédits par devise, solde non négatif des ayants droit, unicité, contrepartie et absence de crédit espèces. Utiliser uniquement des fixtures isolées.\n\n|ID|Scénario ou consigne|Résultat|Preuve|\n|---|---|---|---|\n" +
      tests.join("\n") +
      "\n",
  );
