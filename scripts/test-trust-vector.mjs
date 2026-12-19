import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const req = createRequire(
  new URL("../dist/trust-lab/package.json", import.meta.url),
);
const { PGlite } = req("pglite-vec");
const { vector } = req("pglite-vec/vector");
const db = new PGlite({ extensions: { vector } });
try {
  await db.exec(
    "create role authenticated; create table products(id uuid primary key); create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now(); return new;end$$;create function is_admin() returns boolean language sql as $$ select false $$;",
  );
  await db.exec(readFileSync("prisma/sql/78_ai_embeddings.sql", "utf8"));
  assert.equal(
    (await db.query("select '[1,0]'::vector <=> '[1,0]'::vector as distance"))
      .rows[0].distance,
    0,
  );
  console.log("OK 78 • extension vectorielle PostgreSQL isolée");
} finally {
  await db.close();
}
