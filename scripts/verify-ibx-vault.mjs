import { test } from "node:test";
import assert from "node:assert/strict";
import {
  archiveKey,
  getArchive,
  putArchive,
  listArchives,
  deleteArchive,
} from "../cloudflare/ibx-ai/vault.mjs";
const id = () => crypto.randomUUID(),
  owner = id(),
  thread = id(),
  msg = id(),
  key = archiveKey(owner, thread, msg);
const prefix = "ibx-ai-private/" + owner + "/" + thread + "/";
const row = { owner, thread, id: msg, key, body: "test" };
test("vault rejects unsafe keys before touching R2", async () => {
  const calls = [];
  const e = { VAULT: new Proxy({}, { get: (_, op) => () => calls.push(op) }) };
  for (const bad of [
    key.slice(15),
    "../" + key,
    "/" + key,
    key + "/",
    key + "\n",
    key + "\0",
    key + "?a",
    key.toUpperCase(),
    key.replace("private/", "private-other/"),
    "ibx-ai-private/../orders/a",
    "ibx-ai-private/%2e%2e/",
    "ibx-ai-private/%252e%252e/",
    key.replaceAll("/", "\\"),
    key.replaceAll("/", "∕"),
    "https://site/" + key,
    {},
    [key],
    null,
    undefined,
  ]) {
    assert.throws(() => deleteArchive(e, bad));
    assert.throws(() => putArchive(e, { ...row, key: bad }));
    await assert.rejects(getArchive(e, { ...row, key: bad }));
    await assert.rejects(listArchives(e, bad, thread));
  }
  assert.throws(() => putArchive(e, { ...row, owner: id() }));
  await assert.rejects(getArchive(e, { ...row, thread: id() }));
  assert.deepEqual(calls, []);
});
test("scope never widens over pagination, cleanup or replay", async () => {
  const data = new Map([["legacy/private/file", "preserve"]]);
  const e = {
    VAULT: {
      put: (k, v) => data.set(k, v),
      get: (k) => ({ text: () => data.get(k) }),
      delete: (k) => data.delete(k),
      list: ({ prefix: p, cursor }) => {
        assert.equal(p, prefix);
        return cursor
          ? { objects: [{ key }], truncated: false }
          : { objects: [], truncated: true, cursor: "next" };
      },
    },
  };
  assert.equal(key, prefix + msg + ".txt");
  await putArchive(e, row);
  await putArchive(e, row);
  assert.equal(await getArchive(e, row), "test");
  assert.deepEqual(await listArchives(e, owner, thread), [key]);
  e.VAULT.list = () => ({ objects: [{ key: archiveKey(id(), thread, msg) }] });
  await assert.rejects(listArchives(e, owner, thread));
  await deleteArchive(e, key);
  assert.deepEqual([...data], [["legacy/private/file", "preserve"]]);
});
