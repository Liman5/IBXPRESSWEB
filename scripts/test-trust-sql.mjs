import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = createRequire(
  new URL("../dist/livraison-tools/package.json", import.meta.url),
)("@electric-sql/pglite");
const db = new PGlite();
const uuid = (i) => "00000000-0000-4000-a000-" + String(i).padStart(12, "0");
const [owner, editor, viewer] = [1, 2, 3].map(uuid);
const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
const edit = async (actor, action, input) =>
  (
    await rows(
      "select trust_edit($1,$2,$3) id",
      actor,
      action,
      JSON.stringify(input),
    )
  )[0].id;
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create table admins(user_id uuid primary key,is_active boolean,level text,permissions text[]);
 insert into admins values('${owner}',true,'owner','{}'),('${editor}',true,'operations','{trust.edit}'),('${viewer}',false,'owner','{}');
 create table orders(id uuid primary key);create table delivery_orders(id uuid primary key);create table delivery_disputes(id uuid primary key);`);
  await db.exec(readFileSync("prisma/sql/163_trust_legal.sql", "utf8"));
  const draft = {
    slug: "test",
    title: "Essai",
    body: "# Titre\n## Article\nTest",
    category: "Test",
    features: ["all"],
    audience: ["all"],
    summary: "Démo",
    acceptance: true,
  };
  await assert.rejects(edit(viewer, "create", draft));
  await assert.rejects(edit(editor, "operator", {}));
  await edit(owner, "operator", {
    revision: 0,
    details: {
      name: "Demo",
      address: "Test",
      ifu: "Test",
      rccm: "Test",
      contact: "Test",
      authorizations: "Test",
    },
  });
  const id = await edit(editor, "create", draft);
  const act = (action, revision, more = {}, actor = owner) =>
    edit(actor, action, { id, revision, ...more });
  await act("edit", 1, draft, editor);
  await assert.rejects(act("edit", 1, draft, editor));
  await act("submit", 2, {}, editor);
  await assert.rejects(act("approve", 3, { reference: "test" }, editor));
  await assert.rejects(act("publish", 3));
  await act("approve", 3, { reference: "test" });
  await assert.rejects(act("publish", 4, { effective: "2020-01-01" }));
  assert.equal((await rows("select * from trust_current")).length, 0);
  await act("publish", 4);
  const [v] = await rows("select * from trust_current");
  assert.equal(v.fingerprint.length, 64);
  await assert.rejects(
    rows("update trust_versions set title='x'"),
    /immutable/,
  );
  await assert.rejects(act("edit", 5, draft));
  const accept = (hash) =>
    rows("select trust_accept($1,$2,$3,'web')::text at", viewer, id, hash);
  await assert.rejects(accept("fake"));
  assert.deepEqual(await accept(v.fingerprint), await accept(v.fingerprint));
  await assert.rejects(rows("delete from trust_acceptances"), /immutable/);
  for (const table of ["orders", "delivery_orders", "delivery_disputes"])
    await rows("insert into " + table + " values(gen_random_uuid())");
  assert.equal((await rows("select * from trust_bindings")).length, 3);
  const next = await edit(editor, "create", { ...draft, body: "Autre" });
  await edit(editor, "submit", { id: next, revision: 1 });
  await edit(owner, "approve", { id: next, revision: 2, reference: "visa" });
  await edit(owner, "publish", {
    id: next,
    revision: 3,
    effective: "2099-01-01",
  });
  assert.equal((await rows("select id from trust_current"))[0].id, id);
  await act("archive", 5);
  assert.equal((await rows("select * from trust_current")).length, 0);
  await assert.rejects(accept(v.fingerprint));
  assert.equal(
    (
      await rows(
        "select v.body from trust_acceptances a join trust_versions v on v.id=a.version_id",
      )
    )[0].body,
    draft.body,
  );
  await db.exec("set role authenticated");
  await assert.rejects(
    rows("select * from trust_versions"),
    /permission denied/,
  );
  await assert.rejects(edit(owner, "create", draft), /permission denied/);
  await db.exec("reset role");
  console.log(
    "OK • 163 • droits, brouillons, révisions, visa, publication, acceptation, trois liaisons, historique, archivage",
  );
} catch (e) {
  console.error(e.message, e.where, e.detail, e.position);
  process.exitCode = 1;
} finally {
  await db.close();
}
