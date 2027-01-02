import { reconcile } from "../app/lib/trust/reconciliation.ts";
import { watch } from "./trust-invariants.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function scenarios(db, connect) {
  const [a, b] = await Promise.all([connect(), connect()]);
  const report = process.argv.includes("--invariants")
    ? watch([db, a, b])
    : () => {};
  const scalar = async (sql, args = [], conn = db) =>
    Object.values((await conn.query(sql, args)).rows[0])[0];
  const user = async () =>
    scalar("insert into auth.users(email) values($1) returning id", [
      randomUUID() + "@example.invalid",
    ]);
  const check = async () => {
    assert.equal(
      await scalar(
        "select count(*)::int from (select transaction_id from ledger_entries group by 1 having sum(case direction when 'debit' then amount else -amount end)<>0) t",
      ),
      0,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from wallet_accounts a join wallets w on a.wallet_id=w.id where w.owner_id is not null and wallet_account_balance(a.id)<0",
      ),
      0,
    );
  };
  const race = async (left, right, success) => {
    const results = await Promise.allSettled([left(a), right(b)]);
    assert.equal(
      results.filter((x) => x.status === "fulfilled").length,
      success,
      results
        .map((x) =>
          x.reason ? [x.reason.message, x.reason.where].join(" ") : x.value,
        )
        .join(","),
    );
    for (const x of results)
      if (x.status === "rejected")
        assert(
          !["40P01", "55P03", "57014"].includes(x.reason.code),
          x.reason.message,
        );
    await check();
    return results.find((x) => x.status === "fulfilled")?.value;
  };
  try {
    assert.notEqual(
      await scalar("select pg_backend_pid()", [], a),
      await scalar("select pg_backend_pid()", [], b),
    );
    const [owner, staff, buyer] = [await user(), await user(), await user()];
    const shop = await scalar(
      "insert into seller_profiles(user_id,shop_name,application_status) values($1,'Test isolé','approved') returning id",
      [owner],
    );
    const wallet = await scalar(
      "select (wallet_for_user($1,'seller','XOF')).id",
      [owner],
    );
    const account = await scalar(
      "select wallet_account($1,'available','XOF')",
      [wallet],
    );
    const ext = await scalar(
      "select wallet_account((wallet_for_user(null,'platform','XOF')).id,'external','XOF')",
    );
    const fund = (amount, key, conn = db) =>
      scalar(
        "select (ledger_post($1,'deposit',$2,'XOF','Test isolé',$3)).id",
        [
          key,
          amount,
          JSON.stringify([
            { account_id: ext, direction: "debit", amount },
            { account_id: account, direction: "credit", amount },
          ]),
        ],
        conn,
      );
    const balance = () =>
      scalar("select wallet_account_balance($1)::int", [account]);
    await fund(1000, "fixture-1");
    await assert.rejects(fund(900, "fixture-1"), /IDEMPOTENCY_CONFLICT/);
    await assert.rejects(fund(0.1, "fraction"), /XOF_INTEGER_REQUIRED/);
    const destination = await scalar(
      "insert into trust_beneficiaries(owner_id,method,fingerprint,verified_ref,verified_at,available_after) values($1,'mobile_money',repeat('a',64),'fictif',now()-interval '2 days',now()) returning id",
      [owner],
    );
    const reserve =
      (key, amount = 700, who = owner) =>
      (c) =>
        scalar(
          "select (trust_withdraw($1,$2,$3,'mobile_money','***0000',repeat('a',64),$4,1,'low',true)).id",
          [who, wallet, amount, key],
          c,
        );
    await assert.rejects(reserve("other-user", 700, buyer)(db));
    await assert.rejects(reserve("overdrawn", 1100)(db));
    const settle = (id, actor, state) => (c) =>
      scalar("select (trust_settle($1,$2,$3)).status", [id, actor, state], c);
    const w = await race(reserve("parallel-1"), reserve("parallel-2"), 1);
    assert.equal(await balance(), 300);
    await assert.rejects(settle(w, staff, "paid")(db));
    await race(settle(w, owner, "cancelled"), settle(w, owner, "cancelled"), 2);
    assert.equal(await balance(), 1000);
    const w2 = await race(reserve("same-request"), reserve("same-request"), 2);
    assert.equal(await balance(), 300);
    await assert.rejects(
      reserve("same-request", 600)(db),
      /IDEMPOTENCY_CONFLICT/,
    );
    await db.query(
      "insert into admins(user_id,level,is_active,email) values($1,'owner',true,'staff@example.invalid')",
      [staff],
    );
    await db.query(
      "update wallet_withdrawals set status='processing' where id=$1",
      [w2],
    );
    await assert.rejects(settle(w2, owner, "cancelled")(db));
    await assert.rejects(settle(w2, staff, "paid")(db));
    await db.query(
      "insert into trust_payout_confirmations values($1,'test','fictif',$2,700,'XOF',false,now())",
      [w2, destination],
    );
    await race(settle(w2, staff, "failed"), settle(w2, staff, "paid"), 1);
    assert.equal(await balance(), 1000);
    console.log(
      "OK retraits • double réserve, rejeu, annulation, fausse confirmation, échec confirmé, restitution",
    );
    const intent = await scalar(
      "insert into payment_intents(reference,user_id,purpose,amount,provider,status,idempotency_key) values('TOP-pg',$1,'wallet_topup',9000,'paystack','pending','local-test') returning id",
      [buyer],
    );
    const topup = (c) =>
      scalar(
        "select trust_verified_topup('paystack','TOP-pg','9999',9000,$1,$2,repeat('b',64))",
        [buyer, intent],
        c,
      );
    await race(topup, topup, 2);
    assert.equal(
      await scalar(
        "select count(*)::int from payment_transactions where intent_id=$1",
        [intent],
      ),
      1,
    );
    const ord = await scalar(
      "insert into orders(user_id,total_amount,currency,payment_method) values($1,1000,'XOF','wallet') returning id",
      [buyer],
    );
    const product = await scalar(
      "insert into products(seller_id,name,price,category) values($1,'Exemple',1000,'Autres') returning id",
      [shop],
    );
    await db.query(
      "insert into order_items(order_id,seller_id,product_id,product_name,quantity,unit_price,total_price,currency) values($1,$2,$3,'Exemple',1,1000,1000,'XOF')",
      [ord, shop, product],
    );
    const purchase =
      (fee = 100) =>
      (c) =>
        scalar(
          "select (wallet_charge_order($1,$2,$3,1000,$4,$5,'XOF')).id",
          [ord, buyer, shop, fee, "ORD-" + ord],
          c,
        );
    const posted = await race(purchase(), purchase(), 2);
    assert.equal(
      await scalar("select wallet_transaction_id from orders where id=$1", [
        ord,
      ]),
      posted,
    );
    if(await scalar("select to_regclass('public.ibx_sale_commission_policy') is not null")){assert.equal(await purchase(200)(db),await purchase(100)(db));assert.equal(await scalar("select sum(fee)::int from ibx_sale_commission_lines where order_id=$1",[ord]),100);}else await assert.rejects(purchase(200)(db), /IDEMPOTENCY_CONFLICT/);
    const refund = (k) => (c) =>
      scalar(
        "select (wallet_refund_order($1,'test intégral',$2,$3)).id",
        [ord, k, staff],
        c,
      );
    await race(refund("REFUND-1"), refund("REFUND-2"), 1);
    assert.equal(
      await scalar(
        "select count(*)::int from ledger_transactions where order_id=$1 and tx_type='refund'",
        [ord],
      ),
      1,
    );
    await db.query("set role authenticated");
    await assert.rejects(
      db.query("select wallet_withdrawal_reserve($1,500,'test')", [wallet]),
      /permission denied/,
    );
    await assert.rejects(
      db.query("update wallet_withdrawals set amount=1"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select admin_purge_audit()"),
      /permission denied|does not exist/,
    );
    await db.query("reset role");
    assert.equal(
      await scalar(
        "select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname ~ '^(ledger_post|wallet_|trust_)' and proname <> 'trust_message_visible' and prorettype<>'trigger'::regtype and has_function_privilege('authenticated',oid,'execute')",
      ),
      0,
    );
    console.log(
      "OK dépôt concurrent et remboursement concurrent sur schéma historique, droits et équilibre",
    );
    const ctx = {
      db,
      scalar,
      a,
      b,
      user,
      check,
      race,
      owner,
      staff,
      buyer,
      shop,
      wallet,
      account,
      fund,
      balance,
      reserve,
      settle,
    };
    if (process.argv.includes("--upgrade"))
      await (await import("./trust-invoices.mjs")).invoices(ctx);
    if (process.argv.includes("--extended"))
      await (await import("./trust-extended.mjs")).extended(ctx);
    if (process.argv.includes("--upgrade")) {
      const rows = (
        await db.query(`select t.provider,t.provider_reference as reference,t.amount::int,t.currency,t.status,i.purpose as operation,i.user_id as counterpart
      from payment_transactions t join payment_intents i on t.intent_id=i.id where i.purpose in ('commission','wallet_topup') order by t.provider_reference`)
      ).rows;
      const fixture = rows.map((x) => ({ ...x })).reverse();
      assert(rows.length >= 4);
      assert.equal(reconcile(rows, fixture).matched, rows.length);
      fixture[0].amount++;
      fixture[1].status =
        fixture[1].status === "succeeded" ? "failed" : "succeeded";
      assert.equal(reconcile(rows, fixture).issues.length, 2);
      console.log(
        "OK rapprochement sur transactions du laboratoire, relevé synthétique altéré",
        rows.length,
      );
    }
  } finally {
    await Promise.all([a.end(), b.end()]);
    report();
  }
}
