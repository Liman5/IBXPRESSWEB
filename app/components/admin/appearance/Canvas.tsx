import React, { useRef, useEffect, useState, type CSSProperties } from "react";
import {
  flare,
  assetPath,
  caption,
  logoContent,
  logoSvg,
  score,
  sounds, soundFile,
  layerNames,
  type Layer,
  type Scene,
  type Cue,
} from "../../../lib/appearance/score";
import { lettering } from "../../../lib/appearance/art";
import {
  remaining,
  totals,
  type Asset,
  type Draft,
  type Offer,
} from "../../../lib/appearance/model";
import s from "./stage.module.css";
export const vector = (xml: string) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
export function Brand({ mark, url }: { mark?: Layer; url?: string }) {
  if (mark?.logo?.mode === "image" && !url) return null;
  return (
    <img
      alt={logoContent(mark).text}
      draggable={false}
      src={mark?.logo?.mode === "image" ? url : vector(logoSvg(mark))}
      style={{ width: "100%", height: "100%", objectFit: "contain" }}
    />
  );
}
export const resolve = (assets: Asset[], id: string) =>
  assets.find((a) => a.id === id)?.url || "";
export function useCue(
  c: Cue,
  assets: Asset[],
  on: boolean,
  key: string,
  ms = 0,
) {
  const src = Object.hasOwn(sounds, c.src)
    ? soundFile(c.src)
    : resolve(assets, c.src);
  useEffect(() => {
    if (!src || !on || ms >= c.delay + c.length) return;
    const audio = new Audio(src);
    audio.volume = c.volume / 100;
    const stop = () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
    const start = setTimeout(
      () => {
        if (!document.hidden) {
          audio.currentTime = Math.max(0, (ms - c.delay) / 1000);
          void audio.play().catch(() => {});
        }
      },
      Math.max(0, c.delay - ms),
    );
    const timer = setTimeout(stop, c.delay + c.length - ms);
    const hide = () => {
      if (document.hidden) {
        clearTimeout(start);
        stop();
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(start);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [src, c.delay, c.volume, c.length, on, key]);
}
type Props = {
  d: Draft;
  assets: Asset[];
  items: Offer[];
  frame: Scene;
  playback?: ReturnType<typeof score>;
  percent: number;
  now: number;
  selected?: string;
  choose?: (id: string) => void;
  update?: (id: string, p: Partial<Layer>, commit: boolean) => void;
  paused?: boolean;
  action?: () => void;
};
const clamp = (v: number, a: number, b: number) =>
  Math.max(a, Math.min(b, Math.round(v * 10) / 10));
export function Canvas({
  d,
  assets,
  items,
  frame: f,
  playback,
  percent,
  now,
  selected,
  choose,
  update,
  paused,
  action,
}: Props) {
  const ref = useRef<HTMLDivElement>(null),
    [guides, guide] = useState([false, false]);
  const plan = playback ?? score(d),
    edit = !!choose,
    launch = d.kind === "launch",
    festive = d.kind === "festive",
    widget = d.kind === "widget",
    popup = d.kind === "popup";
  const src =
    resolve(assets, f.image || d.image) || assetPath(d.kind, d.template);
  const drag = useRef<{
    x: number;
    y: number;
    l: Layer;
    mode: string;
    box: DOMRect;
    patch: Partial<Layer>;
  } | null>(null);
  function down(e: React.PointerEvent, l: Layer, mode = "move") {
    if (!edit || !ref.current) return;
    e.stopPropagation();
    choose?.(l.id);
    if (l.locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      l,
      box: ref.current.getBoundingClientRect(),
      mode,
      patch: {},
    };
  }
  function move(e: React.PointerEvent) {
    const g = drag.current;
    if (!g) return;
    const { l, box, mode } = g,
      dx = ((e.clientX - g.x) * 100) / box.width,
      dy = ((e.clientY - g.y) * 100) / box.height;
    let x = clamp(l.x + dx, 0, 100 - l.w),
      y = clamp(l.y + dy, 0, 100 - l.h);
    const midX = Math.abs(x + l.w / 2 - 50) < 1.25,
      midY = Math.abs(y + l.h / 2 - 50) < 1.25;
    if (midX) x = 50 - l.w / 2;
    if (midY) y = 50 - l.h / 2;
    guide([midX, midY]);
    g.patch =
      mode === "rotate"
        ? {
            angle: Math.round(
              (Math.atan2(
                e.clientY - box.top - (box.height * (l.y + l.h / 2)) / 100,
                e.clientX - box.left - (box.width * (l.x + l.w / 2)) / 100,
              ) *
                180) /
                Math.PI,
            ),
          }
        : mode === "resize"
          ? {
              w: clamp(l.w + dx, 2, 100 - l.x),
              h: clamp(l.h + dy, 2, 100 - l.y),
            }
          : { x, y };
    update?.(l.id, g.patch, false);
  }
  function up() {
    const g = drag.current;
    if (g) update?.(g.l.id, g.patch, true);
    drag.current = null;
    guide([false, false]);
  }
  const p = items[f.rank] || items[0],
    deal = p && totals([p]);
  const [tick, time] = useState(now);
  useEffect(() => {
    time(now);
    if (paused || edit) return;
    const start = Date.now(),
      id = setInterval(() => time(now + Date.now() - start), 500);
    return () => clearInterval(id);
  }, [paused, edit, now]);
  return (
    <div
      className={s.canvas}
      data-scene={d.template}
      data-kind={d.kind}
      data-paused={paused}
      data-edit={edit}
      ref={ref}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={
        {
          background: festive ? "transparent" : f.color || d.color,
          "--speed": 1 / d.speed + "s",
          "--tint": d.accent,
        } as CSSProperties
      }
    >
      {!festive && <img className={s.blur} alt="" src={src} />}
      {festive ? (
        <div className={s.photo} data-move={edit ? "none" : f.transition}
          style={{
            backgroundImage: "url(" + JSON.stringify(src) + ")",
            backgroundSize: "auto 100%", backgroundRepeat: "repeat-x", backgroundPosition: "center",
            opacity: plan.alpha / 100,
            transform: "translateY(" + plan.shift + "%) scale(" + plan.scale / 100 + ")",
          }}
        />
      ) : <img
        alt=""
        draggable={false}
        key={src + f.id}
        className={s.photo}
        data-move={edit ? "none" : f.transition}
        style={{
          height: launch && !d.poster ? "79%" : "100%",
          objectFit: d.poster ? "contain" : "cover",
          objectPosition: launch && !d.poster ? "top" : "center",
        }}
        src={src}
      />}
      {!d.poster && !festive && (
        <div
          className={s.tint}
          style={{
            background: launch
              ? "linear-gradient(180deg,transparent 35%," +
                (f.color || d.color) +
                "44 51%," +
                (f.color || d.color) +
                " 78%," +
                (f.color || d.color) +
                ")"
              : widget
                ? "linear-gradient(90deg,#0004,transparent)"
                : "linear-gradient(180deg,#08031288,transparent 70%)",
          }}
        />
      )}
      {festive && (
        <div className={s.twinkle} data-kind={d.template}>
          {Array.from({ length: Math.round(plan.density * 1.5) }, (_, i) => (
            <i
              key={i}
              style={{
                left: ((i * 79) % 96) + "%",
                top: ((i * 13) % 63) + 14 + "%",
                animationDelay: -i * 0.31 + "s",
                opacity: d.intensity / 10,
              }}
            />
          ))}
        </div>
      )}
      {launch && !d.poster && (
        <img alt="" className={s.flare} src={vector(flare(d.accent))} />
      )}
      {edit && (
        <div className={s.guides} style={{ borderColor: "#fff7" }}>
          {guides[0] && <i />}
          {guides[1] && <b />}
        </div>
      )}
      {!d.poster &&
        plan.layers.map((l) => {
          if (
            l.hidden ||
            (l.scene && l.scene !== f.id) ||
            (!edit &&
              (l.start > percent || (percent >= l.end && l.end !== 100)))
          )
            return null;
          const title = l.kind === "title",
            type = l.kind === "text" || title,
            source = resolve(assets, l.src),
            prod = items[l.rank];
          const text = caption(l, d),
            active = selected === l.id;
          const style = {
            position: "absolute",
            left: l.x + "%",
            top: l.y + "%",
            width: l.w + "%",
            height: l.h + "%",
            opacity: l.opacity / 100,
            transform: "rotate(" + l.angle + "deg)",
            cursor: edit
              ? l.locked
                ? "not-allowed"
                : "move"
              : l.kind === "button"
                ? "pointer"
                : "default",
          } as CSSProperties;
          return (
            <div
              className={s.object}
              data-layer={l.id}
              key={l.id}
              aria-label={layerNames[l.kind]}
              data-selected={active}
              style={style}
              onPointerDown={(e) => down(e, l)}
              onClick={() => {
                if (!edit && l.kind === "button") action?.();
              }}
            >
              <div
                className={s.paint}
                key={f.id}
                data-move={edit ? "none" : l.move}
                style={{
                  color: l.color,
                  background:
                    l.kind === "gradient"
                      ? "linear-gradient(135deg," +
                        l.color +
                        "," +
                        l.accent +
                        ")"
                      : ["badge", "shape", "button"].includes(l.kind)
                        ? l.color
                        : "transparent",
                  borderRadius:
                    l.kind === "shape"
                      ? "50%"
                      : ["button", "badge"].includes(l.kind)
                        ? 999
                        : 0,
                }}
              >
                {l.kind === "logo" ? (
                  <Brand mark={l} url={source} />
                ) : type ? (
                  <img
                    alt={text}
                    src={vector(
                      lettering({
                        title: text,
                        finish: title ? d.finish : l.finish,
                        typeSize: title ? d.typeSize : l.size,
                        style: l.style,
                      }).xml,
                    )}
                  />
                ) : l.kind === "product" ||
                  ["image", "background", "decor"].includes(l.kind) ? (
                  source || (prod && l.kind === "product") ? (
                    <img
                      style={{
                        objectFit:
                          l.kind === "background" ? "cover" : "contain",
                      }}
                      src={source || prod?.image}
                      alt=""
                    />
                  ) : edit ? (
                    <span>{layerNames[l.kind]}</span>
                  ) : null
                ) : l.kind === "timer" ? (
                  <b>{d.ends ? remaining(d.ends, tick) : "Fin à définir"}</b>
                ) : (
                  ["subtitle", "badge", "button"].includes(l.kind) && (
                    <span
                      style={{
                        color: l.kind === "subtitle" ? l.color : l.accent,
                        fontSize: (l.size / 100) * (widget ? 3.4 : 4.1) + "cqw",
                      }}
                    >
                      {text}
                    </span>
                  )
                )}
              </div>
              {active && !l.locked && (
                <>
                  <i
                    title="Redimensionner"
                    onPointerDown={(e) => down(e, l, "resize")}
                  />
                  <b
                    title="Pivoter"
                    onPointerDown={(e) => down(e, l, "rotate")}
                  >
                    ↻
                  </b>
                </>
              )}
            </div>
          );
        })}
      {(popup || f.text&&f.role==="free") && !edit && !d.poster && (
        <div
          className={s.feature}
          data-move={f.move}
          key={f.id}
          data-role={f.role}
        >
          {p && (f.role === "product" || f.role === "deal") && (
            <>
              {f.role==="product"&&!f.id.startsWith("s3-p")&&items.filter(x=>x.id!==p.id).slice(0,2).map((p,i)=><img alt="" src={p.image} key={p.id} data-move={i===0?"turn":"bounce"} style={{position:"absolute",left:i===0?"3%":"67%",bottom:"34%",width:"30%",height:"46%",animationDelay:(120+150*i)+"ms"}}/>)}<img src={p.image} alt="" style={{position:"relative"}}/>
              <b>{p.name}</b>
              <strong>
                {p.price.toLocaleString("fr")} F{" "}
                {deal && deal.saved > 0 && (
                  <>
                    {" "}
                    <del>{p.original.toLocaleString("fr")} F</del> · −
                    {deal.percent} %
                  </>
                )}
              </strong>
            </>
          )}
          {f.text && f.role !== "gate" && <span>{f.text}</span>}
        </div>
      )}
    </div>
  );
}
