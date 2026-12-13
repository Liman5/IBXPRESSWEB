"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import ProductCard, { CommercialLine } from "./ProductCard";
import {
  campaigns,
  defaults,
  filterCampaign,
} from "../../lib/products/campaigns";

export function Rail({ children, auto = true, step = 220 }) {
  const rail = useRef(null);
  useEffect(() => {
    const el = rail.current;
    if (!auto || !el) return;
    let pause = 0;
    const hold = () => {
      pause = Date.now() + 8000;
    };
    const timer = setInterval(() => {
      const rect = el.getBoundingClientRect();
      if (
        document.hidden ||
        rect.bottom <= 0 ||
        rect.top >= innerHeight ||
        el.matches(":hover,:focus-within") ||
        Date.now() < pause ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        return;
      el.scrollTo({
        left:
          el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
            ? 0
            : el.scrollLeft + step,
        behavior: "smooth",
      });
    }, 4800);
    el.addEventListener("pointerdown", hold);
    return () => {
      el.removeEventListener("pointerdown", hold);
      clearInterval(timer);
    };
  }, [auto, step]);
  return (
    <div
      ref={rail}
      className="pointer-events-auto flex gap-3 overflow-x-auto snap-x [scrollbar-width:none]"
    >
      {children}
    </div>
  );
}

export default function Campaigns({ scene, products }) {
  const [id, set] = useState(""),
    [category, filter] = useState(""),
    [sort, order] = useState(""),
    [page, go] = useState(1),
    [now, tick] = useState(Date.now);
  const dialog = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) tick(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);
  const configured = (scene.strips ?? []).filter((strip) => !["smxekv5aj","smxhqqebv","smxhqrpp8"].includes(strip.id) && (strip.kind ||
    !["nouvelle offre", "sélection de produits"].includes(String(strip.title ?? "").trim().toLocaleLowerCase("fr"))));
  const usedKinds = new Set(configured.map((entry) => entry.kind));
  const config = [...configured, ...defaults.filter((item) => item.kind !== "mix" && !usedKinds.has(item.kind))];
  const groups = campaigns(products, config, now);
  const orderGroups = (kinds) => kinds.map((kind) => groups.find((item) => item.kind === kind)).filter(Boolean);
  const shops = orderGroups(["shock", "best", "rating", "fresh", "exclusive", "shipping", "flash"]);
  const banners = orderGroups(["deals", "shipping", "flash", "gadgets"]);
  const current = groups.find((c) => c.id === id);
  const items = filterCampaign(current?.products ?? [], category, sort);
  useEffect(() => {
    if (!current) dialog.current?.close();
  }, [current]);
  const open = (campaign) => {
    if (campaign.external) { window.location.assign(campaign.external); return; }
    set(campaign.id); go(1); order(""); filter("");
    dialog.current?.showModal();
  };
  const visual = (c, large = false) => (
    <div
      className="relative isolate rounded-2xl overflow-hidden p-2 text-white"
      style={{ background: "linear-gradient(120deg," + c.tone + ",#231b42)" }}
    >
      {c.image && (
        <img
          src={c.image}
          alt=""
          className="absolute inset-0 -z-10 w-full h-full object-cover opacity-70"
        />
      )}
      <CommercialLine
        items={[{ theme: c.theme, text: c.title, special: true }]}
        animate={c.animate !== false}
      />
      {large ? (
        <h2 className="font-bold p-3">
          {c.subtitle || c.title} · {items.length} articles
        </h2>
      ) : (
        <div className="flex gap-2 mt-2 h-14 items-center justify-between text-xs font-semibold">
          {!c.external && c.products.length >= 2 ? (
            c.products
              .slice(0, 3)
              .map((p) => (
                <img
                  key={p.id}
                  src={p.image || p.images[0]}
                  className="min-w-0 flex-1 h-full object-contain bg-white rounded-lg"
                  alt={p.name}
                />
              ))
          ) : (
            <span>{c.subtitle || "Voir la sélection"}</span>
          )}
          <span>›</span>
        </div>
      )}
    </div>
  );
  return (
    <>
      {shops.length > 0 && <div className="grid auto-cols-[minmax(172px,1fr)] grid-flow-col gap-2 overflow-x-auto pb-2">
        {shops.map((campaign) => (
          <button key={campaign.id} type="button" className="rounded-2xl bg-white p-2 text-left shadow-sm sm:p-3"
            onClick={() => open(campaign)}>
            <p className="text-sm font-black sm:text-base" style={{color:campaign.tone}}>{campaign.title}</p>
            <p className="text-[10px] text-slate-600">{campaign.subtitle || ({shock:"Les meilleures remises",best:"Les plus populaires",rating:"Produits appréciés",fresh:"Les derniers arrivages",exclusive:"Les offres exclusives",shipping:"Produits éligibles",flash:"Offres en cours"}[campaign.kind])}</p>
            <div className="my-2 flex gap-1">
              {campaign.products.slice(0,2).map((product) => <img key={product.id} src={product.image || product.images?.[0]} alt={product.name} className="h-14 w-[48%] rounded-lg bg-white object-contain sm:h-24" />)}
            </div>
            <span className="block rounded-full px-1 py-1 text-center text-[10px] font-bold text-white sm:text-xs" style={{backgroundColor:campaign.tone}}>Voir les produits ›</span>
          </button>
        ))}
      </div>}
      {banners.length > 0 && <div className="flex gap-2 overflow-x-auto pt-1">
        {banners.map((campaign) => <button key={campaign.id} type="button" className="min-w-44 min-h-20 flex-1 rounded-xl bg-white p-2 text-left" onClick={() => open(campaign)}>
          <CommercialLine items={[{theme:campaign.theme,text:campaign.title,special:true}]} animate={campaign.animate !== false} />
        </button>)}
      </div>}
      <dialog
        ref={dialog}
        onClose={() => set("")}
        className="pointer-events-auto m-auto w-[96vw] max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl p-4 backdrop:bg-black/50"
      >
        {current && (
          <>
            <button
              className="mb-3 text-orange-700 font-semibold"
              onClick={() => dialog.current.close()}
            >
              ‹ International
            </button>
            {visual(current, true)}
            <div className="flex flex-wrap gap-3 py-4 text-sm">
              <select
                aria-label="Catégorie"
                value={category}
                onChange={(e) => {
                  filter(e.target.value);
                  go(1);
                }}
              >
                <option value="">Toutes les catégories</option>
                {[
                  ...new Set(
                    current.products.map((p) => p.category).filter(Boolean),
                  ),
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <select
                aria-label="Trier"
                value={sort}
                onChange={(e) => {
                  order(e.target.value);
                  go(1);
                }}
              >
                <option value="">Sélection</option>
                <option value="price">Prix croissant</option>
                <option value="rating">Mieux notés</option>
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {items.slice((page - 1) * 12, page * 12).map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
            <div className="flex justify-between py-3">
              <button disabled={page <= 1} onClick={() => go(page - 1)}>
                Précédent
              </button>
              {page} / {Math.ceil(items.length / 12)}
              <button
                disabled={page * 12 >= items.length}
                onClick={() => go(page + 1)}
              >
                Suivant
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
