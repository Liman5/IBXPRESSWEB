import { objects, diff, report } from "./trust-catalog.mjs";
// Ce lanceur ne cible que son propre cluster jetable dans dist. Aucun accès Supabase.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
const lab = resolve("dist/trust-lab");
const { Client } = createRequire(join(lab, "package.json"))("pg");
const bin = join(lab, "node_modules/@embedded-postgres/windows-x64/native/bin");
const data = join(lab, "isolated-pg"),
  pwd = join(lab, "local-only.pw");
const port = 55943,
  host = "127.0.0.1",
  user = "ibx_test";
function run(name, ...args) {
  const p = spawnSync(join(bin, name + ".exe"), args, {
    windowsHide: true,
    stdio: name === "pg_ctl" ? "ignore" : "pipe",
    encoding: "utf8",
    timeout: 45000,
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: bin + ";" + process.env.SystemRoot + "\\System32",
      TEMP: lab,
      TMP: lab,
      LC_ALL: "C",
    },
  });
  if (p.status) throw Error(p.stdout + p.stderr);
  if (p.error) throw p.error;
}
function boot() {
  if (!existsSync(pwd))
    writeFileSync(pwd, randomBytes(32).toString("hex") + "\n", { flag: "wx" });
  if (!existsSync(join(data, "PG_VERSION")))
    run(
      "initdb",
      "-D",
      data,
      "-U",
      user,
      "--locale=C",
      "-E",
      "UTF8",
      "--auth=scram-sha-256",
      "--pwfile=" + pwd,
      "--no-sync",
    );
  if (!existsSync(join(data, "postmaster.pid")))
    run(
      "pg_ctl",
      "start",
      "-D",
      data,
      "-o",
      "-h " +
        host +
        " -p " +
        port +
        " -c wal_level=logical -c shared_buffers=24MB",
      "-l",
      join(lab, "server.log"),
      "-w",
    );
}
async function connection(database) {
  const c = new Client({
    database,
    port,
    user,
    host,
    password: readFileSync(pwd, "utf8").trim(),
    ssl: false,
    connectionTimeoutMillis: 5000,
    statement_timeout: 25000,
    lock_timeout: 8000,
  });
  await c.connect();
  const dir = (await c.query("show data_directory")).rows[0].data_directory;
  if (resolve(dir).toLowerCase() !== data.toLowerCase())
    throw Error("Serveur inattendu");
  return c;
}
const file = (n) => "prisma/sql/" + n;
export async function runLab() {
  boot();
  const root = await connection("postgres");
  const name = "trust_" + randomBytes(6).toString("hex");
  try {
    for (const role of [
      "anon",
      "authenticated",
      "service_role",
      "supabase_admin",
      "authenticator",
    ]) {
      if (
        !(await root.query("select 1 from pg_roles where rolname=$1", [role]))
          .rowCount
      )
        await root.query(
          "create role " + role + (role === "service_role" ? " bypassrls" : ""),
        );
    }
    await root.query("create database " + name);
  } finally {
    await root.end();
  }
  const db = await connection(name);
  const connect = () => connection(name);
  try {
    await db.query(`create schema auth;create schema extensions;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
 create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('test.role',true),''),current_user::text)$$;
 create table auth.users(id uuid primary key default gen_random_uuid(), email text,phone text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now());
 grant usage on schema auth to anon,authenticated,service_role;
 grant usage on schema public to anon,authenticated,service_role;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 alter default privileges in schema public grant all on sequences to service_role;
 create publication supabase_realtime;`);
    let files = readdirSync("prisma/sql")
      .filter((x) => /^\d+_.*\.sql$/.test(x))
      .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
    if(process.argv.includes("--installed-order")){const i=files.findIndex(f=>f.startsWith("209_"));if(i>=0)files.push(...files.splice(i,1));}
    const done = [],
      issues = [],
      excluded = [];
    let prior;
    const changes = new Map();
    const inventory =
      process.argv.includes("--inventory") &&
      !process.argv.includes("--without-legacy-reconciliation");
    for (const f of files) {
      if (parseInt(f) === 163 && process.argv.includes("--upgrade")) {
        const before = await db.query(
          readFileSync("scripts/trust-sql/preflight.sql", "utf8"),
        );
        if (!before[1].rows[0].invoice_rpc) throw Error("144 absente");
        const repair = readFileSync(
          "scripts/trust-sql/installed-10.sql",
          "utf8",
        );
        await db.query(repair);
        await db.query(repair);
        console.log(
          "OK précontrôle 162, reprise incrémentale 10 rejouée deux fois",
        );
      }
      if (inventory && parseInt(f) === 163) prior = await objects(db);
      let sql = readFileSync(file(f), "utf8").replace(/^\uFEFF/, "");
      if (parseInt(f) === 144 && process.argv.includes("--upgrade")) {
        sql = sql.replace(
          /fee := case when inv\.currency='XOF'.*?end;/s,
          "fee := least(round(charge_amount * p_fee_percent / 100, 2), charge_amount - 0.01);",
        );
        if (sql.includes("fee := case when inv.currency"))
          throw Error("Fixture 144");
      }
      if (parseInt(f) === 73) {
        if (!process.argv.includes("--without-legacy-reconciliation")) {
          excluded.push(f);
          continue;
        }
        // Variante de l'installation historique optionnelle sur base neuve de test uniquement.
        sql = sql.replace(/^#optionnel.*$/m, "");
      }
      if (parseInt(f) === 78) {
        excluded.push(f);
        continue;
      }
      try {
        await db.query(sql);
        done.push(f);
        if (prior) {
          const current = await objects(db);
          diff(prior, current, f, changes);
          prior = current;
        }
      } catch (e) {
        await db.query("rollback");
        const detail = [
          f,
          e.code,
          e.message,
          sql.slice(0, Number(e.position)).split("\n").length,
          e.where?.slice(0, 100),
        ];
        issues.push(detail);
        if (issues.length < 7 || parseInt(f) >= 163)
          console.log(detail.join(" "));
      }
    }
    console.log({
      ok: done.length,
      total: files.length,
      fail: issues.length,
      excluded,
    });
    writeFileSync(
      join(lab, "replay.json"),
      JSON.stringify({ done, issues, excluded }, null, 2),
    );
    if (issues.length) process.exitCode = 1;
    else if (inventory) report(changes);
    if (process.argv.includes("--grants")) {
      const { rows } = await db.query(
        "select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v') and not relrowsecurity and has_table_privilege('authenticated',oid,'select') order by 1",
      );
      console.log(
        "Tables et vues à examiner",
        rows.map((x) => x.relname).join(","),
      );
    }
    if (process.argv.includes("--audit")) {
      const { rows } = await db.query(
        `select proname from pg_proc where pronamespace='public'::regnamespace and prosecdef and has_function_privilege('authenticated',oid,'execute') and prorettype<>'trigger'::regtype order by 1`,
      );
      console.log(
        "security definer clients",
        rows.map((r) => r.proname).join(","),
      );
    }
    if (!issues.length && process.argv.includes("--commerce-checks")) {
      for (const file of ["preflight", "postflight"]) {
        const results = await db.query(readFileSync(`docs/commerce/${file}.sql`, "utf8"));
        const warnings = results.flatMap(result => result.rows).filter(
          row => row.present === false || row.acces_client_indesirable || row.montant_centralise === false
        );
        if (warnings.length) throw new Error(JSON.stringify(warnings));
        console.log(file, "OK");
      }
    }
    if(!issues.length && process.argv.includes("--benefits")) await (await import("./verify-benefits.mjs")).verifyBenefits(db,connect);
    if(!issues.length && process.argv.includes("--smart")) await (await import("./verify-smart.mjs")).verifySmart(db);
    if (!issues.length && process.argv.includes("--affiliation"))
      await (await import("./verify-affiliation.mjs")).verifyAffiliation(db, connect);
    if (!issues.length && process.argv.includes("--sales-commissions")) await (await import("./verify-sales-commissions.mjs")).verifySalesCommissions(db,connect);
    if (process.argv.includes("--scenarios"))
      await (await import("./trust-lab-cases.mjs")).scenarios(db, connect);
  } finally {
    await db.end();
  }
}
if (process.argv.includes("--stop"))
  run("pg_ctl", "stop", "-D", data, "-m", "fast", "-w");
else
  runLab().catch((e) => {
    console.error(
      e.message,
      e.where,
      e.stack
        ?.split("\n")
        .filter((x) => x.includes("scripts/"))
        .slice(0, 3),
    );
    process.exitCode = 1;
  });
