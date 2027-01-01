// VAULT is shared. This module is the only entry point to object storage.
// No input is decoded, resolved as a URL, or normalized as a filesystem path.
const root = "ibx-ai-private/";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validId = (x) =>
  typeof x === "string" && x.length === 36 && uuid.test(x);
function scope(owner, thread) {
  if (!validId(owner) || !validId(thread)) throw Error("archive scope");
  return root + owner + "/" + thread + "/";
}
export function archiveKey(owner, thread, id) {
  if (!validId(id)) throw Error("archive id");
  return scope(owner, thread) + id + ".txt";
}
function validate(key) {
  if (typeof key !== "string" || !key.startsWith(root))
    throw Error("archive prefix");
  const parts = key.slice(root.length).split("/");
  if (
    parts.length !== 3 ||
    archiveKey(parts[0], parts[1], parts[2].slice(0, 36)) !== key
  )
    throw Error("archive path");
  return key;
}
function owned(row) {
  if (archiveKey(row.owner, row.thread, row.id) !== row.key)
    throw Error("archive ownership");
  return row.key;
}
export const putArchive = (e, row) =>
  e.VAULT.put(owned(row), row.body, {
    httpMetadata: {
      contentType: "text/plain; charset=utf-8",
      cacheControl: "private, no-store",
    },
  });
export const getArchive = async (e, row) =>
  await (await e.VAULT.get(owned(row)))?.text();
export const deleteArchive = (e, key) => e.VAULT.delete(validate(key));
// Restricted to a single thread. No free-form prefix or continuation cursor from HTTP.
export async function listArchives(e, owner, thread) {
  const prefix = scope(owner, thread);
  let cursor;
  const keys = [];
  do {
    const page = await e.VAULT.list({ prefix, cursor, limit: 100 });
    for (const { key } of page.objects) {
      if (!validate(key).startsWith(prefix)) throw Error("archive ownership");
      keys.push(key);
    }
    if (page.truncated && (!page.cursor || page.cursor === cursor))
      throw Error("cursor");
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}
