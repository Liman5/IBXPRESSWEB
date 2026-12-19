import ts from "typescript";
import assert from "node:assert/strict";
import { readFileSync, globSync } from "node:fs";
import { transform } from "esbuild";
const critical = [
  "app/api/wallet/dashboard/route.ts",
  "app/lib/wallet/withdrawalService.ts",
  "app/wallet/page.jsx",
];
const files = new Set([
  ...critical,
  ...globSync(
    "app/{admin/trust,trust,components/trust,api/trust}/**/*.{ts,tsx,jsx}",
  ),
  "app/admin/layout.jsx",
]);
for (const f of files) {
  const src = readFileSync(f, "utf8"),
    loader = f.split(".").pop();
  const tree = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
  const out = await transform(src, {
    loader,
    jsx: "automatic",
    sourcefile: f,
    logLevel: "silent",
  });
  assert.deepEqual(
    tree.parseDiagnostics.map((d) => d.messageText),
    [],
    f,
  );
  assert.deepEqual(
    out.warnings.map((w) => w.text),
    [],
    f,
  );
  let submit = 0;
  function visit(n) {
    if (ts.isJsxAttributes(n)) {
      const attrs = n.properties
        .filter(ts.isJsxAttribute)
        .map((a) => a.name.getText(tree));
      assert.equal(
        attrs.length,
        new Set(attrs).size,
        "Attribut en double " + f + " " + n.pos,
      );
    }
    if (ts.isBlock(n)) {
      const statements = n.statements;
      for (let i = 1; i < statements.length; i++) {
        const prev = statements[i - 1],
          next = statements[i];
        assert.ok(
          !ts.isReturnStatement(prev) && !ts.isThrowStatement(prev),
          "Instruction inaccessible " + f + " " + next.pos,
        );
        if (ts.isIfStatement(prev) && ts.isIfStatement(next))
          assert.notEqual(
            prev.expression.getText(tree),
            next.expression.getText(tree),
            f + " condition répétée",
          );
      }
    }
    if (
      ts.isCallExpression(n) &&
      n.expression.getText(tree) === "submitWithdrawal"
    )
      submit++;
    ts.forEachChild(n, visit);
  }
  visit(tree);
  if (f === critical[2]) assert.equal(submit, 1);
}
console.log(
  "OK syntaxe TS, JSX, TSX •",
  files.size,
  "fichiers, attributs et branches, point de soumission unique",
);
