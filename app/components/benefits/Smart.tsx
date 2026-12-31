"use client";
const storage = {
  getItem: async (k: string) => sessionStorage.getItem(k),
  setItem: async (k: string, v: string) => sessionStorage.setItem(k, v),
  removeItem: async (k: string) => sessionStorage.removeItem(k),
};
import { useEffect, useState, useMemo } from "react";
import { request, useUser, usePage, Box, Label, Tap } from "./marketKit";
import { keyword } from "../../lib/smart/engine";
const seed = Math.random().toString(36).slice(2);
let scope = "",
  enabled = false,
  personal = false,
  timer: ReturnType<typeof setTimeout> | undefined;
const seen = new Map<string, number>();
const pending = new Map<string, any>();
const guest = new Map<string, number>();
function clear() {
  pending.clear();
  guest.clear();
  seen.clear();
  personal = false;
  enabled = false;
  clearTimeout(timer);
  timer = undefined;
}
export function signal(
  kind: string,
  product?: string,
  place = "home",
  query = "",
) {
  if (!enabled) return;
  const term = keyword(query);
  if (!product && !term) return;
  if (!scope) {
    if (
      product &&
      ["click", "favorite", "cart"].includes(kind) &&
      guest.size < 100
    )
      guest.set(product, (guest.get(product) || 0) + 1);
    return;
  }
  if (!personal) return;
  const id = [kind, product, term].join(".");
  if (Date.now() - (seen.get(id) || 0) < 60000) return;
  if (seen.size >= 500) seen.clear();
  seen.set(id, Date.now());
  pending.set(id, { kind, product, place, term });
  if (!timer) timer = setTimeout(flush, 2000);
  if (pending.size >= 40) flush();
}
function flush() {
  clearTimeout(timer);
  timer = undefined;
  const events = [...pending.values()].slice(0, 40);
  pending.clear();
  if (personal && scope && events.length)
    void request("smart", { op: "events", owner: scope, events }).catch(
      () => {},
    );
}
export function useQueryEvent(query: string, count: number, loading: boolean) {
  useEffect(() => {
    if (!query || loading) return;
    const t = setTimeout(
      () => signal(count ? "search" : "empty", undefined, "search", query),
      900,
    );
    return () => clearTimeout(t);
  }, [query, count, loading]);
}
export function useSmart(items: any[], discover = false) {
  const uid = useUser() || "";
  const ids = items
    .map((p) => String(p.id))
    .filter((id) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    .slice(0, 240);
  const key = ids.join(",");
  const [state, set] = useState<{ uid: string; order: string[] }>();
  usePage(() => {
    let live = true;
    if (scope !== uid) {
      clear();
      scope = uid;
    }
    if (!key) return;
    const cache = "smart.order.1." + uid + (discover ? ".home" : "");
    const save = (order: string[]) => {
      if (live) set({ uid, order });
    };
    void (async () => {
      try {
        const config = await request("smart");
        if (!live) return;
        enabled = config.enabled;
        personal = config.personal;
        if (!enabled) {
          save([]);
          await storage.removeItem(cache);
          return;
        }
        const res = await request("smart", {
          op: "feed",
          discover,
          ids: key.split(","),
          seed,
        });
        if (!live) return;
        const order: string[] = Array.isArray(res.ids) ? res.ids : [];
        if (!uid && guest.size) {
          const preferred = new Set(
            items.filter((x) => guest.has(String(x.id))).map((x) => x.category),
          );
          const match = new Set(
            items
              .filter((x) => preferred.has(x.category))
              .map((x) => String(x.id)),
          );
          order.sort((a, b) => Number(match.has(b)) - Number(match.has(a)));
        }
        save(order);
        if (uid)
          await storage.setItem(
            cache,
            JSON.stringify({ order, at: Date.now() }),
          );
      } catch {
        try {
          const old = JSON.parse((await storage.getItem(cache)) || "null");
          if (
            uid &&
            old &&
            Array.isArray(old.order) &&
            Date.now() - old.at < 86400000
          )
            save(old.order);
        } catch {}
      }
    })();
    return () => {
      live = false;
      flush();
    };
  }, [uid, key]);
  return state && state.uid === uid ? state.order : EMPTY;
}
const EMPTY: string[] = [];
export function arrange<T extends { id: string }>(items: T[], ids: string[]) {
  if (!ids.length) return items;
  const order = new Map(ids.map((id, i) => [id, i]));
  return [...items].sort(
    (a, b) =>
      (order.get(String(a.id)) ?? 999) - (order.get(String(b.id)) ?? 999),
  );
}
export function Preferences() {
  const uid = useUser();
  const [cfg, set] = useState<any>(),
    [msg, say] = useState("");
  usePage(() => {
    let live = true;
    set(null);
    if (uid)
      request("smart")
        .then((c) => {
          if (live && c.version) set(c);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [uid]);
  if (!uid || !cfg) return null;
  async function choice(p: boolean, a: boolean, reset = false,reminder=a&&!!cfg.reminder) {
    try {
      await request("smart", { op: "choice", personal: p, alerts: a, reset, reminder });
      clear();
      await storage.removeItem("smart.order.1." + uid);
      await storage.removeItem("smart.order.1." + uid + ".home");
      set({ ...cfg, personal: p, alerts: a,reminder });
      say(
        reset ? "Historique de recommandations effacé." : "Choix enregistré.",
      );
    } catch {
      say("Enregistrement indisponible. Réessayez.");
    }
  }
  return (
    <Box
      style={{
        marginHorizontal: 12,
        padding: 12,
        gap: 10,
        backgroundColor: "#fff5e8",
        borderRadius: 14,
      }}
    >
      <Label style={{ fontWeight: "900" }}>Mes recommandations</Label>
      <Label>
        Utiliser mes recherches de produits et mes interactions pour adapter la
        sélection. Les alertes Preview sont réservées aux appareils de test autorisés.
      </Label>
      <Tap onPress={() => choice(!cfg.personal, false)}>
        <Label>
          {cfg.personal ? "Désactiver" : "Activer"} la personnalisation
        </Label>
      </Tap>
      {cfg.personal && (
        <Tap onPress={() => choice(true, !cfg.alerts)}>
          <Label>
            {cfg.alerts ? "Couper" : "Autoriser"} les alertes de recommandations
          </Label>
        </Tap>
      )}
      {cfg.alerts&&<Tap onPress={()=>choice(true,true,false,!cfg.reminder)}><Label>{cfg.reminder?"Couper":"Activer"} le rappel quotidien IBX Coins</Label></Tap>}
      <Tap onPress={() => choice(false, false, true)}>
        <Label>Effacer et désactiver mes préférences</Label>
      </Tap>
      {!!msg && <Label>{msg}</Label>}
    </Box>
  );
}

export function useDiscovery<T extends { id: string }>(
  items: T[],
  order: string[],
  load: (ids: string[]) => Promise<T[]>,
) {
  const [page, set] = useState<{
    order: string[];
    cursor: string;
    extra: T[];
  }>();
  const [pending, wait] = useState(false);
  const current = page?.order === order ? page : null;
  const cursor = current?.cursor || "";
  const at = cursor ? order.indexOf(cursor) + 1 : 0;
  const hasMore = at < order.length;
  async function next() {
    if (!hasMore || pending) return;
    wait(true);
    const window = order.slice(at, at + 24);
    const known = new Set(
      [...items, ...(current?.extra || [])].map((p) => p.id),
    );
    const missing = window.filter((id) => !known.has(id));
    try {
      const rows = missing.length ? await load(missing) : [];
      set({
        order,
        cursor: window[window.length - 1],
        extra: [
          ...(current?.extra || []),
          ...rows.filter((p) => missing.includes(p.id)),
        ],
      });
    } catch {
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (order.length && !cursor && !pending) void next();
  }, [order]);
  const merged = useMemo(
    () => [
      ...new Map(
        [...(current?.extra || []), ...items].map((p) => [p.id, p]),
      ).values(),
    ],
    [current, items],
  );
  const visible = useMemo(() => {
    if (!at || !hasMore) return merged;
    const loaded = new Set(order.slice(0, at));
    const rows = merged.filter(p => loaded.has(p.id));
    return rows.length ? rows : merged;
  }, [merged, order, at, hasMore]);
  return { merged, visible, next, pending, hasMore };
}

export function useServerSearch<T extends {id:string}>(query:string,local:T[],load:(ids:string[])=>Promise<T[]>){
 const [page,set]=useState<{q:string;rows:T[];offset:number;more:boolean}>();
 const [pending,wait]=useState(false);
 const q=query.trim().slice(0,70);
 const [step,move]=useState({q:"",offset:0});
 const offset=q===step.q?step.offset:0;
 useEffect(()=>{
  if(q.length<2){wait(false);return}
  let live=true;
  wait(true);
  const timer=setTimeout(async()=>{
   try{
    const {items}=await request("smart",{op:"find",query:q,offset});
    if(!live)return;
    const ids:string[]=items.map((x:any)=>x.id);
    const rows=ids.length?arrange(await load(ids),ids):[];
    if(live)set(prev=>({q,rows:[...(offset&&prev?.q===q?prev.rows:[]),...rows],offset:offset+ids.length,more:ids.length===24&&offset<3600}));
   }catch{}finally{if(live)wait(false)}
  },400);
  return ()=>{live=false;clearTimeout(timer)};
 },[q,offset]);
 const active=page?.q===q?page:null;
 const rows=useMemo(()=>active?[...new Map([...active.rows,...local].map(p=>[p.id,p])).values()]:local,[active,local]);
 const matches=useMemo(()=>new Set(active?.rows.map(x=>x.id)),[active]);
 return {rows,matches,pending,more:active?.more,next:()=>active&&move({q,offset:active.offset})};
}
