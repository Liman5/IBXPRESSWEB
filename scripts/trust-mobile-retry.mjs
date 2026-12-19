// Exerce l'action Expo réelle avec stockage, composants et réseau simulés.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createHash, randomUUID } from "node:crypto";
import vm from "node:vm";

const file = "../IBXpressMobile/src/app/wallet.tsx";
const tree = ts.createSourceFile(
  file,
  readFileSync(file, "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let source;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "submitWithdrawal")
    source = node.getText(tree);
  ts.forEachChild(node, visit);
}
visit(tree);
assert.ok(source);
const code = ts.transpile(source, { target: ts.ScriptTarget.ES2022 });
const local = new Map(),
  sent = [];
let unavailable = false;
const noop = () => {};
function mount(walletId = "test-wallet") {
  const bindings = {
    withdrawing: { current: false },
    dashboard: { walletId },
    wallet: "seller",
    withdrawAmount: "500",
    withdrawDestination: "00000000",
    pinInput: "7123",
    sandbox: { enabled: false },
    CryptoDigestAlgorithm: { SHA256: "sha256" },
    digestStringAsync: async (alg, value) =>
      createHash(alg).update(value).digest("hex"),
    SecureStore: {
      async getItemAsync(k) {
        if (unavailable) throw Error("Indisponible");
        return local.get(k);
      },
      async setItemAsync(k, v) {
        local.set(k, v);
      },
      async deleteItemAsync(k) {
        local.delete(k);
      },
    },
    randomUUID,
    requestWithdrawal: async (input) => {
      sent.push(input.idempotencyKey);
      assert([...local.values()].includes(input.idempotencyKey));
      if (sent.length === 1) throw Error("Réponse perdue");
      return { withdrawal: { id: "sample", status: "pending" } };
    },
    WITHDRAWAL_LABELS: { pending: "En attente" },
    describeApiError: () => "Interruption",
    setError: noop,
    setNotice: noop,
    setBusy: noop,
    setWithdrawAmount: noop,
    setWithdrawDestination: noop,
    setPinInput: noop,
    setSheet: noop,
    load: noop,
  };
  return vm.runInNewContext(code + "\nsubmitWithdrawal", bindings);
}
const action = mount();
await Promise.all([action(), action()]);
assert.equal(sent.length, 1);
assert.equal(local.size, 1);
assert.match([...local.keys()][0], /^ibx\.withdraw\.[a-f0-9]{64}$/);
assert.match([...local.values()][0], /^[a-f0-9-]{36}$/);
await mount("other-wallet")();
assert.notEqual(sent[0], sent[1]);
await mount()();
assert.equal(sent[0], sent[2]);
assert.equal(local.size, 0);
await mount()();
assert.notEqual(sent[2], sent[3]);
unavailable = true;
await mount()();
assert.equal(sent.length, 4);
console.log(
  "OK retrait Expo • double appui, perte de réponse, remontage, autre portefeuille, confirmation, stockage indisponible. SecureStore et réseau simulés.",
);
