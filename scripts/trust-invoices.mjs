import assert from "node:assert/strict";
export async function invoices({ db, user, scalar, check, race, shop, staff }) {
  const buyer = await user();
  await db.query("begin");
  try {
    const v = await scalar(
      "insert into trust_versions(slug,version,title,category,body,summary,audience,features,acceptance,operator,fingerprint,status,editor,published_at,effective_at) values('conditions',1,'Test','Test','## Test','Test','{buyer}','{order}',true,'{}',repeat('a',64),'published',$1,now(),now()) returning id",
      [staff],
    );
    await db.query("savepoint wrong_hash");
    await assert.rejects(
      db.query("select trust_accept($1,$2,repeat('b',64),'checkout')", [
        buyer,
        v,
      ]),
      /not current/,
    );
    await db.query("rollback to wrong_hash");
    for (const context of ["mobile", "checkout", "checkout"])
      await db.query("select trust_accept($1,$2,repeat('a',64),$3)", [
        buyer,
        v,
        context,
      ]);
    assert.equal(
      await scalar(
        "select count(*)::int from trust_acceptances where user_id=$1",
        [buyer],
      ),
      1,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from trust_contexts where user_id=$1",
        [buyer],
      ),
      2,
    );
    const next = await scalar(
      "insert into trust_versions(slug,version,title,category,body,summary,audience,features,acceptance,operator,fingerprint,status,editor,published_at,effective_at) values('conditions',2,'Titre révisé','Test','## Test','Modification','{buyer}','{order}',true,'{}',repeat('b',64),'published',$1,now(),now()) returning id",
      [staff],
    );
    await db.query("select trust_tick()");
    await db.query("select trust_tick()");
    assert.equal(
      await scalar(
        "select count(*)::int from notifications where deep_link=$1 and user_id=$2",
        ["/trust?id=" + next, buyer],
      ),
      1,
    );
    assert.equal(
      await scalar(
        "select version_id from trust_acceptances where user_id=$1",
        [buyer],
      ),
      v,
    );
  } finally {
    await db.query("rollback");
  }
  console.log(
    "OK consentements mobile et checkout • empreinte, historique et conservation de la première preuve",
  );
  const address = await scalar(
    "insert into addresses(user_id,label,street,city) values($1,'Test','Test','Test') returning id",
    [buyer],
  );
  const product = await scalar(
    "insert into products(seller_id,name,price,stock,category,is_active) values($1,'Article',1005,5,'Autres',true) returning id",
    [shop],
  );
  const thread = await scalar(
    "insert into conversations(buyer_id,seller_id) values($1,$2) returning id",
    [buyer, shop],
  );
  const acct = await scalar(
    "select wallet_account((wallet_for_user($1,'customer','XOF')).id,'available','XOF')",
    [buyer],
  );
  const ext = await scalar(
    "select wallet_account((wallet_for_user(null,'platform','XOF')).id,'external','XOF')",
  );
  await db.query(
    "select ledger_post('fixture-inv','deposit',5000,'XOF','Test facture',$1)",
    [
      JSON.stringify([
        { account_id: ext, direction: "debit", amount: 5000 },
        { account_id: acct, direction: "credit", amount: 5000 },
      ]),
    ],
  );
  for (const mode of ["mobile_money", "cash_on_delivery"]) {
    const invoice = await scalar(
      "insert into chat_invoices(conversation_id,buyer_id,seller_id,product_amount,delivery_fee,total_amount,items,payment_method) values($1,$2,$3,1005,100,1105,$4,$5) returning id",
      [
        thread,
        buyer,
        shop,
        JSON.stringify([
          { product_id: product, quantity: 1, unit_price: 1005 },
        ]),
        mode,
      ],
    );
    const pay = (rate) => (c) =>
      scalar(
        "select applied from pay_chat_invoice_wallet($1,$2,$3,'{}',$4)",
        [invoice, buyer, address, rate],
        c,
      );
    await race(pay(10), pay(10), 2);
    if(await scalar("select to_regclass('public.ibx_sale_commission_policy') is not null")){assert.equal(await pay(15)(db),false);assert.equal(await scalar("select fee::int from ibx_sale_commission_lines where order_id=(select order_id from chat_invoices where id=$1)",[invoice]),101);}else await assert.rejects(pay(15)(db), /INVOICE_REPLAY_REVIEW/);
    const data = (
      await db.query(
        "select p.charged::int,p.cash::int,o.payment_status from trust_invoice_payments p join chat_invoices i on p.invoice=i.id join orders o on o.id=i.order_id where i.id=$1",
        [invoice],
      )
    ).rows[0];
    assert.deepEqual(
      data,
      mode === "mobile_money"
        ? { charged: 1105, cash: 0, payment_status: "paid" }
        : { charged: 1005, cash: 100, payment_status: "cod_pending" },
    );
    await check();
  }
  assert.equal(
    await scalar("select wallet_account_balance($1)::int", [acct]),
    2890,
  );
  assert.equal(
    await scalar("select stock from products where id=$1", [product]),
    3,
  );
  console.log(
    "OK factures 144 et 186 • 1105 ou 1005 + 100 à la remise, réexécution et taux modifié",
  );
}
