export type StatementRow = {
  provider: string;
  reference: string;
  operation: "commission" | "wallet_topup" | "refund" | "withdrawal";
  currency: string;
  amount: number;
  status: "succeeded" | "failed";
  counterpart: string;
};
// L’adaptateur doit authentifier chaque relevé et en normaliser les références.
// Ne jamais déduire un règlement de la seule égalité des totaux.
export function reconcile(internal: StatementRow[], external: StatementRow[]) {
  const issues: { key: string; reason: string }[] = [];
  const group = (rows: StatementRow[]) => {
    const grouped = new Map<string, StatementRow[]>();
    for (const row of rows) {
      const key = JSON.stringify([row.provider, row.reference]);
      if (
        !row.provider?.trim() ||
        !row.reference?.trim() ||
        !row.counterpart?.trim() ||
        row.currency !== "XOF" ||
        !Number.isSafeInteger(row.amount) ||
        row.amount <= 0 ||
        !["commission", "wallet_topup", "refund", "withdrawal"].includes(
          row.operation,
        ) ||
        !["succeeded", "failed"].includes(row.status)
      )
        throw Error("Relevé incomplet ou montant invalide");
      const list = grouped.get(key) ?? [];
      list.push(row);
      grouped.set(key, list);
    }
    return grouped;
  };
  const a = group(internal),
    b = group(external);
  let matched = 0;
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const left = a.get(key),
      right = b.get(key);
    if ((left?.length ?? 0) > 1 || (right?.length ?? 0) > 1) {
      issues.push({ key, reason: "duplicate" });
      continue;
    }
    if (!left || !right) {
      issues.push({
        key,
        reason: left ? "external_missing" : "internal_missing",
      });
      continue;
    }
    const fields = [
      "counterpart",
      "operation",
      "status",
      "amount",
      "currency",
    ] as const;
    const mismatch = fields.filter((k) => left[0][k] !== right[0][k]);
    if (mismatch.length) issues.push({ key, reason: mismatch.join(",") });
    else matched++;
  }
  return { matched, issues };
}
