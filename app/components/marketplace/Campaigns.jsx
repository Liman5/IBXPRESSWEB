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
  const config = scene.strips?.length ? [...scene.strips] : [...defaults];
  if (scene.cardsSource === "manual" && scene.cards?.length)
    config.unshift({
      id: "pinned",
      kind: "mix",
      title: "Sélection internationale",
      manual: true,
      productIds: scene.cards.map((c) => c.productId),
    });
  const groups = campaigns(products, config, now);
  const current = groups.find((c) => c.id === id);
  const items = filterCampaign(current?.products ?? [], category, sort);
  useEffect(() => {
    if (!current) dialog.current?.close();
  }, [current]);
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
      <Rail auto={!id && groups.every((c) => c.autoScroll !== false)}>
        {groups.map((c) =>
          c.external ? (
            <Link
              key={c.id}
              className="w-52 shrink-0 snap-start"
              href={c.external}
            >
              {visual(c)}
            </Link>
          ) : (
            <button
              key={c.id}
              className="w-52 shrink-0 snap-start"
              onClick={() => {
                set(c.id);
                go(1);
                order("");
                filter("");
                dialog.current.showModal();
              }}
            >
              {visual(c)}
            </button>
          ),
        )}
      </Rail>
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
