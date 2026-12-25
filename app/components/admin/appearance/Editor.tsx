import React, { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Redo2,
  Undo2,
} from "lucide-react";
import { Brand, Canvas, vector, resolve } from "./Canvas";
import {
  duration,
  moves,
  layer,
  layerNames,
  logoContent,
  officialLogo,
  sounds, soundFile,
  scene,
  score,
  roles,
  type Layer,
  type Cue,
  type Scene,
  type Score,
} from "../../../lib/appearance/score";
import { finishes, lettering } from "../../../lib/appearance/art";
import {
  positions,
  type Offer,
  type Asset,
  type Draft,
} from "../../../lib/appearance/model";
import s from "./work.module.css";
type Props = {
  d: Draft;
  patch: (p: Partial<Draft>) => void;
  assets: Asset[];
  items: Offer[];
  index: number;
  go: (i: number) => void;
  play: (only: boolean) => void;
  animation: boolean;issues:{field:string,message:string}[];
};
const uid = () => crypto.randomUUID().slice(0, 12);
function select(
  label: string,
  value: string,
  options: Record<string, string>,
  update: (value: any) => void,
) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => update(e.target.value)}>
        {Object.entries(options).map(([id, v]) => (
          <option key={id} value={id}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
function range(
  label: string,
  v: number,
  a: number,
  b: number,
  on: (v: number) => void,
  step = 1,
) {
  return (
    <label>
      {label} · {v}
      <input
        aria-label={label}
        type="range"
        value={v}
        min={a}
        max={b}
        step={step}
        onChange={(e) => on(Number(e.target.value))}
      />
    </label>
  );
}
function list(assets: Asset[], audio = false) {
  return Object.fromEntries(
    assets
      .filter((a) => audio === (a.kind === "audio"))
      .map((a) => [a.id, a.name]),
  );
}
function AudioSettings({
  value: v,
  patch,
  assets,
  name,
}: {
  value: Cue;
  patch: (c: Cue) => void;
  assets: Asset[];
  name: string;
}) {
  const put = (p: Partial<Cue>) => patch({ ...v, ...p });
  const url = Object.hasOwn(sounds, v.src)
    ? soundFile(v.src)
    : resolve(assets, v.src);
  return (
    <div className={s.group}>
      {select(
        name,
        v.src,
        { "": "Aucun son", ...sounds, ...list(assets, true) },
        (src) => put({ src }),
      )}
      {v.src && (
        <>
          <audio controls preload="none" src={url} style={{ width: "100%" }} />
          {range("Volume (%)", v.volume, 0, 100, (volume) => put({ volume }))}
          <label>
            Départ (ms)
            <input
              type="number"
              value={v.delay}
              min="0"
              max="60000"
              onChange={(e) => put({ delay: +e.target.value })}
            />
          </label>
          <label>
            Lecture (ms)
            <input
              type="number"
              min="50"
              max="180000"
              value={v.length}
              onChange={(e) => put({ length: +e.target.value })}
            />
          </label>
        </>
      )}
    </div>
  );
}
function LogoSettings({ mark, assets, change }: {
  mark: Layer; assets: Asset[]; change: (v: Partial<Layer>) => void;
}) {
  const {logo, text, color, accent} = logoContent(mark);
  const custom = (values: Partial<typeof logo>) =>
    change({logo: {...logo,...values}});
  const tone = (name: string, value: string, edit:(color:string)=>void) =>
    <label>{name}<input type="color" value={value} onChange={e=>edit(e.target.value)}/></label>;
  const type = (p: Layer["style"]) => change({style:{...mark.style,...p}});
  return (
    <div className={s.logoPanel}>
      <div className={s.logoSample}><Brand mark={mark} url={resolve(assets,mark.src)} /></div>
      <div className={s.tools}>
        <button aria-pressed={logo.mode==="official"} onClick={()=>change({...officialLogo,src:""})}>
          {logo.mode==="official" ? "Logo officiel" : "Restaurer IBXpress"}
        </button>
        <button aria-pressed={logo.mode!=="official"} onClick={()=>change({...logoContent(mark),logo:{...logo,mode:"text"},src:""})}>Personnaliser</button>
      </div>
      {logo.mode !== "official" && <>
        {select("Type de logo",logo.mode,{text:"Texte éditable",image:"Image de la bibliothèque"},mode=>change({src:"",logo:{...logo,mode}}))}
        {logo.mode === "image" ?
          select("Image du logo",mark.src,{"":"Choisir une image",...list(assets)},src=>change({src})) :
          <>
            <label>Nom affiché<input maxLength={64} value={text} onChange={e=>change({text:e.target.value})}/></label>
            {range("Lettres de la première couleur",Math.min(logo.split,Array.from(text).length),0,Array.from(text).length,split=>custom({split}))}
            <div className={s.group}>
              {tone("Première couleur",color,color=>change({color}))}
              {tone("Seconde couleur",accent,accent=>change({accent}))}
              {select("Police du logo",mark.style.font||"sans-serif",{"sans-serif":"Sans empattements",serif:"Avec empattements",monospace:"Chasse fixe"},font=>type({font}))}
              {range("Graisse",mark.style.weight??800,400,900,weight=>type({weight}),100)}
              <button aria-pressed={!!mark.style.italic} onClick={()=>type({italic:!mark.style.italic})}>Italique</button>
              <button aria-pressed={logo.alpha===0} onClick={()=>custom({alpha:logo.alpha===0?100:0})}>Fond transparent</button>
              {tone("Fond du logo",logo.background,background=>custom({background,alpha:logo.alpha||100}))}
              {range("Opacité du fond",logo.alpha,0,100,alpha=>custom({alpha}))}
              <button aria-pressed={logo.gradient} onClick={()=>custom({gradient:!logo.gradient,alpha:logo.alpha||100})}>Dégradé du fond</button>
              {tone("Fin du dégradé",logo.to,to=>custom({to,gradient:true,alpha:logo.alpha||100}))}
              {tone("Contour",logo.outline,outline=>custom({outline}))}
              {range("Épaisseur du contour",mark.style.edge??0,0,4,edge=>type({edge}),0.25)}
              {tone("Ombre",logo.shadow,shadow=>custom({shadow}))}
              {range("Décalage de l’ombre",mark.style.depth??0,0,8,depth=>type({depth}))}
            </div>
            {range("Arrondi du fond",logo.radius,0,35,radius=>custom({radius}))}
          </>}
      </>}
    </div>
  );
}

export function Editor({
  d,
  patch,
  assets,
  items,
  index,
  go,
  play,
  animation,issues,
}: Props) {
  const err=(k:string)=>issues.find(e=>e.field===k)?.message;
 const plan = score(d),
    { layers, scenes } = plan;
  const [sel, choose] = useState("title"),
    [kind, addKind] = useState<Layer["kind"]>("text");
  const l = layers.find((l) => l.id === sel) ?? layers.at(-1),
    li = layers.findIndex((x) => x === l);
  const i = Math.min(index, scenes.length - 1),
    f = scenes[i];
  const undo = useRef<Draft[]>([]),
    redo = useRef<Draft[]>([]),
    base = useRef<Draft | null>(null);
  function apply(p: Partial<Score>, extra: Partial<Draft> = {}, commit = true) {
    if (!base.current) base.current = d;
    if (commit) {
      undo.current = [...undo.current.slice(-49), base.current];
      base.current = null;
      redo.current = [];
    }
    const studio = { ...plan, ...p };
    patch({
      ...extra,
      studio,
      ...(d.kind === "launch" ? { duration: duration(studio) } : {}),
    });
  }
  function back(from: Draft[], to: Draft[]) {
    const prev = from.pop();
    if (prev) {
      to.push(d);
      patch({ ...prev, studio: prev.studio });
      go(0);
    }
  }
  function update(id: string, p: Partial<Layer>, commit = true) {
    apply(
      { layers: layers.map((x) => (x.id === id ? { ...x, ...p } : x)) },
      {},
      commit,
    );
  }
  function set(p: Partial<Layer>) {
    if (l) update(l.id, p);
  }
  function add(v: Layer) {
    apply({
      layers: v.kind === "background" ? [v, ...layers] : [...layers, v],
    });
    choose(v.id);
  }
  function shift<T>(values: T[], a: number, b: number) {
    const rows = [...values];
    rows.splice(b, 0, ...rows.splice(a, 1));
    return rows;
  }
  function frame(p: Partial<Scene>) {
    apply({ scenes: scenes.map((f, n) => (n === i ? { ...f, ...p } : f)) });
  }
  function more(copy: boolean) {
    const id = uid();
    const next = copy
      ? { ...f, id, name: f.name.slice(0, 67) + " · copie" }
      : scene(id, "free", 1000, "zoom", "Votre message");
    apply({
      scenes: [...scenes.slice(0, i + 1), next, ...scenes.slice(i + 1)],
      layers: copy
        ? [
            ...layers,
            ...layers
              .filter((x) => x.scene === f.id)
              .map((x) => ({ ...x, id: uid(), scene: id })),
          ]
        : layers,
    });
    go(i + 1);
  }
  function drop() {
    apply({
      scenes: scenes.filter((x) => x !== f),
      layers: layers.filter((x) => x.scene !== f.id),
    });
    go(Math.max(0, i - 1));
  }
  const options = { "": "Par défaut", ...list(assets) };
  const ranks = Object.fromEntries(
    Array.from({ length: d.kind==="popup"?24:12 }, (_, k) => [
      k,
      k + 1 + " · " + (items[k]?.name ?? "Article de la sélection"),
    ]),
  );
  const style = (p: Layer["style"]) => set({ style: { ...l?.style, ...p } });
  const title = l?.kind === "title";
  const cur = title ? d.finish : (l?.finish ?? "gold");
  const timeline = (
    <div className={s.timeline}>
      {scenes.map((row, n) => (
        <button
          key={row.id}
          onClick={() => go(n)}
          aria-pressed={i === n}
          style={{ minWidth: Math.max(108, Math.min(row.ms / 12, 260)) }}
        >
          <small>
            {n + 1} · {row.ms / 1000} s{" "}
            {row.trigger === "tap" ? " · toucher" : ""}
          </small>
          {row.name}
        </button>
      ))}
    </div>
  );
  return (
    <article data-field="studio" data-error={!!err("studio")} className={s.editor}>
      <div className={s.tools}>
        <h3>IBX Campaign Studio</h3>
        <button
          title="Annuler"
          disabled={!undo.current.length}
          onClick={() => back(undo.current, redo.current)}
        >
          <Undo2 />
        </button>
        <button
          title="Rétablir"
          disabled={!redo.current.length}
          onClick={() => back(redo.current, undo.current)}
        >
          <Redo2 />
        </button>
        <button onClick={() => play(false)}>Lire la séquence</button>
      </div>
      {timeline}
      <div className={s.bench}>
        <div className={s.board}>
          <div
            style={{ width: d.kind === "launch" ? "min(100%,310px)" : "100%" }}
          >
            <Canvas
              {...{ d, assets, items, choose, update }}
              selected={l?.id}
              frame={f}
              percent={50}
              now={Date.now()}
            />
          </div>
          <p>
            Déplacez au doigt ou à la souris. Utilisez le cercle pour agrandir
            et la flèche pour pivoter. Le cadre pointillé délimite la zone sûre.
          </p>
          {d.poster && (
            <strong>
              Affiche complète · désactivez cette option dans la bibliothèque
              pour afficher les calques.
            </strong>
          )}
        </div>
        <div className={s.inspector}>
          {animation ? (
            <>
              <h3>
                Scène {i + 1} sur {scenes.length}
              </h3>
              <div className={s.tools}>
                <button
                  onClick={() => more(false)}
                  disabled={scenes.length >= 24}
                >
                  + Scène
                </button>
                <button
                  title="Copier la scène"
                  onClick={() => more(true)}
                  disabled={scenes.length >= 24}
                >
                  <CopyPlus />
                </button>
                <button
                  title="Supprimer la scène"
                  onClick={drop}
                  disabled={scenes.length === 1}
                >
                  <Trash2 />
                </button>
                {[-1, 1].map((n) => (
                  <button
                    key={n}
                    disabled={!scenes[i + n]}
                    onClick={() => {
                      apply({ scenes: shift(scenes, i, i + n) });
                      go(i + n);
                    }}
                  >
                    {n < 0 ? "←" : "→"}
                  </button>
                ))}
              </div>
              <label data-field="sceneName" data-error={!!err("sceneName")}>
                Nom de la scène
                <input
                  value={f.name}
                  maxLength={80}
                  onChange={(e) => frame({ name: e.target.value })}
                /><span className={s.invalid}>{err("sceneName")}</span>
              </label>
              <label>
                Message de scène
                <input
                  value={f.text}
                  maxLength={150}
                  onChange={(e) => frame({ text: e.target.value })}
                />
              </label>
              <label data-field="sceneMs" data-error={!!err("sceneMs")}>
                Durée de scène (ms)
                <input
                  type="number"
                  min={250}
                  max={60000}
                  value={f.ms}
                  onChange={(e) => frame({ ms: +e.target.value })}
                /><span className={s.invalid}>{err("sceneMs")}</span>
              </label>
              <p>
                Lecture complète · {duration(plan) / 1000} s hors temps de
                réponse.
              </p>
              {d.kind === "popup" &&
                select("Étape", f.role, roles, (role) => frame({ role }))}
              {select("Animation", f.move, moves, (move) => frame({ move }))}
              {select(
                "Transition",
                f.transition,
                {
                  zoom: "Zoom",
                  fade: "Fondu",
                  slide: "Glissement",
                  none: "Coupe",
                },
                (transition) => frame({ transition }),
              )}
              {d.kind === "popup" &&
                select(
                  "Passage",
                  f.trigger,
                  { auto: "Automatique", tap: "Au toucher" },
                  (trigger) => frame({ trigger }),
                )}
              {select("Image de la scène", f.image, options, (image) =>
                frame({ image }),
              )}
              {select("Article mis en avant", String(f.rank), ranks, (v) =>
                frame({ rank: +v }),
              )}
              <label>
                Teinte de la scène
                <input
                  type="color"
                  value={f.color || d.color}
                  onChange={(e) => frame({ color: e.target.value })}
                />
              </label>
              <button onClick={() => play(true)}>Lire cette scène</button>
              <div data-field="sceneSound" data-error={!!err("sceneSound")}><AudioSettings
                name="Effet de scène"
                value={f.cue}
                assets={assets}
                patch={(cue) => frame({ cue })}
              /><span className={s.invalid}>{err("sceneSound")}</span></div>
              <AudioSettings
                name="Musique de fond"
                value={plan.music}
                assets={assets}
                patch={(music) => apply({ music })}
              />
              <p>
                Les sons ne démarrent qu’après activation. Les décors et widgets
                intégrés à la page restent silencieux au défilement.
              </p>
            </>
          ) : (
            <>
              <div className={s.tools}>
                {select("Ajouter un calque", kind, layerNames, addKind)}
                <button
                  disabled={layers.length >= 72 || d.poster}
                  onClick={() =>
                    add(
                      layer(kind, uid(), {
                        ...(kind === "background"
                          ? { x: 0, y: 0, w: 100, h: 100 }
                          : kind === "logo"
                            ? { w: 32, h: 10 }
                            : {}),
                        text:
                          kind === "button"
                            ? d.action
                            : kind === "subtitle"
                              ? ""
                              : kind === "logo" ? officialLogo.text : layerNames[kind],
                      }),
                    )
                  }
                >
                  + Ajouter
                </button>
              </div>
              <div className={s.stack}>
                {[...layers].reverse().map((x) => (
                  <button
                    key={x.id}
                    aria-pressed={l === x}
                    onClick={() => {
                      choose(x.id);
                      if (x.scene)
                        go(scenes.findIndex((f) => f.id === x.scene));
                    }}
                  >
                    {layerNames[x.kind]} {x.locked ? " · verrouillé" : ""}
                    {x.hidden ? " · masqué" : ""}
                    <em
                      style={{
                        marginLeft: x.start + "%",
                        width: x.end - x.start + "%",
                      }}
                    />
                  </button>
                ))}
              </div>
              {l && (
                <>
                  <div className={s.tools}>
                    <button
                      title="Verrouiller"
                      onClick={() => set({ locked: !l.locked })}
                    >
                      {l.locked ? <Lock /> : <Unlock />}
                    </button>
                    <button
                      title="Afficher ou masquer"
                      disabled={l.locked}
                      onClick={() => set({ hidden: !l.hidden })}
                    >
                      {l.hidden ? <EyeOff /> : <Eye />}
                    </button>
                    <button
                      title="Dupliquer le calque"
                      disabled={layers.length >= 72}
                      onClick={() =>
                        add({
                          ...l,
                          id: uid(),
                          locked: false,
                          y: Math.min(100 - l.h, l.y + 3),
                        })
                      }
                    >
                      <Copy />
                    </button>
                    <button
                      title="Supprimer le calque"
                      disabled={l.locked}
                      onClick={() => {
                        apply({ layers: layers.filter((x) => x !== l) });
                        choose("");
                      }}
                    >
                      <Trash2 />
                    </button>
                    {[-1, 1].map((n) => (
                      <button
                        title={n < 0 ? "Reculer" : "Avancer"}
                        key={n}
                        disabled={l.locked || !layers[li + n]}
                        onClick={() =>
                          apply({ layers: shift(layers, li, li + n) })
                        }
                      >
                        {n < 0 ? <ChevronDown /> : <ChevronUp />}
                      </button>
                    ))}
                  </div>
                  <fieldset disabled={l.locked}>
                    {l.kind === "logo" && <LogoSettings mark={l} change={set} assets={assets} />}
                    {["title", "subtitle", "badge", "button", "text"].includes(
                      l.kind,
                    ) && (
                      <label>
                        Contenu
                        <input
                          maxLength={title ? 65 : 150}
                          value={
                            title
                              ? d.title
                              : l.kind === "subtitle"
                                ? d.subtitle || l.text
                                : l.text
                          }
                          onChange={(e) =>
                            title
                              ? apply({}, { title: e.target.value })
                              : l.kind === "subtitle"
                                ? apply(
                                    {
                                      layers: layers.map((x) =>
                                        x.id === l.id ? { ...x, text: "" } : x,
                                      ),
                                    },
                                    { subtitle: e.target.value },
                                  )
                                : set({ text: e.target.value })
                          }
                        />
                      </label>
                    )}
                    {["background", "image", "decor"].includes(l.kind) &&
                      select(
                        "Image de la bibliothèque",
                        l.src,
                        options,
                        (src) => set({ src }),
                      )}
                    {l.kind === "product" &&
                      select("Produit", String(l.rank), ranks, (v) =>
                        set({ rank: +v }),
                      )}
                    <div className={s.tools}>
                      {["Gauche", "Centrer", "Droite"].map((name, n) => (
                        <button
                          key={name}
                          onClick={() => set({ x: ((100 - l.w) * n) / 2 })}
                        >
                          {name}
                        </button>
                      ))}
                      <button onClick={() => set({ y: (100 - l.h) / 2 })}>
                        Milieu
                      </button>
                    </div>
                    <div className={s.group}>
                      {range(
                        "X (%)",
                        l.x,
                        0,
                        100 - l.w,
                        (x) => set({ x }),
                        0.1,
                      )}
                      {range(
                        "Y (%)",
                        l.y,
                        0,
                        100 - l.h,
                        (y) => set({ y }),
                        0.1,
                      )}
                      {range("Largeur", l.w, 2, 100, (w) =>
                        set({ w, x: Math.min(l.x, 100 - w) }),
                      )}
                      {range("Hauteur", l.h, 2, 100, (h) =>
                        set({ h, y: Math.min(l.y, 100 - h) }),
                      )}
                      {range("Angle", l.angle, -180, 180, (angle) =>
                        set({ angle }),
                      )}
                      {range("Opacité", l.opacity, 0, 100, (opacity) =>
                        set({ opacity }),
                      )}
                      {[
                        "badge",
                        "gradient",
                        "shape",
                        "subtitle",
                        "button",
                      ].includes(l.kind) && (
                        <>
                          <label>
                            Couleur
                            <input
                              type="color"
                              value={l.color}
                              onChange={(e) => set({ color: e.target.value })}
                            />
                          </label>
                          <label>
                            Contraste
                            <input
                              type="color"
                              value={l.accent}
                              onChange={(e) => set({ accent: e.target.value })}
                            />
                          </label>
                        </>
                      )}
                    </div>
                    {select(
                      "Visibilité",
                      l.scene,
                      {
                        "": "Toute la séquence",
                        ...Object.fromEntries(
                          scenes.map((x) => [x.id, x.name]),
                        ),
                      },
                      (scene) => set({ scene }),
                    )}
                    {select("Mouvement", l.move, moves, (move) =>
                      set({ move }),
                    )}
                    {range("Apparition (%)", l.start, 0, l.end - 1, (start) =>
                      set({ start }),
                    )}
                    {range("Disparition (%)", l.end, l.start + 1, 100, (end) =>
                      set({ end }),
                    )}
                    {["title", "text"].includes(l.kind) && (
                      <>
                        <div className={s.samples}>
                          {Object.entries(finishes).map(([id, name]) => (
                            <button
                              title={name}
                              key={id}
                              aria-pressed={cur === id}
                              onClick={() =>
                                title
                                  ? apply({}, { finish: id as Layer["finish"] })
                                  : set({ finish: id as Layer["finish"] })
                              }
                            >
                              <img
                                alt={name}
                                src={vector(
                                  lettering({
                                    title: "Offre",
                                    finish: id as Layer["finish"],
                                    typeSize: 110,
                                  }).xml,
                                )}
                              />
                            </button>
                          ))}
                        </div>
                        {select(
                          "Police",
                          l.style.font || "",
                          {
                            "": "Du modèle",
                            serif: "Avec empattements",
                            "sans-serif": "Sans empattements",
                            monospace: "Chasse fixe",
                          },
                          (font) => style({ font: font || undefined }),
                        )}
                        {range(
                          "Corps",
                          title ? d.typeSize : l.size,
                          title ? 65 : 30,
                          title ? 115 : 150,
                          (size) =>
                            title
                              ? apply({}, { typeSize: size })
                              : set({ size }),
                        )}
                        {range(
                          "Graisse",
                          l.style.weight ?? 900,
                          400,
                          900,
                          (weight) => style({ weight }),
                          100,
                        )}
                        {range(
                          "Espacement",
                          l.style.tracking ?? 0,
                          -4,
                          12,
                          (tracking) => style({ tracking }),
                        )}
                        {range("Contour", l.style.edge ?? 2, 0, 15, (edge) =>
                          style({ edge }),
                        )}
                        {range(
                          "Extrusion",
                          l.style.depth ?? 10,
                          0,
                          30,
                          (depth) => style({ depth }),
                        )}
                        <div className={s.group}>
                          {(["face", "shadow", "shine"] as const).map(
                            (k, j) => (
                              <label key={k}>
                                {["Dégradé", "Ombre", "Reflet"][j]}
                                <input
                                  type="color"
                                  value={
                                    l.style[k] ||
                                    ["#ffbd38", "#310800", "#ffffff"][j]
                                  }
                                  onChange={(e) =>
                                    style({ [k]: e.target.value })
                                  }
                                />
                              </label>
                            ),
                          )}
                        </div>
                        <button
                          onClick={() => style({ italic: !l.style.italic })}
                        >
                          Italique
                        </button>
                        <button
                          onClick={() =>
                            style({ glint: l.style.glint === false })
                          }
                        >
                          Reflets
                        </button>
                        <button onClick={() => set({ style: {} })}>
                          Style initial
                        </button>
                      </>
                    )}
                  </fieldset>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {d.kind === "festive" && (
        <>
          <h3>Habiller plusieurs zones</h3>
          <nav>
            {positions("festive", d.pages).map(([key, name]) => (
              <button
                key={key}
                disabled={d.slot === key}
                aria-pressed={d.slot === key || plan.zones.includes(key)}
                onClick={() =>
                  apply({
                    zones: plan.zones.includes(key)
                      ? plan.zones.filter((z) => z !== key)
                      : [...plan.zones, key],
                  })
                }
              >
                {name}
              </button>
            ))}
          </nav>
          <div className={s.group}>
            {range("Épaisseur", plan.thickness, 6, 65, (thickness) =>
              apply({ thickness }),
            )}
            {range("Densité", plan.density, 1, 12, (density) =>
              apply({ density }),
            )}
            {range("Opacité", plan.alpha, 0, 100, (alpha) => apply({ alpha }))}
            {range("Taille", plan.scale, 50, 160, (scale) => apply({ scale }))}
            {range("Décalage", plan.shift, -30, 30, (shift) =>
              apply({ shift }),
            )}
          </div>
        </>
      )}
      {d.kind === "launch" && (
        <div className={s.group}>
          {select(
            "Compte à rebours",
            plan.clock,
            {
              skip: "Passer · 10 s",
              ring: "Cercle",
              number: "Chiffres",
              bar: "Barre",
            },
            (clock) => apply({ clock }),
          )}
          {select(
            "Position",
            plan.corner,
            {
              tr: "Haut droite",
              tl: "Haut gauche",
              br: "Bas droite",
              bl: "Bas gauche",
            },
            (corner) => apply({ corner }),
          )}
        </div>
      )}
    </article>
  );
}
