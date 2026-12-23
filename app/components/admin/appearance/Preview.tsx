import { useState, useEffect, useRef, type CSSProperties } from "react";
import {
  remaining,
  totals,
  positions,
  type Draft,
  type Asset,
  type Offer,
} from "../../../lib/appearance/model";
import { lettering } from "../../../lib/appearance/art";
import s from "./studio.module.css";

function Countdown({ end }: { end: string }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <b className={s.clock}>{end ? remaining(end, now) : "Fin à définir"}</b>
  );
}
function Heading({ d }: { d: Draft }) {
  const text = lettering(d);
  return (
    <div className={s.title} data-motion={d.motion}>
      <img
        alt={d.title}
        src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(text.xml)}
      />
    </div>
  );
}
function Brand() {
  return (
    <div className={s.brand}>
      IB<span>X</span>press
    </div>
  );
}
const money = (n: number) => n.toLocaleString("fr-FR") + " F";
function Confetti({ d }: { d: Draft }) {
  return (
    <div className={s.stream} data-kind={d.template}>
      {Array.from({ length: d.intensity + 4 }, (_, i) => (
        <i
          key={i}
          style={{
            left: ((i * 71) % 97) + "%",
            animationDelay: -i * 0.36 + "s",
            color: i % 2 ? d.accent : d.color,
            top:
              d.template === "snow" || d.template === "newyear"
                ? ((i * 31) % 80) + "%"
                : 0,
          }}
        >
          {d.template === "lantern" ? (
            <svg width="17" height="33" viewBox="0 0 18 32">
              <path
                d="M9 0V8M9 30V26 M2 13L9 6L16 13V24L9 28L2 24Z"
                fill={d.color}
                stroke={d.accent}
                strokeWidth="1.5"
              />
              <path d="M5 13H13V23H5Z" fill={d.accent} />
              <circle cx="9" cy="18" r="2" fill="#fffae7" />
            </svg>
          ) : (
            (
              {
                snow: "❄",

                christmas: "●",
                party: i % 2 ? "〰" : "◉",
                newyear: "✦",
              } as Record<string, string>
            )[d.template] || "◆"
          )}
        </i>
      ))}
    </div>
  );
}
type Props = {
  d: Draft;
  data: { assets: Asset[] };
  patch: (p: Partial<Draft>) => void;
  getOffers: (d: Draft) => Promise<Offer[]>;
};
export default function Preview({ d, data, patch, getOffers }: Props) {
  const [replay, play] = useState(0);
  const [items, load] = useState<Offer[]>([]);
  const [error, say] = useState("");
  const [picked, select] = useState<string[]>([]);
  const [expanded, expand] = useState(false),
    [spun, spin] = useState(false);
  const [scratches, scratch] = useState<number[]>([]);
  const [dark, toggle] = useState(false);
  const [message, notify] = useState("");
  const t = d.template;
  const launch = d.kind === "launch",
    popup = d.kind === "popup",
    widget = d.kind === "widget",
    festive = d.kind === "festive";
  const gate = ["wheel", "gift", "scratch", "confetti"].includes(t) && popup;
  const image =
    data.assets.find((a) => a.id === d.image)?.url ||
    (launch ? "/campaigns/" + t + ".webp" : "");
  const art = data.assets.find((a) => a.id === d.art)?.url;
  const active = items.filter((p) => picked.includes(p.id));
  const stats = totals(active);
  const rail = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    expand(false);
    spin(false);
    scratch([]);
    notify("");
    setIndex(0);
  }, [t, replay]);
  useEffect(() => {
    if (!popup && !widget) return;
    let ok = true;
    load([]);
    say("Lecture du catalogue…");
    const timer = setTimeout(
      () =>
        getOffers(d)
          .then((rows) => {
            if (ok) {
              load(rows);
              select(rows.filter((p) => !p.choice).map((p) => p.id));
              say(rows.length ? "" : "Aucun produit éligible actuellement.");
            }
          })
          .catch((e) => {
            if (ok) say(e.message);
          }),
      450,
    );
    return () => {
      ok = false;
      clearTimeout(timer);
    };
  }, [
    getOffers,
    popup,
    widget,
    d.mode,
    d.category,
    d.sellers,
    d.ids,
    d.discount,
    d.min,
    d.max,
    d.limit,
    d.stock,
    d.from,
    d.until,
    t,
  ]);
  useEffect(() => {
    if (!spun) return;
    const timer = setTimeout(() => expand(true), d.duration / d.speed);
    return () => clearTimeout(timer);
  }, [spun, d.duration, d.speed]);
  useEffect(() => {
    if (
      t !== "carousel" ||
      items.length < 2 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setInterval(() => {
      const row = rail.current;
      if (row)
        row.scrollTo({
          left:
            row.scrollLeft + row.clientWidth >= row.scrollWidth - 5
              ? 0
              : row.scrollLeft + row.clientWidth * 0.84,
          behavior: "smooth",
        });
    }, 3100 / d.speed);
    return () => clearInterval(timer);
  }, [items, t, d.speed]);
  function reveal() {
    if (t === "wheel")
      setIndex(Math.floor(Math.random() * Math.min(6, items.length)));
    spin(true);
  }
  const order = [...items.slice(index), ...items.slice(0, index)];
  const src = {
    backgroundColor: d.color,
    "--base": d.color,
    "--accent": d.accent,
    "--speed": 1 / d.speed + "s",
    "--duration": d.duration / d.speed + "ms",
  } as CSSProperties;
  const launchContent = (
    <div
      className={s.cover}
      style={src}
      data-transition={d.transition}
      data-scene={t}
    >
      <img className={s.blur} src={image} alt="" />
      <img className={s.photo} data-poster={d.poster} src={image} alt="" />
      {!d.poster && (
        <div className={s.copy}>
          {art && <img src={art} alt="" className={s.art} />}
          <Brand />
          <Heading d={d} />
          <p>{d.subtitle}</p>
        </div>
      )}
    </div>
  );
  const products = (
    <div
      ref={rail}
      className={s.rail}
      data-horizontal={(widget && !expanded) || t === "carousel"}
    >
      {order.map((p, i) => (
        <button
          key={p.id}
          style={{
            animationDelay:
              (t === "reveal" ? (i * d.duration) / items.length : i * 55) +
              "ms",
          }}
          onClick={() =>
            p.choice
              ? notify("La fiche proposera les options de " + p.name)
              : select(
                  picked.includes(p.id)
                    ? picked.filter((x) => x !== p.id)
                    : [...picked, p.id],
                )
          }
          aria-pressed={picked.includes(p.id)}
        >
          <img src={p.image} alt="" />
          <span>
            {t === "best" ? "#" + (i + 1) + " " : ""}
            {p.name}
            <strong>{money(p.price)}</strong>
            {p.original > p.price && (
              <>
                <del>{money(p.original)}</del> −{totals([p]).percent}%
              </>
            )}
            {p.choice && " · Options"}
          </span>
        </button>
      ))}
    </div>
  );
  const card = (
    <div
      className={s.card}
      style={{
        ...src,
        backgroundImage:
          image && !d.poster
            ? 'linear-gradient(#0004,#0009),url("' + image + '")'
            : undefined,
      }}
      data-scene={t}
    >
      <Brand />
      {art && <img src={art} alt="" className={s.art} />}
      {d.poster && image && <img className={s.poster} src={image} alt="" />}
      <Heading d={d} />
      <p>{d.subtitle}</p>
      {(t === "flash" || widget) && <Countdown end={d.ends} />}
      {((t === "confetti" && expanded) || t === "festival") && (
        <Confetti d={d} />
      )}
      {gate && !expanded ? (
        <div className={s.discover} data-active={spun}>
          {t === "wheel" ? (
            <div
              className={s.wheel}
              style={{
                transform:
                  "rotate(" +
                  (spun
                    ? 1080 -
                      (index * 360) / Math.max(1, Math.min(6, items.length))
                    : 0) +
                  "deg)",
              }}
            >
              {items.slice(0, 6).map((p, i) => (
                <img
                  key={p.id}
                  src={p.image}
                  alt=""
                  style={{
                    transform:
                      "rotate(" +
                      (i * 360) / Math.min(6, items.length) +
                      "deg) translateY(-56px)",
                  }}
                />
              ))}
            </div>
          ) : t === "scratch" ? (
            <div
              className={s.scratch}
              style={{
                backgroundImage: items[0]
                  ? 'url("' + items[0].image + '")'
                  : undefined,
              }}
              onPointerMove={(e) => {
                if (!e.buttons) return;
                const box = e.currentTarget.getBoundingClientRect(),
                  k =
                    Math.floor((e.clientX - box.left) / 18) +
                    Math.floor((e.clientY - box.top) / 18) * 12;
                if (!scratches.includes(k)) scratch([...scratches, k]);
                if (scratches.length > 23) expand(true);
              }}
            >
              {Array.from({ length: 84 }, (_, i) => (
                <i key={i} style={{ opacity: scratches.includes(i) ? 0 : 1 }} />
              ))}
            </div>
          ) : (
            <div className={s.gift}>
              <i>⋈</i>
            </div>
          )}
          <button onClick={reveal} disabled={spun}>
            {t === "wheel"
              ? "Faire tourner"
              : t === "scratch"
                ? "Révéler sans gratter"
                : "Ouvrir le coffret"}
          </button>
        </div>
      ) : (
        <>
          {t === "bundle" && <strong>Économie de {money(stats.saved)}</strong>}
          {t === "low" && items.length > 0 && (
            <b>Dès {money(Math.min(...items.map((p) => p.price)))}</b>
          )}
          {products}
          {(popup || expanded) && (
            <p>
              {money(stats.price)} · Économie {money(stats.saved)} (
              {stats.percent} %)
            </p>
          )}
          <button
            className={s.action}
            onClick={() =>
              widget && !expanded
                ? expand(true)
                : notify(
                    "Aperçu · " +
                      {
                        cart: "Panier",
                        product: "Fiche produit",
                        home: "Accueil",
                        search: "Recherche",
                        categories: "Catégories",
                      }[d.destination] +
                      " · " +
                      active.length +
                      " article(s)",
                  )
            }
          >
            {widget && expanded ? "Ajouter au panier" : d.action} →
          </button>
        </>
      )}
      {error && <p>{error}</p>}
      {message && <p>{message}</p>}
    </div>
  );
  return (
    <aside className={s.aside}>
      <div className={s.row}>
        <strong>Aperçu mobile</strong>
        <button onClick={() => play(replay + 1)}>Rejouer</button>
        <button onClick={() => toggle(!dark)}>
          {dark ? "Clair" : "Sombre"}
        </button>
      </div>
      <div className={s.phone} key={replay} data-dark={dark} style={src}>
        {launch ? (
          launchContent
        ) : popup ? (
          <div className={s.middle}>{card}</div>
        ) : (
          <div className={s.page}>
            <Brand />
            {positions(d.kind, d.pages).map(([slot, name]) => (
              <div
                key={slot}
                className={s.slot}
                data-selected={d.slot === slot}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  patch({ slot });
                }}
              >
                <button onClick={() => patch({ slot })}>{name}</button>
                {d.slot === slot && (
                  <div
                    draggable
                    onDragStart={(e) =>
                      e.dataTransfer.setData("text/plain", slot)
                    }
                  >
                    {widget ? (
                      card
                    ) : (
                      <div className={s.decoration}>
                        {image && <img alt="" src={image} />}
                        <Confetti d={d} />
                        {art && <img alt="" src={art} />}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <p>
        {widget || festive
          ? "Déplacez le bloc ou touchez une zone. Les priorités départagent les campagnes sur une même zone."
          : launch
            ? "Référence 1080 × 2400 · " + d.duration / 1000 + " s"
            : "Les actions de l’aperçu ne modifient pas le panier."}
      </p>
    </aside>
  );
}
