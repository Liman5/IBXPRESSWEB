import assert from "node:assert/strict";
// Chaque client vérifie son propre instantané, y compris les branches annulées.
export function watch(clients) {
  let count = 0;
  let rolledBack = 0;
  let firstViolation;
  for (const client of clients) {
    const query = client.query.bind(client);
    client.query = async function (statement, ...args) {
      let result, failure;
      try {
        result = await query(statement, ...args);
      } catch (error) {
        failure = error;
      }
      try {
        // Une erreur dans une transaction explicite interdit toute lecture
        // avant ROLLBACK ou ROLLBACK TO. La reprise est contrôlée à son tour.
        const role = (await query("select current_user as name")).rows[0].name;
        if (role === "ibx_test") {
          const flags = (
            await query(`select
      exists(select t.id from ledger_transactions t left join ledger_entries e on e.transaction_id=t.id where t.status='posted' group by t.id having count(e.id)<2 or sum(case direction when 'debit' then -e.amount else e.amount end)<>0) as imbalance,
      exists(select from wallet_accounts a join wallets w on w.id=a.wallet_id where w.owner_id is not null and wallet_account_balance(a.id)<0) as overdraft,
      exists(select from trust_cash_receipts c left join trust_commission_entries j on j.receipt=c.receipt where c.gross<>c.net+c.commission or (c.commission>0 and j.amount is distinct from c.commission)) as cash,
      exists(select from trust_cash_settlements s left join trust_commission_entries j on j.payment=s.transaction_id where j.amount is distinct from s.amount) as payment,
      exists(select from trust_lines where release_tx is not null and resolution_tx is not null and release_tx<>resolution_tx) as duplicate,
      exists(select from ledger_entries e join wallet_accounts a on a.id=e.account_id where a.currency='XOF' and e.amount<>trunc(e.amount)) as fraction`)
          ).rows[0];
          assert.deepEqual(
            Object.entries(flags).filter(([, bad]) => bad),
            [],
            "Invariant après " +
              String(statement).slice(0, 45) +
              " " +
              JSON.stringify(flags),
          );
          count++;
          if (failure) rolledBack++;
        }
      } catch (error) {
        if (!failure || error.code !== "25P02") {
          firstViolation ??= error;
          throw error;
        }
      }
      if (failure) throw failure;
      return result;
    };
  }
  return () => {
    if (firstViolation) throw firstViolation;
    console.log(
      "Contrôles comptables sur sessions privilégiées",
      count,
      "dont après refus",
      rolledBack,
    );
  };
}
