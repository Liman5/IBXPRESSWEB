import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  options,
  initial,
  invalidSettings,
} from "../app/lib/trust/settings.ts";
export async function extended(ctx) {
  const { db, scalar, user, race, owner, staff, buyer, shop, check } = ctx;
  const reviewer = await user(),
    driverUser = await user();
  await db.query(
    "insert into admins(user_id,level,permissions,is_active,email) values($1,'operations','{trust.supervise}',true,'review@example.invalid')",
    [reviewer],
  );
  const config = {
    ...initial,
    partial: 1,
    experience2: 1,
    ownerReview: 4900,
    refundEarlier: 12,
    case_not_as_described: 2,
    incident_assault: 2,
    incident_other: 1,
    goods_fragile: 3,
    goods_regulated: 2,
  };
  assert.equal(invalidSettings(config), "");
  for (const changed of [
    { seller: 299 },
    { ownerReview: 100000001 },
    { incident_assault: 3 },
    { cancellationEstimate: 1 },
    { reserveBudget: 500, travelEstimate: 500, cancellationEstimate: 1 },
    { driver: 301 },
    { sellerMax: 1441 },
    { onTime: 1 },
    { refund: 49 },
    { refundEarlier: 48 },
    { debt3: 0 },
    { driver_id_card: 0 },
    { promise: 301 },
  ]) {
    assert(invalidSettings({ ...initial, ...changed }));
  }
  const settings = (actor, action, id, v = config) =>
    scalar("select trust_configure($1,$2,$3,$4,'Révision de test')", [
      actor,
      action,
      id,
      v,
    ]);
  await assert.rejects(settings(reviewer, "submit", null));
  await assert.rejects(
    settings(staff, "submit", null, { ...initial, driver: 301 }),
  );
  await assert.rejects(
    settings(staff, "submit", null, { ...config, travelEstimate: 1 }),
    /BAD_SETTINGS/,
  );
  await assert.rejects(
    settings(staff, "submit", null, { ...config, refundEarlier: 49 }),
    /BAD_SETTINGS/,
  );
  const bounds = await scalar("select trust_setting_bounds()");
  assert.deepEqual(
    bounds,
    Object.fromEntries(
      Object.entries(options).map(([name, o]) => [name, [o.min, o.max]]),
    ),
  );
  for (const bad of [
    { goods_fragile: 5 },
    { driver_id_card: 0 },
    { case_other: 3 },
    { feeRate: 10, feeCap: 0 },
    { debt2: 50 },
    { rogue: 1 },
    { limitFiles: 21 },
  ])
    await assert.rejects(
      settings(staff, "submit", null, { ...config, ...bad }),
      /BAD_SETTINGS/,
    );
  const version = await settings(staff, "submit", null);
  await assert.rejects(settings(staff, "approve", version));
  await settings(reviewer, "approve", version);
  await db.query("begin");
  try {
    const next = await settings(staff, "submit", version, {
      ...config,
      requireTerms: 1,
    });
    await settings(reviewer, "approve", next);
    const required = await scalar(
      "insert into trust_versions(slug,version,title,category,body,summary,audience,features,acceptance,operator,fingerprint,status,editor,published_at,effective_at) values('cgv',1,'Test','Test','## Test','Test','{buyer}','{order}',true,'{}',repeat('b',64),'published',$1,now(),now()) returning id",
      [staff],
    );
    const place = () =>
      db.query(
        "insert into orders(user_id,total_amount,currency,payment_method) values($1,1500,'XOF','wallet')",
        [buyer],
      );
    await db.query("savepoint no_terms");
    await assert.rejects(place(), /TERMS_REQUIRED/);
    await db.query("rollback to no_terms");
    await db.query("select trust_accept($1,$2,repeat('b',64),'checkout')", [
      buyer,
      required,
    ]);
    await place();
  } finally {
    await db.query("rollback");
  }
  console.log(
    "OK version, consentement avant commande, bornes SQL contrôlées",
    Object.keys(bounds).length,
  );
  await assert.rejects(settings(staff, "submit", null));
  assert.equal(await scalar("select count(*)::int from trust_cash_limits"), 4);
  await db.query(
    "update admins set permissions=array_append(permissions,'trust.kyc') where user_id=$1",
    [reviewer],
  );
  const business = (u, step, body) =>
    scalar("select trust_business($1,$2,$3)", [
      u,
      step,
      { reason: "Examen du justificatif de test", ...body },
    ]);
  const deposit = await business(owner, "deposit", {
    kind: "commercial",
    key: "sellers/" + shop + "/documents/commerce.pdf",
    hash: "a".repeat(64),
  });
  await assert.rejects(business(buyer, "view", deposit), /KYC_REVIEWER/);
  await assert.rejects(business(owner, "view", deposit), /KYC_REVIEWER/);
  await assert.rejects(business(reviewer, "approved", deposit), /KYC_REVIEW/);
  await business(reviewer, "view", deposit);
  await business(reviewer, "rejected", deposit);
  await business(owner, "appeal", deposit);
  await assert.rejects(business(reviewer, "approved", deposit), /KYC_REVIEW/);
  await business(staff, "view", deposit);
  await business(staff, "approved", deposit);
  const team = await scalar(
    "insert into seller_delivery_drivers(seller_id,full_name,phone) values($1,'Agent test','00000000') returning id",
    [shop],
  );
  const identity = await business(owner, "deposit", {
    member: team,
    kind: "id_card",
    key: "sellers/" + shop + "/documents/agent.jpg",
    hash: "b".repeat(64),
  });
  await business(staff, "view", identity);
  await business(staff, "approved", identity);
  console.log(
    "OK justificatifs vendeur et équipe • dépôt fictif, confidentialité, rejet, recours, autre contrôleur",
  );
  const driver = await scalar(
    "insert into delivery_drivers(user_id,status,full_name,phone,is_available) values($1,'approved','Essai','0000000000',true) returning id",
    [driverUser],
  );
  await db.query(
    "insert into driver_vehicles(driver_id,vehicle_type,capacity_weight_kg,capacity_volume_m3) values($1,'velo',15,0.08)",
    [driver],
  );
  await db.query(
    "insert into driver_documents(driver_id,doc_type,storage_path,status,expires_at) values($1,'id_card','private/test','approved',now()-interval '1 day')",
    [driver],
  );
  const order = async (amount = 9000) =>
    scalar(
      "insert into orders(user_id,total_amount,currency,payment_method) values($1,$2,'XOF','wallet') returning id",
      [buyer, amount],
    );
  const mission = async (ord, seller = shop, amount = 4000, fee = 5000) =>
    scalar(
      `insert into delivery_orders(order_id,seller_id,buyer_id,mode,status,pickup_address,pickup_city,dropoff_address,dropoff_city,product_amount,delivery_fee,platform_fee,seller_amount,driver_amount,parcel_weight_kg,parcel_volume_litres)
  values($1,$2,$3,'ibxpress_driver','waiting_for_driver','Point A','Lomé','Point B','Lomé',$4,$5,$5::numeric/10,$4,$5::numeric*9/10,2,8) returning id`,
      [ord, seller, buyer, amount, fee],
    );
  const od = await order(),
    m = await mission(od),
    m2 = await mission(await order());
  await db.query(
    "update orders set payment_method='cash_on_delivery',payment_status='cod_pending',cod_expected_amount=5000 where id=$1",
    [od],
  );
  const assignment = (id, c = db) =>
    c.query(
      "update delivery_orders set driver_id=$1,status='driver_accepted' where id=$2",
      [driver, id],
    );
  await assert.rejects(assignment(m), /KYC_DOCUMENTS/);
  await db.query(
    "update driver_documents set expires_at=now()+interval '1 year' where driver_id=$1",
    [driver],
  );
  await db.query(
    "update driver_vehicles set vehicle_type='camion',plate_number='TEST' where driver_id=$1",
    [driver],
  );
  await assert.rejects(assignment(m), /KYC_DOCUMENTS/);
  await db.query(
    "insert into driver_documents(driver_id,doc_type,storage_path,status,expires_at) select $1,x,'private/'||x,'approved',now()+interval '1 year' from unnest(array['driver_license','vehicle_registration','vehicle_photo','insurance','authorization','commercial']) x",
    [driver],
  );
  await db.query(
    "update delivery_orders set parcel_volume_litres=90 where id=$1",
    [m],
  );
  await assert.rejects(assignment(m), /VEHICLE_CAPACITY/);
  await db.query(
    "update delivery_orders set parcel_volume_litres=8 where id=$1",
    [m],
  );
  await db.query("select set_config('test.uid',$1,false)", [buyer]);
  await db.query("set role authenticated");
  assert.equal(
    await scalar(
      "update profiles set role='admin' where id=$1 returning role",
      [buyer],
    ),
    "buyer",
  );
  await assert.rejects(
    db.query("update profiles set is_verified=true where id=$1", [buyer]),
    /PROFILE_REVIEW/,
  );
  assert.equal(
    await scalar(
      "insert into seller_profiles(user_id,shop_name,application_status) values($1,'Auto','approved') returning application_status",
      [buyer],
    ),
    "pending",
  );
  await assert.rejects(
    db.query("update seller_profiles set total_sales=120 where user_id=$1", [
      buyer,
    ]),
    /SHOP_REVIEW/,
  );
  assert.equal(await scalar("select is_admin()"), false);
  await assert.rejects(
    db.query("select * from driver_documents where driver_id=$1", [driver]),
    { code: "42501" },
  );
  assert.equal(
    await scalar("select count(id)::int from delivery_drivers where id=$1", [
      driver,
    ]),
    0,
  );
  for (const table of [
    "driver_documents",
    "driver_vehicles",
    "driver_scores",
    "driver_levels",
    "delivery_drivers",
    "wallets",
    "ledger_entries",
  ]) {
    assert.equal(
      await scalar("select has_table_privilege(current_user,$1,'truncate')", [
        table,
      ]),
      false,
    );
  }
  await assert.rejects(
    db.query("update delivery_drivers set level=4 where id=$1", [driver]),
    { code: "42501" },
  );
  await db.query("reset role");
  await db.query("set role anon");
  await assert.rejects(db.query("select storage_path from driver_documents"), {
    code: "42501",
  });
  await db.query("reset role; reset test.uid");
  await assignment(m);
  console.log(
    "OK KYC • identité expirée, renouvellement, transporteur, volume du véhicule",
  );
  const offer = () =>
    db.query(
      "insert into delivery_offers(delivery_id,driver_id,status) values($1,$2,'offered')",
      [m2, driver],
    );
  await assert.rejects(assignment(m2), /COMMISSION_LIMIT/);
  await assert.rejects(
    db.query(
      "insert into delivery_direct values($1,$2,'pending',now()+interval '1 hour')",
      [m2, driver],
    ),
    /COMMISSION_LIMIT/,
  );
  await assert.rejects(offer(), /COMMISSION_LIMIT/);
  await db.query(
    "update delivery_orders set status='delivery_verification' where id=$1",
    [m],
  );
  await db.query(
    "update orders set payment_status='cod_collected',cod_amount=5000,cod_collected_at=now(),cod_collected_by=$1 where id=$2",
    [driverUser, od],
  );
  await db.query(
    "update delivery_orders set status='delivered',delivered_at=now() where id=$1",
    [m],
  );
  const due = () =>
    scalar("select due::int from trust_cash_exposure($1)", [driver]);
  assert.equal(await due(), 500);
  assert.equal(
    await scalar(
      "select count(*)::int from trust_notices where event like 'cash:%' and recipient=$1 and link=$2",
      [buyer, "/trust/protection?order=" + od],
    ),
    1,
  );
  await assert.rejects(offer(), /COMMISSION_LIMIT/);
  await assert.rejects(
    db.query("select delivery_sync_driver_earning($1)", [m]),
    /CASH_NOT_DIGITAL/,
  );
  const request = (amount) =>
    scalar(
      "select trust_commission_request($1,$2,'paystack',gen_random_uuid())",
      [driverUser, amount],
    );
  const settle = (key, amount, event, ok) => (c) =>
    scalar(
      "select trust_settle_commission('paystack',$1,$2,$3,$4,(select id from payment_intents where reference=$1),repeat('a',64),$5)",
      [key, event, amount, driverUser, ok],
      c,
    );
  const failed = await request(500);
  await assert.rejects(request(500));
  await settle(failed, 500, "1001", false)(db);
  await assert.rejects(
    settle(failed, 500, "1001", true)(db),
    /RECONCILE_FIRST/,
  );
  assert.equal(await due(), 500);
  const partial = await request(200);
  await assert.rejects(settle(partial, 300, "1002", true)(db));
  await race(
    settle(partial, 200, "1002", true),
    settle(partial, 200, "1002", true),
    2,
  );
  await assert.rejects(
    settle(partial, 200, "1002", false)(db),
    /RECONCILE_FIRST/,
  );
  assert.equal(await due(), 300);
  await offer();
  const last = await request(300);
  await settle(last, 300, "1003", true)(db);
  assert.equal(await due(), 0);
  assert.equal(
    await scalar("select count(*)::int from trust_commission_entries"),
    3,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from delivery_payouts where delivery_id=$1",
      [m],
    ),
    0,
  );
  await db.query("select set_config('test.role','service_role',false)");
  const change = (u, step, id = null) =>
    scalar("select trust_progress($1,$2,$3,'Dossier de test vérifié',$4)", [
      u,
      driver,
      step,
      id,
    ]);
  await assert.rejects(change(reviewer, "submit"), /INSUFFICIENT_HISTORY/);
  await assert.rejects(
    db.query("update delivery_drivers set level=2 where id=$1", [driver]),
    /LEVEL_REVIEW/,
  );
  await db.query(
    "update delivery_drivers set verification_level=1 where id=$1",
    [driver],
  );
  const proposal = await change(reviewer, "submit");
  await assert.rejects(change(reviewer, "approve", proposal));
  await change(staff, "approve", proposal);
  assert.equal(
    await scalar("select level from delivery_drivers where id=$1", [driver]),
    2,
  );
  await db.query("reset test.role");
  const metrics = await scalar(
    "select trust_risk_review(now()-interval '1 day')",
  );
  assert.equal(metrics["Anomalies de rapprochement du registre"], 0);
  const severity = (kind, level) =>
    scalar(
      "insert into delivery_incidents(delivery_id,incident_type,severity) values($1,$2,$3) returning severity",
      [m, kind, level],
    );
  assert.equal(await severity("assault", "low"), "high");
  assert.equal(await severity("other", "high"), "high");
  assert.equal(await severity("other", "low"), "medium");
  const goodsMission = await mission(await order());
  await db.query(
    "update delivery_orders set trust_goods='fragile' where id=$1",
    [goodsMission],
  );
  await assert.rejects(assignment(goodsMission), /GOODS_LEVEL/);
  await db.query(
    "update delivery_orders set trust_goods='perishable' where id=$1",
    [goodsMission],
  );
  await assert.rejects(assignment(goodsMission), /GOODS_LEVEL/);
  await db.query(
    "update delivery_orders set trust_goods='regulated' where id=$1",
    [goodsMission],
  );
  await db.query("begin");
  try {
    await db.query(
      "update driver_vehicles set vehicle_type='velo' where driver_id=$1",
      [driver],
    );
    await db.query(
      "update driver_documents set expires_at=now()-interval '1 day' where driver_id=$1 and doc_type='authorization'",
      [driver],
    );
    await assert.rejects(assignment(goodsMission), /GOODS_AUTHORIZATION/);
  } finally {
    await db.query("rollback");
  }
  await assignment(goodsMission);
  await db.query("update delivery_orders set status='cancelled' where id=$1", [
    goodsMission,
  ]);
  console.log(
    "OK marchandises • niveau, exclusion, autorisation expirée puis valide",
  );
  const shipments = [
    await mission(await order()),
    await mission(await order()),
    await mission(await order()),
  ];
  await assignment(shipments[0]);
  await race(
    (c) => assignment(shipments[1], c),
    (c) => assignment(shipments[2], c),
    1,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from delivery_orders where driver_id=$1 and status='driver_accepted'",
      [driver],
    ),
    2,
  );
  await db.query(
    "update delivery_orders set status='cancelled' where id=any($1)",
    [shipments],
  );
  console.log(
    "OK progression 1 vers 2 sous double contrôle, seuil et niveau de vérification, rapprochement",
  );
  await check();
  console.log(
    "OK paramètres et dette • 4 niveaux, contrôle indépendant, plafond, offre et attribution, fin de mission, échec, rejeu concurrent, paiement partiel, réactivation et solde nul",
  );
  if (process.argv.includes("--upgrade")) {
    const batch = await order(2300);
    const x = await mission(batch, shop, 1000, 100),
      y = await mission(batch, shop, 1000, 200);
    await db.query(
      "update orders set payment_method='cash_on_delivery',payment_status='cod_pending',cod_expected_amount=300 where id=$1",
      [batch],
    );
    const peer = await user();
    const peerDriver = await scalar(
      "insert into delivery_drivers(user_id,status,full_name,phone,is_available) values($1,'approved','Test B','0000000002',true) returning id",
      [peer],
    );
    await db.query(
      "insert into driver_vehicles(driver_id,vehicle_type,capacity_weight_kg,capacity_volume_m3) values($1,'velo',15,0.08)",
      [peerDriver],
    );
    await db.query(
      "insert into driver_documents(driver_id,doc_type,storage_path,status,expires_at) values($1,'id_card','private/test-b','approved',now()+interval '1 year')",
      [peerDriver],
    );
    for (const key of [x, y]) {
      if (key === x) await assignment(key);
      else
        await db.query(
          "update delivery_orders set driver_id=$1,status='driver_accepted' where id=$2",
          [peerDriver, y],
        );
      await db.query(
        "update delivery_orders set status='delivery_verification' where id=$1",
        [key],
      );
    }
    const collect =
      (id, amount, actor = driverUser) =>
      (c) =>
        scalar(
          "select trust_parcel_cash($1,$2,$3,$4,null)",
          [batch, id, actor, amount],
          c,
        );
    await assert.rejects(collect(x, 300)(db), /CASH_ACTOR_OR_AMOUNT/);
    await assert.rejects(collect(x, 100, buyer)(db), /CASH_ACTOR_OR_AMOUNT/);
    await race(collect(x, 100), collect(x, 100), 2);
    assert.equal(
      await scalar("select payment_status from orders where id=$1", [batch]),
      "cod_pending",
    );
    await assert.rejects(collect(y, 200)(db), /CASH_ACTOR_OR_AMOUNT/);
    await race(collect(y, 200, peer), collect(y, 200, peer), 2);
    assert.equal(
      await scalar(
        "select cod_amount::int from orders where id=$1 and payment_status='cod_collected'",
        [batch],
      ),
      300,
    );
    assert.equal(await due(), 10);
    assert.equal(
      await scalar("select due::int from trust_cash_exposure($1)", [
        peerDriver,
      ]),
      20,
    );
    assert.equal(
      await scalar("select cod_collected_by from orders where id=$1", [batch]),
      null,
    );
    await db.query(
      "update delivery_orders set status='delivered',delivered_at=now() where id=any($1)",
      [[x, y]],
    );
    await assert.rejects(
      db.query("update delivery_orders set driver_id=null where id=$1", [x]),
      /CASH_RECEIPT_IMMUTABLE/,
    );
    await check();
    console.log(
      "OK espèces 2 expéditions • double envoi par colis, 100 + 200, créances distinctes de 10 et 20",
    );
  }
  if (process.argv.includes("--rights"))
    await (
      await import("./trust-rights-cases.mjs")
    ).rights({ ...ctx, order, mission, reviewer, driver, driverUser });
}
