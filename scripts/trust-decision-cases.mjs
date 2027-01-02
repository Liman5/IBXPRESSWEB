import { build } from "esbuild";
import assert from "node:assert/strict";
export async function decisions(ctx) {
  const {
    db,
    scalar,
    check,
    race,
    owner,
    staff,
    reviewer,
    buyer,
    first,
    m1,
    caseId,
  } = ctx;
  await db.query(
    "update admins set permissions=array_append(permissions,'trust.mediate') where user_id=$1",
    [reviewer],
  );
  const med = (actor, action, input = {}) =>
    scalar("select trust_mediate($1,$2,$3,$4)", [actor, caseId, action, input]);
  const assign = (actor, agent) => (c) =>
    scalar(
      "select trust_assign($1,$2,$3,1,0,'Attribution de test')",
      [actor, caseId, agent],
      c,
    );
  await assert.rejects(assign(buyer, reviewer)(db), /ASSIGNMENT_DENIED/);
  await assert.rejects(assign(staff, owner)(db), /ASSIGNMENT_DENIED/);
  await race(assign(staff, reviewer), assign(staff, reviewer), 1);
  await med(staff, "start");
  await med(reviewer, "start");
  const stage = (before, stage) =>
    scalar(
      "select trust_update_case($1,$2,$3,'Décision documentée pour le test',$4)",
      [staff, caseId, stage, before],
    );
  await assert.rejects(stage("open", "resolve"), /UNFINISHED_CASE/);
  await stage("open", "evidence");
  await assert.rejects(stage("open", "close"), /CASE_REVIEW/);
  const reviewerStage = (u) => (c) =>
    scalar(
      "select trust_update_case($1,$2,'review','Examen documenté du dossier','evidence')",
      [u, caseId],
      c,
    );
  await race(reviewerStage(reviewer), reviewerStage(staff), 1);
  const event = await med(owner, "evidence", {
    key: "disputes/" + caseId + "/preuve.jpg",
    mime: "image/jpeg",
    bytes: 100,
    hash: "a".repeat(64),
  });
  const evidence = await scalar(
    "select metadata->>'evidence' from messages where id=$1",
    [event.event],
  );
  const newcomer = await ctx.user();
  await db.query("begin");
  try {
    await db.query(
      "insert into admins(user_id,level,permissions,is_active,email) values($1,'operations','{trust.mediate}',true,'next@example.invalid')",
      [newcomer],
    );
    const change = (agent, n) =>
      db.query("select trust_assign($1,$2,$3,1,$4,'Réaffectation de test')", [
        staff,
        caseId,
        agent,
        n,
      ]);
    await change(newcomer, 1);
    const denied = async (call) => {
      await db.query("savepoint no_access");
      await assert.rejects(call());
      await db.query("rollback to no_access");
    };
    const view = () => med(newcomer, "view", { id: evidence });
    await denied(view);
    const share = (u) =>
      db.query("select trust_renew_evidence($1,$2,$3)", [u, caseId, evidence]);
    await denied(() => share(buyer));
    await share(owner);
    assert.match((await view()).key, /preuve.jpg/);
    await change(reviewer, 2);
    await denied(view);
    console.log(
      "OK changement de médiateur • autorisation de l’auteur, partage ciblé puis révocation",
    );
  } finally {
    await db.query("rollback");
  }
  for (const u of [reviewer, staff]) await med(u, "view", { id: evidence });
  await db.query(
    "update admins set permissions=array_append(permissions,'trust.preserve') where user_id=$1",
    [reviewer],
  );
  const preserve = (u, step) =>
    scalar(
      "select trust_preserve($1,$2,$3,'DEMO-001','Demande fictive pour test',$4)",
      [u, caseId, step, [evidence]],
    );
  await assert.rejects(preserve(buyer, "request"));
  await preserve(reviewer, "request");
  await assert.rejects(preserve(reviewer, "approve"), /DENIED/);
  await assert.rejects(preserve(reviewer, "export"), /DENIED/);
  await preserve(staff, "approve");
  const inventory = await preserve(reviewer, "export");
  assert.equal(inventory.pieces[0].sha256, "a".repeat(64));
  assert(!JSON.stringify(inventory).includes("disputes/"));
  await assert.rejects(preserve(reviewer, "export"), /DENIED/);
  await preserve(staff, "release");
  console.log(
    "OK demande officielle fictive, double validation, empreinte, export unique, levée",
  );
  const rule = await scalar(
    "insert into trust_versions(slug,version,title,category,body,summary,audience,features,acceptance,operator,fingerprint,status,editor,published_at,effective_at) values('test',1,'Test','Test','## Article','Démo','{all}','{all}',false,'{}','test','published',$1,now(),now()) returning id",
    [staff],
  );
  await db.query(
    "insert into trust_bindings(object_type,object_id,version_id) values('delivery',$1,$2)",
    [m1, rule],
  );
  const review = (actor, action, input) =>
    scalar("select trust_review($1,$2,$3,$4)", [
      actor,
      action,
      caseId,
      { reason: "Test de décision documentée", ...input },
    ]);
  const propose = (outcome) =>
    review(reviewer, "propose", {
      outcome,
      rule,
      article: 1,
      evidence,
      ...(outcome === "refund" ? { item: first, amount: 500 } : {}),
    });
  await assert.rejects(
    review(reviewer, "propose", {
      outcome: "refund",
      rule,
      article: 1,
      evidence,
      item: first,
      amount: 901,
    }),
    /INVALID_AMOUNT/,
  );
  const approve = (id) =>
    review(staff, "approve", {
      id,
      deadline: new Date(Date.now() + 90 * 86400000).toISOString(),
    });
  const execute =
    (action, revision, key = id, actor = staff) =>
    (c) =>
      scalar(
        "select trust_execute($1,$2,$3,$4,'Motif vérifié au laboratoire')",
        [actor, key, action, revision],
        c,
      );
  const expire = (id) =>
    db.query(
      "update trust_decisions set appeal_by=now()-interval '1 second' where id=$1",
      [id],
    );
  for (const kind of ["return", "replace", "release"]) {
    await db.query("begin");
    try {
      const key = await review(reviewer, "propose", {
        outcome: kind,
        rule,
        article: 1,
        evidence,
        item: first,
        ...(kind === "release" ? { amount: 810 } : {}),
      });
      await approve(key);
      await expire(key);
      if (kind === "release") {
        const before = await ctx.balance();
        assert.equal(await execute("reserve", 1, key)(db), "confirmed");
        assert.equal(await ctx.balance(), before + 810);
        await db.query("set constraints all immediate");
        await assert.rejects(execute("reserve", 1, key)(db), /INDEPENDENT/);
      } else {
        const secondProof = (
          await med(owner, "evidence", {
            key: "disputes/" + caseId + "/remise.jpg",
            mime: "image/jpeg",
            bytes: 100,
            hash: "b".repeat(64),
          })
        ).event;
        const receipt = await scalar(
          "select metadata->>'evidence' from messages where id=$1",
          [secondProof],
        );
        await med(staff, "view", { id: receipt });
        const move = (action, revision, data) =>
          scalar(
            "select trust_execute($1,$2,$3,$4,'Transport vérifié en test',$5)",
            [staff, key, action, revision, data],
          );
        await db.query("savepoint missing");
        await assert.rejects(move("ship", 1, {}), /TRANSPORT_PROOF_REQUIRED/);
        await db.query("rollback to missing");
        await move("ship", 1, {
          proof: evidence,
          tracking: "TEST-234",
          quantity: 1,
          carrier: "seller",
          payer: "seller",
        });
        const issue = (actor) =>
          scalar("select trust_handover_issue($1,$2,$3)", [actor, caseId, key]);
        const recipient = kind === "return" ? owner : buyer;
        await db.query("savepoint invalid_recipient");
        await assert.rejects(issue(staff), /HANDOVER_DENIED/);
        await db.query("rollback to invalid_recipient");
        const old = await issue(recipient),
          handover = await issue(recipient);
        const receive = (code) =>
          move("receive", 2, {
            proof: receipt,
            condition: "intact",
            handover: code,
          });
        await db.query("savepoint invalid_code");
        await assert.rejects(receive(old), /HANDOVER_REQUIRED/);
        await db.query("rollback to invalid_code");
        await receive(handover);
        await db.query("savepoint reused");
        await assert.rejects(receive(handover), /HANDOVER_REQUIRED/);
        await db.query("rollback to reused");
        assert.equal(await execute("finish", 3, key)(db), "confirmed");
        assert.equal(
          await scalar(
            "select quantity from trust_transit where decision=$1 and receipt=$2",
            [key, receipt],
          ),
          1,
        );
        await db.query("set constraints all immediate");
      }
    } finally {
      await db.query("rollback");
    }
  }
  console.log(
    "OK branches alternatives • libération 810 unique, transport avec deux pièces, retour et remplacement",
  );
  const id = await propose("refund");
  await db.query("begin");
  try {
    await db.query(
      "update admins set level='operations',permissions='{trust.mediate,trust.finance}' where user_id=$1",
      [staff],
    );
    await assert.rejects(approve(id), /OWNER_REVIEW_REQUIRED/);
  } finally {
    await db.query("rollback");
  }
  await approve(id);
  assert.equal(
    await scalar(
      "select e.due_at=d.appeal_by+interval '12 hours' from trust_execution e join trust_decisions d on d.id=e.decision where e.decision=$1",
      [id],
    ),
    true,
  );
  console.log(
    "OK seuil du propriétaire sur total de commande, malgré le fractionnement",
  );
  await assert.rejects(execute("reserve", 1)(db), /INDEPENDENT/);
  await expire(id);
  await assert.rejects(execute("reserve", 1, id, reviewer)(db), /INDEPENDENT/);
  await race(execute("reserve", 1), execute("reserve", 1), 1);
  assert.equal(
    await scalar(
      "select seller_remaining::int from trust_execution where decision=$1",
      [id],
    ),
    360,
  );
  await assert.rejects(execute("submit", 2)(db), /RECEIPT_REQUIRED/);
  for (const [attempt, revision, success] of [
    [1, 2, false],
    [2, 5, true],
  ]) {
    await db.query(
      "insert into trust_refund_dispatch select decision,$2,'isolated',$3,source,$4,amount,'XOF',now() from trust_execution where decision=$1",
      [id, attempt, "ref" + attempt, buyer],
    );
    assert.equal(await execute("submit", revision)(db), "submitted");
    await assert.rejects(execute("reconcile", revision + 1)(db), /no rows/);
    await db.query(
      "insert into trust_refund_proof select decision,attempt,provider,reference,source,buyer,amount,currency,$3,now() from trust_refund_dispatch where decision=$1 and attempt=$2",
      [id, attempt, success],
    );
    assert.equal(
      await race(
        execute("reconcile", revision + 1),
        execute("reconcile", revision + 1),
        1,
      ),
      success ? "confirmed" : "failed",
    );
    if (!success) assert.equal(await execute("retry", 4)(db), "retry");
  }
  assert.equal(
    await scalar(
      "select count(*)::int from ledger_transactions where tx_type='refund' and dispute_id=$1 and amount=500",
      [caseId],
    ),
    1,
  );

  if(process.argv.includes("--affiliate-returns")){
    const table=(await scalar("select to_regclass('public.ibx_aff_preprod_results') is not null"))?"ibx_aff_preprod_results":"ibx_aff_results";
    const result=await scalar("select to_jsonb(r) from "+table+" r where item=(select original_item from trust_lines where item_id=$1)",[first]);
    assert.equal(result.initial,180);
    assert.equal(result.refunded,500);
    assert.equal(result.reversed_fee,50);
    assert.equal(result.amount,155);
    if(process.argv.includes("--coin-returns")){
      const target=result.item;
      await scalar("update ibx_coin_authority set budget=0 returning budget");
      const deal=await scalar("insert into ibx_coin_offers(seller_id,label,product_ids,discount,cap,budget,max_uses,start_on,end_date,phase,spent,used) select seller_id,'Essai',array[product_id],10,360,360,1,current_date,current_date+1,'published',180,1 from order_items where id=$1 returning id",[target]);
      await scalar("insert into ibx_coin_holds(item,offer,buyer,coins,rebate,platform,quantity,parts,status) select i.id,$2,o.user_id,360,360,180,4,jsonb_build_array(jsonb_build_object('n',360,'expires',now()+interval '1 day')),'spent' from order_items i join orders o on o.id=i.order_id where i.id=$1 returning item",[target,deal]);
      assert.equal(Number(await scalar("select ibx_coin_reconcile($1)",[target])),50);
    }
    console.log("OK remboursement partiel sur colis scindé, commission affiliée de 180 à 155 F");
  }
  const measure = await review(reviewer, "propose", {
    outcome: "suspend",
    rule,
    article: 1,
    evidence,
    subject: owner,
    days: 5,
    recovery: "Réexamen sur pièces",
  });
  await approve(measure);
  await expire(measure);
  await execute("apply", 1, measure)(db);
  await assert.rejects(ctx.mission(await ctx.order()), /MEASURE_ACTIVE/);
  await med(owner, "message", { body: "Ma demande de réexamen" });
  await execute("restore", 2, measure)(db);
  await ctx.mission(await ctx.order());
  await stage("review", "risk");
  await stage("risk", "resolve");
  await stage("resolve", "close");
  await assert.rejects(med(owner, "message", { body: "test" }));
  await stage("close", "reopen");
  const tick = (c) => scalar("select trust_tick()", [], c);
  const pending = await scalar(
    "select count(*)::int from trust_notices where sent is null",
  );
  assert(pending > 10);
  await race(tick, tick, 2);
  assert.equal(await tick(db), 0);
  assert.equal(
    await scalar(
      "select count(*)::int from notifications where notification_type='trust.update'",
    ),
    pending,
  );
  console.log(
    "OK dossier, clôture, réouverture et notifications concurrentes",
    pending,
  );
  await db.query(
    "update delivery_orders set picked_up_at=delivered_at-interval '5 minutes',duration_minutes=15 where id in ($1,$2)",
    [m1, ctx.m2],
  );
  const sample = await db.query(
    "select observation from trust_sample(array[$1::uuid])",
    [ctx.driver],
  );
  assert.equal(sample.rows.length, 1);
  assert.equal(sample.rows[0].observation.id, ctx.m2);
  assert.equal(sample.rows[0].observation.onTime, true);
  const program = (
    await build({
      entryPoints: ["app/lib/trust/scores.ts"],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
    })
  ).outputFiles[0].text;
  const { recommendations } = await import(
    "data:text/javascript;base64," + Buffer.from(program).toString("base64")
  );
  const cfg = await scalar("select values_json from trust_config");
  const input = sample.rows.map((x) => ({ ...x, driver: ctx.driver }));
  const people = [
    { id: buyer, available: true },
    { id: ctx.driver, available: true },
  ];
  assert.equal(recommendations(people, input, cfg)[0].confidence, null);
  const ranked = recommendations(people, input, {
    ...cfg,
    minimum: 1,
    review: 0,
    delivered: 50,
  });
  assert.equal(ranked[0].id, ctx.driver);
  assert.equal(ranked[0].confidence, 100);
  assert.equal(ranked[1].confidence, null);
  assert.equal(
    await scalar(
      "select count(*)::int from trust_notices n where n.sent is not null and not exists(select from notifications a where a.user_id=n.recipient and a.deep_link=n.link and a.title=n.title and a.channel='in_app')",
    ),
    0,
  );
  console.log(
    "OK échantillon SQL vers classement vendeur et vérification des destinataires des notifications",
  );
  const m = ctx.m2;
  const second = await scalar(
    "select item_id from trust_lines where mission=$1",
    [m],
  );
  const other = await scalar(
    "select trust_claim_parts($1,$2,$3,'Remise contestée','damaged',gen_random_uuid())",
    [buyer, m, JSON.stringify([{ id: second, qty: 1 }])],
  );
  const dispute = other.dispute;
  const join = (u) =>
    scalar("select trust_mediate($1,$2,'start','{}')", [u, dispute]);
  await join(staff);
  await join(reviewer);
  const piece = await scalar("select trust_mediate($1,$2,'evidence',$3)", [
    buyer,
    dispute,
    {
      key: "disputes/" + dispute + "/piece.jpg",
      mime: "image/jpeg",
      hash: "b".repeat(64),
      bytes: 100,
    },
  ]);
  const proof = await scalar(
    "select metadata->>'evidence' from messages where id=$1",
    [piece.event],
  );
  await scalar("select trust_mediate($1,$2,'view',$3)", [
    staff,
    dispute,
    { id: proof },
  ]);
  await db.query(
    "insert into trust_bindings(object_type,object_id,version_id) values('delivery',$1,$2)",
    [m, rule],
  );
  const full = await scalar("select trust_review($1,'propose',$2,$3)", [
    reviewer,
    dispute,
    {
      reason: "Article entièrement endommagé",
      outcome: "refund",
      amount: 900,
      rule,
      article: 1,
      item: second,
      evidence: proof,
    },
  ]);
  await scalar("select trust_review($1,'approve',$2,$3)", [
    staff,
    dispute,
    {
      id: full,
      reason: "Accord après instruction",
      deadline: new Date(Date.now() + 90 * 86400000).toISOString(),
    },
  ]);
  await expire(full);
  const balance = () =>
    scalar(
      "select wallet_account_balance(wallet_account((wallet_for_user($1,'customer','XOF')).id,'available','XOF'))::int",
      [buyer],
    );
  const before = await balance();
  await execute("reserve", 1, full)(db);
  await race(
    execute("restore_original", 2, full),
    execute("restore_original", 2, full),
    1,
  );
  assert.equal(await balance(), before + 900);
  await assert.rejects(
    db.query(
      "insert into trust_refund_dispatch select decision,1,'isolated','late',source,$2,amount,'XOF',now() from trust_execution where decision=$1",
      [full, buyer],
    ),
    /DISPATCH_CONFLICT/,
  );
  if(process.argv.includes("--affiliate-returns")){
    const table=(await scalar("select to_regclass('public.ibx_aff_preprod_results') is not null"))?"ibx_aff_preprod_results":"ibx_aff_results";
    const result=await scalar("select to_jsonb(r) from "+table+" r where item=(select original_item from trust_lines where item_id=$1)",[second]);
    assert.equal(result.refunded,1400);
    assert.equal(result.reversed_fee,140);
    assert.equal(result.amount,110);
    if(process.argv.includes("--coin-returns")){
      for(let n=0;n<2;n++)assert.equal(Number(await scalar("select ibx_coin_reconcile($1)",[result.item])),140);
      console.log("OK restitution sur réservation fictive · 50 puis 140 pièces cumulées sans double retour")
    }
    console.log("OK seconde unité remboursée intégralement, 110 F de commission résiduelle");
  }
  console.log(
    "OK remboursement intégral • 900 FCFA vers le seul portefeuille débité, double remboursement et transmission tardive refusés",
  );
  await check();
  console.log(
    "OK décision • envoi et règlement justifiés, remboursement partiel 500 dont 50 de commission, solde vendeur 360, panne et reprise, retour et remplacement",
  );
}
