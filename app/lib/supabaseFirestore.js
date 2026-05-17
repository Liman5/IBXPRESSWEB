import { requireSupabase } from "./supabaseClient";

export const db = {};

export function collection(_db, name) {
  return { type: "collection", name, constraints: [] };
}

export function doc(dbOrCollection, collectionNameOrId, maybeId) {
  if (maybeId) {
    return { type: "doc", collection: collectionNameOrId, id: maybeId };
  }
  if (dbOrCollection?.type === "collection") {
    return { type: "doc", collection: dbOrCollection.name, id: collectionNameOrId };
  }
  return { type: "doc", collection: String(collectionNameOrId), id: String(collectionNameOrId) };
}

export function where(field, operator, value) {
  return { type: "where", field, operator, value };
}

export function orderBy(field, direction = "asc") {
  return { type: "orderBy", field, direction };
}

export function query(collectionRef, ...constraints) {
  return { ...collectionRef, constraints };
}

export function serverTimestamp() {
  return new Date().toISOString();
}

export function arrayUnion(...values) {
  return { __arrayOp: "union", values };
}

export function arrayRemove(...values) {
  return { __arrayOp: "remove", values };
}

function applyConstraints(builder, constraints) {
  let out = builder;
  for (const c of constraints || []) {
    if (c.type === "where") {
      if (c.operator === "==") out = out.eq(c.field, c.value);
      if (c.operator === "!=") out = out.neq(c.field, c.value);
      if (c.operator === ">") out = out.gt(c.field, c.value);
      if (c.operator === ">=") out = out.gte(c.field, c.value);
      if (c.operator === "<") out = out.lt(c.field, c.value);
      if (c.operator === "<=") out = out.lte(c.field, c.value);
    }
    if (c.type === "orderBy") {
      out = out.order(c.field, { ascending: c.direction !== "desc" });
    }
  }
  return out;
}

function applyArrayOps(data, currentRow = {}) {
  const out = { ...data };
  for (const [k, v] of Object.entries(out)) {
    if (v && typeof v === "object" && v.__arrayOp) {
      const base = Array.isArray(currentRow[k]) ? currentRow[k] : [];
      if (v.__arrayOp === "union") {
        out[k] = [...new Set([...base, ...v.values])];
      }
      if (v.__arrayOp === "remove") {
        out[k] = base.filter((item) => !v.values.includes(item));
      }
    }
  }
  return out;
}

export async function addDoc(collectionRef, data) {
  const supabase = requireSupabase();
  const payload = { ...data };
  const { data: row, error } = await supabase
    .from(collectionRef.name)
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return { id: row.id, data: () => row };
}

export async function getDocs(refOrQuery) {
  const supabase = requireSupabase();
  const builder = applyConstraints(
    supabase.from(refOrQuery.name).select("*"),
    refOrQuery.constraints || []
  );
  const { data, error } = await builder;
  if (error) throw error;
  return {
    docs: (data || []).map((row) => ({
      id: row.id,
      data: () => row,
    })),
  };
}

export async function getDoc(docRef) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from(docRef.collection)
    .select("*")
    .eq("id", docRef.id)
    .maybeSingle();
  if (error) throw error;
  return {
    exists: () => !!data,
    data: () => data,
  };
}

export async function setDoc(docRef, data, options = {}) {
  const supabase = requireSupabase();

  let payload = { ...data, id: docRef.id };
  if (options.merge) {
    const current = await getDoc(docRef);
    payload = { ...(current.data() || {}), ...applyArrayOps(data, current.data() || {}), id: docRef.id };
  }

  const { error } = await supabase.from(docRef.collection).upsert(payload);
  if (error) throw error;
}

export async function updateDoc(docRef, data) {
  const supabase = requireSupabase();
  const current = await getDoc(docRef);
  const payload = applyArrayOps(data, current.data() || {});
  const { error } = await supabase.from(docRef.collection).update(payload).eq("id", docRef.id);
  if (error) throw error;
}

export async function deleteDoc(docRef) {
  const supabase = requireSupabase();
  const { error } = await supabase.from(docRef.collection).delete().eq("id", docRef.id);
  if (error) throw error;
}

export function onSnapshot(refOrQuery, callback) {
  let active = true;
  const emptySnapshot = { docs: [] };

  const refresh = async () => {
    try {
      const snapshot = await getDocs(refOrQuery);
      if (active) callback(snapshot);
    } catch (e) {
      console.error("onSnapshot error", e);
      if (active) callback(emptySnapshot);
    }
  };

  refresh();

  let supabaseClient;
  try {
    supabaseClient = requireSupabase();
  } catch (e) {
    console.warn("Supabase non configure, onSnapshot utilise un fallback local.");
    if (active) callback(emptySnapshot);
    return () => { active = false; };
  }

  const channel = supabaseClient
    .channel(`realtime-${refOrQuery.name}-${Date.now()}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: refOrQuery.name },
      () => refresh()
    )
    .subscribe();

  return () => {
    active = false;
    supabaseClient.removeChannel(channel);
  };
}
