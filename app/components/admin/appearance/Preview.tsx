import React, { useState, useRef, useEffect, type CSSProperties } from "react";
import { Canvas, Brand, useCue, resolve, vector } from "./Canvas";
import { lettering } from "../../../lib/appearance/art";
import {
  score, playbackScore, cue,
  sceneLogo,
  duration,
  inWindow,
  zoneInput,
  fromZone,
} from "../../../lib/appearance/score";
import {
  remaining,
  totals,
  positions,
  type Draft,
  type Offer,
  type Asset,
} from "../../../lib/appearance/model";
import s from "./studio.module.css";
import w from "./work.module.css";
const money = (n: number) => n.toLocaleString("fr-FR") + " F";
const giftColors = ["#ffdb80", "#ff8cec", "#9ae8ff", "#ffb15a", "#fff1bd"];

/** Decorative layer: does not capture a click, change a campaign or replace its artwork. */
function GiftBackdrop({moving}: {moving:boolean}) {
  return <div className={w.giftBackdrop} data-gift-backdrop data-moving={moving} aria-hidden="true">
    <div className={w.giftRays} />
    <div className={w.giftGlow} />
    <div className={w.giftHalo} />
    <div className={w.giftHaloInner} />
    <div className={w.giftParticles}>
      {Array.from({length:26},(_,i)=><i key={i} style={{
        left:((i*37.337+4)%100)+"%", top:((i*19.769+24)%64+14)+"%",
        width:(1.5+(i%5)*.5)+"px", height:(1.5+(i%5)*.5)+"px",
        color:giftColors[i%giftColors.length],
        animationDelay:-(i*.41)+"s",
      }}/>)}
    </div>
    <div className={w.giftFloor} />
  </div>;
}
export type Playback = {
  nonce: number;
  index: number;
  only: boolean;
  start: boolean;
};
type Props = {
  d: Draft;
  assets: Asset[];
  items: Offer[];
  patch: (p: Partial<Draft>) => void;
  error: string;
  command: Playback;
  date: string;
};
export default function Preview({
  d,
  assets,
  items,
  patch,
  error,
  command,
  date,
}: Props) {
  const t = d.template;
  const launch = d.kind === "launch",
    popup = d.kind === "popup",
    festive = d.kind === "festive",
    widget = d.kind === "widget";
  const [index, go] = useState(0),
    [playing, run] = useState(false),
    [dark, toggle] = useState(false),
    [sound, mute] = useState(false),
    [ended, end] = useState(false),
    [elapsed, tick] = useState(0),
    [replay, count] = useState(0),
    [pageVisible,setPageVisible] = useState(true);
  const [chosen, select] = useState<Record<string, number>>({}),
    [note, say] = useState(""),
    [when, setWhen] = useState(date),
    [base, startAt] = useState(Date.now),
    [first, rotate] = useState(0),
    [marks, scratch] = useState<number[]>([]),
    [busy, spin] = useState(false), [scratching, rub] = useState(false), [slideTick, slid] = useState(0);
  const [offers, show] = useState(false),
    [confirmed, confirm] = useState(false),
    [only, single] = useState(false), [detail, inspect] = useState<Offer|null>(null);
  const plan = only ? score(d) : playbackScore(d, items.length), {scenes} = plan;
  const f = scenes[index] ?? scenes[0],
    prior = scenes.slice(0, index).reduce((sum, x) => sum + x.ms, 0),
    time = prior + elapsed,
    now = (when ? Date.parse(when) : base) + time;
  const active = items.flatMap(
      (p) => Array(chosen[p.id] ?? 0).fill(p) as Offer[],
    ),
    sums = totals(active);
  const ordered = [...items.slice(first), ...items.slice(0, first)];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const popupScroller=useRef<HTMLDivElement>(null);
  const gated = popup && ["wheel", "gift", "scratch", "confetti"].includes(t);
  const gateTime = t === "gift" ? Math.round(Math.min(3000,Math.max(1800,f.ms/d.speed))) : Math.min(4200,Math.max(1100,f.ms));
  const selecting =
    (popup &&
      (offers ||
        f.role === "select" ||
        (!playing && !gated && index === 0 && !only))) ||
    widget;
  useEffect(()=>{if(popupScroller.current)popupScroller.current.scrollTop=0;},[selecting,detail]);
  const wait = popup && (f.trigger === "tap" || f.role === "select") && !only;
  const expired =
    (!!when && !inWindow(d, now)) ||
    items.some((p) => !!p.expires && p.expires <= now);
  function seek(k: number, autoplay: boolean, one = false) {
    if (timer.current) clearTimeout(timer.current);
    spin(false);
    inspect(null);
    rub(false);
    slid(0);
    scratch([]);
    select(Object.fromEntries(items.filter((p) => !p.choice).map((p) => [p.id, 1])));
    rotate(0);
    rail.current?.scrollTo({left: 0});
    show(false);
    confirm(false);
    say("");
    end(false);
    go(k);
    tick(0);
    count((x) => x + 1);
    run(autoplay);
    single(one);
    startAt(Date.now());
  }
  useEffect(() => {
    if (command.start && !command.only) setWhen("");
    seek(
      Math.min(command.index, (command.only ? score(d).scenes : scenes).length - 1),
      command.start,
      command.only,
    );
  }, [command, t]);
  useEffect(() => {
    setWhen(date);
  }, [date]);
  useEffect(() => {
    select(
      Object.fromEntries(items.filter((p) => !p.choice).map((p) => [p.id, 1])),
    );
    rotate(0);
  }, [items]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    const stop = () => {
      setPageVisible(!document.hidden);
      if (document.hidden) run(false);
    };
    document.addEventListener("visibilitychange", stop);
    return () => document.removeEventListener("visibilitychange", stop);
  }, []);
  useEffect(() => {
    if (!playing || expired || confirmed || offers || detail) return;
    const from = performance.now() - elapsed;
    const id = setInterval(() => {
      const ms = performance.now() - from;
      tick(Math.min(f.ms, ms));
      if (ms >= f.ms && !wait) {
        clearInterval(id);
        if (only) {
          run(false);
        } else if (
          index + 1 < scenes.length &&
          scenes[index + 1].role !== "done"
        )
          seekNext();
        else {
          run(false);
          if (launch) end(true);
          else if (popup) show(true);
        }
      }
    }, 60);
    function seekNext() {
      go(index + 1);
      tick(0);
    }
    return () => clearInterval(id);
  }, [playing, index, expired, confirmed, offers, f.ms, replay, wait, only, detail]);
  useEffect(() => {
    if (
      !playing ||
      t !== "carousel" ||
      !selecting || detail ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const id = setInterval(() => {
      const r = rail.current;
      if (r && r.scrollWidth > r.clientWidth) {
        slid(n=>n+1);
        r.scrollTo({
          left:
            r.scrollLeft + r.clientWidth >= r.scrollWidth - 3
              ? 0
              : r.scrollLeft + r.clientWidth * 0.86,
          behavior: "smooth",
        });
      }
    }, 3200);
    return () => clearInterval(id);
  }, [t, playing, selecting, detail]);
  const audible = sound && playing && !detail && !expired && !ended;
  useCue(plan.music, assets, audible, String(replay), time);
  useCue(f.cue, assets, audible && (f.role!=="gate"||!gated||(t==="scratch"&&f.cue.src==="scratch"?scratching:busy)), replay + "-" + f.id, f.role==="gate"&&gated?0:elapsed);
  useCue(cue("carousel",500,32),assets,audible&&t==="carousel"&&selecting&&slideTick>0&&plan.scenes.some(x=>x.role==="gate"&&x.cue.src==="carousel"),replay+"-slide-"+slideTick);
  function next() {
    if (index + 1 >= scenes.length || scenes[index + 1].role === "done") {
      if (popup) show(true);
      else end(true);
      run(false);
    } else {
      go(index + 1);
      tick(0);
      run(true);
      single(false);
    }
  }
  function reveal() {
    if (busy) return;
    spin(true);
    if (t === "wheel" && items.length)
      rotate(Math.floor(Math.random() * items.length));
    timer.current = setTimeout(
      () => {
        spin(false);
        if (f.role === "gate" && playing) next();
        else {
          show(true);
          run(false);
        }
      },
      t==="gift" && matchMedia("(prefers-reduced-motion: reduce)").matches ? 80 : f.role==="gate" ? gateTime : t==="wheel" ? 2500 : 1500,
    );
  }
  function finish() {
    if (!active.length) {
      say("Sélectionnez au moins un article.");
      return;
    }
    if (d.destination !== "cart") {
      say(
        "Destination simulée · " +
          (
            {
              home: "Accueil",
              categories: "Catégories",
              search: "Recherche",
              product: "Fiche produit",
            } as const
          )[d.destination],
      );
      return;
    }
    const done = scenes.findIndex((x) => x.role === "done");
    if (done >= 0) {
      go(done);
      tick(0);
    }
    confirm(true);
    run(true);
    say(
      "Simulation · " +
        active.length +
        " article(s) · " +
        money(sums.price) +
        " · économie " +
        money(sums.saved),
    );
  }
  const canvas = (
    <Canvas
      {...{ d, assets, items, now }}
      key={replay}
      frame={f}
      playback={plan}
      percent={Math.min(100, (elapsed / f.ms) * 100)}
      paused={!playing && elapsed > 0}
      action={
        popup || widget
          ? () => show(true)
          : () => {
              end(true);
              run(false);
            }
      }
    />
  );
  const mark = d.poster ? undefined : sceneLogo(plan, f, Math.min(100, elapsed / f.ms * 100));
  const giftGate = popup && t === "gift" && f.role === "gate" && !selecting && !detail && !d.poster;
  const giftTitle = giftGate ? plan.layers.find(l=>l.kind === "title" && !l.hidden && (!l.scene || l.scene === f.id)) : undefined;
  const deck = (
    <div
      className={s.card}
      data-scene={t}
      data-gift-gate={giftGate}
      style={
        {
          background: d.color,
          "--accent": d.accent,
          padding: 0,
        } as CSSProperties
      }
    >
      {giftGate && <GiftBackdrop moving={pageVisible && (playing || busy)} />}
      {popup && <button className={s.closePopup} aria-label="Fermer le pop-up" onClick={()=>{if(timer.current)clearTimeout(timer.current);end(true);run(false);spin(false);rub(false);inspect(null);}}>×</button>}
      {detail ? <div className={s.productDetail}>
        <button onClick={()=>inspect(null)}>← Revenir à la sélection</button>
        <img src={detail.image} alt="" />
        <h3>{detail.name}</h3>
        <strong>{money(detail.price)}</strong>
        <p>{detail.choice?"Article à variantes : choix et ajout uniquement depuis la vraie fiche.":"Fiche simulée. Votre sélection reste mémorisée."}</p>
      </div> : <>{popup&&gated&&f.role==="gate"&&!selecting?<div className={w.gate} data-busy={busy} data-gift-gate={giftGate} style={{"--gate-time":gateTime+"ms"} as CSSProperties}><div style={{width:"38%",height:28,margin:"auto",opacity:(mark?.opacity ?? 0)/100}}>{mark && <Brand mark={mark} url={resolve(assets,mark.src)} />}</div>
      {giftGate ? <>
        {giftTitle && <img className={w.giftTitle} alt={d.title} style={{opacity:giftTitle.opacity/100}} src={vector(lettering({title:d.title,finish:d.finish,typeSize:d.typeSize,style:giftTitle.style}).xml)} />}
        <div className={w.openingGift} data-gift-opening={busy} data-moving={pageVisible && busy}>
          <div className={w.interiorLight} aria-hidden="true" />
          <img className={w.giftBase} data-gift-base alt="" src="/campaigns/studio/gift-box.webp" />
          <img className={w.giftLid} data-gift-lid alt="" src="/campaigns/studio/gift-lid.webp" />
        </div>
      </> : t==="wheel"?<div className={w.disc}>{ordered.slice(0,6).map((p,i)=><img key={p.id} alt={p.name} src={p.image} style={{transform:"rotate("+(i*60)+"deg) translateY(-72px) rotate("+(-i*60)+"deg)"}}/>)}</div>:t!=="scratch"&&<div className={w.box}><img alt="" src={"/campaigns/studio/"+t+"-box.webp"}/>{!["gift","confetti"].includes(t)&&items[0]&&<img alt="" src={items[0].image}/>}<img alt="" src={"/campaigns/studio/"+t+"-lid.webp"}/></div>}</div>:<div className={popup && selecting && !confirmed ? w.compactArt : undefined} style={{transform:busy?"scale(1.05)":"none",transition:"transform .6s"}}>{canvas}</div>}
      <div className={w.tray}>
        {(widget || t === "flash") && (
          <b className={s.clock}>
            {d.ends ? remaining(d.ends, now) : "Fin à définir"}
          </b>
        )}
        {confirmed ? (
          <>
            <p>{note}</p>
            <button onClick={() => seek(0, false)}>Retour à l’aperçu</button>
          </>
        ) : selecting ? (
          <>
            {popup && <div className={s.selectSummary}>
              <b>{items.filter(p=>!!chosen[p.id]).length} article(s) sélectionné(s)</b>
              <button onClick={()=>select(Object.fromEntries(items.filter(p=>!p.choice).map(p=>[p.id,chosen[p.id]||1])))}>Tout sélectionner</button>
              <button onClick={()=>select({})}>Tout désélectionner</button>
            </div>}
            <div
              ref={rail}
              className={s.rail}
              data-horizontal={widget || t === "carousel"}
            >
              {ordered.map((p, i) => (
                <div className={s.railEntry} key={p.id}><button
                  aria-pressed={!!chosen[p.id]}
                  onClick={() =>
                    p.choice
                      ? inspect(p)
                      : select({ ...chosen, [p.id]: chosen[p.id] ? 0 : 1 })
                  }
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
                </button>{popup&&<button className={s.viewProduct} onClick={()=>inspect(p)}>Voir la fiche · {p.name}</button>}</div>
              ))}
            </div>
            {(popup || offers) && (
              <>
                <details className={s.selectedQuantities}><summary>Quantités des articles sélectionnés</summary>
                {items
                  .filter((p) => chosen[p.id])
                  .map((p) => (
                    <div className={w.qty} key={p.id}>
                      <span>{p.name}</span>
                      <button
                        onClick={() =>
                          select({ ...chosen, [p.id]: chosen[p.id] - 1 })
                        }
                      >
                        −
                      </button>
                      {chosen[p.id]}
                      <button
                        onClick={() =>
                          select({
                            ...chosen,
                            [p.id]: Math.min(99, chosen[p.id] + 1),
                          })
                        }
                      >
                        +
                      </button>
                    </div>
                  ))}
                </details>
                <p>
                  {money(sums.price)} · Économie {money(sums.saved)} (
                  {sums.percent} %)
                </p>
              </>
            )}
            <button
              className={s.action}
              onClick={() => (widget && !offers ? show(true) : finish())}
            >
              {widget && offers ? "Ajouter au panier" : d.action} →
            </button>
            <p>{note}</p>
          </>
        ) : (
          <>
            {f.role === "gate" && t === "scratch" && (
              <div
                className={s.scratch}
                style={{
                  backgroundImage: items[0]
                    ? "url(" + JSON.stringify(items[0].image) + ")"
                    : undefined,
                  touchAction: "none",
                }}
                onPointerDown={()=>rub(true)}
                onPointerUp={()=>rub(false)}
                onPointerCancel={()=>rub(false)}
                onPointerLeave={()=>rub(false)}
                onPointerMove={(e) => {
                  if (!e.buttons) return;
                  rub(true);
                  const box = e.currentTarget.getBoundingClientRect(),
                    k =
                      Math.floor(((e.clientX - box.left) * 12) / box.width) +
                      12 * Math.floor(((e.clientY - box.top) * 7) / box.height);
                  if (!marks.includes(k)) scratch([...marks, k]);
                  if (marks.length >= 23) reveal();
                }}
              >
                {Array.from({ length: 84 }, (_, i) => (
                  <i key={i} style={{ opacity: marks.includes(i) ? 0 : 1 }} />
                ))}
              </div>
            )}
            <button
              className={s.action}
              disabled={busy}
              onClick={f.role === "gate" || (!playing && gated) ? reveal : next}
            >
              {f.role === "gate"
                ? f.text || "Continuer"
                : !playing && gated
                  ? scenes.find((x) => x.role === "gate")?.text || "Continuer"
                  : "Continuer"}
            </button>
            <button
              onClick={() => {
                show(true);
                run(false);
              }}
            >
              Aller aux articles
            </button>
          </>
        )}
        {error && <p>{error}</p>}
      </div></>}
    </div>
  );
  const left = Math.max(0, d.duration - time),
    sec = Math.ceil(left / 1000),
    fraction = left / d.duration;
  const sample=(key:string)=>key==="search"?<div className={w.query}>Rechercher dans IBXpress</div>:["before","after","header"].includes(key)?<div className={w.categories}>Mode　 Maison　 Beauté　 Tech</div>:key==="banner"?<img className={w.hero} alt="" src="/campaigns/studio/widget-black.webp"/>:["middle","card","between","promo","commercial"].includes(key)?<div className={w.catalog}>{items.slice(0,2).map(p=><div key={p.id}><img src={p.image} alt=""/>{p.name}<b>{money(p.price)}</b></div>)}</div>:null
  const frame = (
    <div className={s.page}>
      <div style={{ width: "42%", margin: "auto" }}>
        <Brand />
      </div>
      {positions(d.kind, d.pages).map(([key, name]) => {
        const on = d.slot === key || (festive && plan.zones.includes(key));
        return (
          <div
            key={key}
            className={s.slot}
            data-selected={on}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              patch({ slot: key });
            }}
          >
            {sample(key)}<button onClick={() => patch({ slot: key })}>{name}</button>
            {on && (
              <div
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", key)}
              >
                {widget?deck:<div style={{height:Math.min(["status","search","header","top","left","right","bottom"].includes(key)?16:52,plan.thickness)}}>{canvas}</div>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  return (
    <aside className={s.aside}>
      <div className={s.row}>
        <strong>Simulation</strong>
        <button onClick={() => {setWhen(""); seek(0, true);}}>Rejouer</button>
        <button onClick={() => toggle(!dark)}>
          {dark ? "Clair" : "Sombre"}
        </button>
      </div>
      <div className={s.phone} data-dark={dark}>
        {ended || expired ? (
          <div className={w.end}>
            <Brand />
            <b>{expired ? "Hors période ou offre expirée" : "Accueil"}</b>
          </div>
        ) : launch ? (
          <>
            {canvas}
            <button
              data-skip
              style={{
                position: "absolute",
                [plan.corner.startsWith("t") ? "top" : "bottom"]: "6%",
                [plan.corner.endsWith("r") ? "right" : "left"]: "5%",
                borderRadius: 99,
                background:
                  plan.clock === "ring"
                    ? "conic-gradient(#fa741b " +
                      fraction * 100 +
                      "%,#17131a99 0)"
                    : "#000a",
                color: "white",
                border: 0,
              }}
              onClick={() => {
                end(true);
                run(false);
              }}
            >
              Passer {plan.clock === "skip" ? "· " : ""}
              {sec} s
              {plan.clock === "bar" && (
                <i
                  style={{
                    display: "block",
                    background: "#ff7519",
                    height: 4,
                    width: fraction * 100 + "%",
                  }}
                />
              )}
            </button>
          </>
        ) : popup ? (
          <div className={s.middle} ref={popupScroller}>{deck}</div>
        ) : (
          frame
        )}
      </div>
      <div className={w.controls}>
        <button
          aria-label="Scène précédente"
          disabled={!index}
          onClick={() => seek(index - 1, false, true)}
        >
          ‹
        </button>
        <button
          onClick={() =>
            playing
              ? run(false)
              : ended || confirmed || offers || elapsed >= f.ms
                ? seek(0, true)
                : run(true)
          }
        >
          {playing ? "Pause" : "Lecture"}
        </button>
        <button
          aria-label="Scène suivante"
          disabled={index >= scenes.length - 1}
          onClick={() => seek(index + 1, false, true)}
        >
          ›
        </button>
        <button aria-pressed={sound} onClick={() => mute(!sound)}>
          {sound ? "Couper le son" : "Activer le son"}
        </button>
      </div>
      <progress
        max={duration(plan)}
        value={time}
        style={{ width: "100%", accentColor: "#f97316" }}
      />
      <p>
        {index + 1}/{scenes.length} · {f.name} · {(time / 1000).toFixed(1)} s
      </p>
      <label>
        Simuler au ({plan.zone})
        <input
          type="datetime-local"
          value={zoneInput(when, plan.zone)}
          onChange={(e) => setWhen(fromZone(e.target.value, plan.zone))}
        />
      </label>
      {!when && !inWindow(d, Date.now()) && <p>Hors période réelle : aperçu visuel seulement. La diffusion publique reste inchangée.</p>}
      {when && (
        <button onClick={() => setWhen("")}>Revenir à maintenant</button>
      )}
      <p>
        Simulation locale · aucun achat. Prix et stocks actuels du catalogue. Rejouer recommence du début hors calendrier, sans modifier la diffusion publique.
      </p>
    </aside>
  );
}
