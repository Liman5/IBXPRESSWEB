"use client";
import { useState, useEffect } from "react";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useAuth } from "../../lib/AuthContext";
export async function request(data) {
  const post = typeof data !== "string";
  const token = post && data.op === "click" ? null : await getAccessToken();
  const r = await fetch("/api/affiliation" + (post ? "" : data), {
    method: post ? "POST" : "GET",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: post ? JSON.stringify(data) : undefined,
  });
  const res = await r.json();
  if (!r.ok || !res.ok) throw Error(res.error || "Action indisponible.");
  return res.data;
}
export async function requestTest(data) {
  const token=await getAccessToken();
  const r=await fetch("/api/affiliation/test",{method:data?"POST":"GET",cache:"no-store",
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body:data?JSON.stringify({...data,confirm:true}):undefined});
  const result=await r.json();
  if(!r.ok||!result.ok)throw Error(result.error||"Simulation indisponible.");
  return result.data;
}
export function url(product, link) {
  return (
    location.origin +
    "/marketplace/product/" +
    encodeURIComponent(product) +
    "?aff=" +
    encodeURIComponent(link)
  );
}
const storage = "ibx.affiliate.clicks";
const load = () =>
  JSON.parse(localStorage.getItem(storage) || "[]")
    .filter((x) => Date.parse(x.expires) > Date.now())
    .slice(-24);
async function claimPending() {
  for (const x of load()) {
    try {
      await request({ ...x, op: "claim" });
      localStorage.setItem(
        storage,
        JSON.stringify(load().filter((p) => p.receipt !== x.receipt)),
      );
    } catch {}
  }
}
export function Attribution() {
  const { user } = useAuth() || {};
  useEffect(() => {
    if (!user) return;
    const run = () => claimPending().catch(() => {});
    run();
    window.addEventListener("online", run);
    window.addEventListener("ibx-click", run);
    return () => {
      window.removeEventListener("online", run);
      window.removeEventListener("ibx-click", run);
    };
  }, [user]);
  return null;
}
export function AffiliateTools({ product }) {
  const { user } = useAuth() || {};
  const [q, set] = useState(null),
    [message, say] = useState(""),
    [open, deep] = useState("");
  useEffect(() => {
    let live = true;
    const link = new URLSearchParams(location.search).get("aff");
    if (link && /^[0-9a-f-]{36}$/i.test(link)) {
      deep("ibxpress://product/" + product + "?aff=" + link);
      (async () => {
        const visitor =
          localStorage.getItem("ibx.affiliate.visitor") || crypto.randomUUID();
        localStorage.setItem("ibx.affiliate.visitor", visitor);
        const x = { product, link, visitor },
          proof = await request({ ...x, op: "click" });
        if (proof.receipt) {
          localStorage.setItem(
            storage,
            JSON.stringify([
              ...load().filter((p) => p.product !== product),
              { ...x, ...proof },
            ]),
          );
          window.dispatchEvent(new Event("ibx-click"));
        }
      })().catch(() => {});
    } else deep("");
    set(null);
    say("");
    if (user)
      request("?product=" + product)
        .then((p) => {
          if (live) set(p);
          if(live&&p?.eligible)void request({op:"link",product}).then(x=>{if(live)set({...p,href:url(product,x.link)})}).catch(()=>{});
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [product, user]);
  async function doIt(op) {
    try {
      const { link } = await request({ op:op==="share"?"link":op, product });
      if(op==="share"&&navigator.share){await navigator.share({url:url(product,link)});void import("../benefits/Smart").then(m=>m.signal("share",product,"affiliate")).catch(()=>{});return}
      if (op !== "save") {
        const href = url(product, link);
        try {
          await navigator.clipboard.writeText(href);
          say("Lien copié.");
        } catch {
          say(href);
        }
      } else say("Produit enregistré.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <>
      {open && (
        <a className="block text-sm font-semibold text-orange-700" href={open}>
          Ouvrir ce produit dans l’application IBXpress
        </a>
      )}
      {q?.eligible && (
        <aside className="my-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-stone-900">
          <a href="/affiliation" className="font-bold">
            Mon espace affilié →
          </a>
          <p>
            {q.href&&<input readOnly aria-label="Mon lien personnel" className="w-full p-2 my-2 rounded-lg" value={q.href} onFocus={e=>e.target.select()}/>}
            Commission potentielle de {q.potential.toLocaleString("fr-FR")} F
            CFA · {q.rate} % · {q.stock} en stock
            {q.referenceFee!=null&&<small className="block">Prix actuel {Number(q.price).toLocaleString("fr-FR")} FCFA · base partageable {Number(q.referenceFee).toLocaleString("fr-FR")} FCFA ({q.referenceRate} %) · part {q.share} %. Le prix de la variante, coupons, remises et retours déterminent le montant final. {q.preproduction?"Non retirable.":""}</small>}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-stone-900 px-3 py-2 text-white"
              onClick={() => doIt("link")}
            >
              Copier mon lien d’affiliation
            </button>
            <button className="rounded-lg bg-emerald-800 px-3 py-2 text-white" onClick={()=>doIt("share")}>Partager</button>
            <button
              className="rounded-lg bg-white px-3 py-2"
              onClick={() => doIt("save")}
            >
              Ajouter à mon espace affilié
            </button>
          </div>
          <span className="break-all" role="status">
            {message}
          </span>
        </aside>
      )}
    </>
  );
}
