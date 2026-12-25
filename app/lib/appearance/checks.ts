import { finishes } from "./art";
import {
  layerNames,
  moves,
  roles,
  sounds,
  duration,
  overlaps,
  type Score,
  type Cue,
} from "./score";
import { productLimit, positions, type Draft, type Campaign } from "./model";
export type Fault = { field: string; message: string };
const uuid = (v: string) =>
  typeof v === "string" &&
  /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const color = (v: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const str = (v: string, n = 80) => typeof v === "string" && v.length <= n;
const range = (v: number, min: number, max: number) =>
  Number.isFinite(v) && v >= min && v <= max;
function only(x: object, keys: string) {
  return (
    !!x &&
    typeof x === "object" &&
    !Array.isArray(x) &&
    Object.keys(x).every((k) => keys.split(" ").includes(k))
  );
}
export function scoreError(s: Score, urls = false) {
  const media = (v: string) =>
    v === "" || (urls ? str(v, 2048) && /^https:\/\//.test(v) : uuid(v));
  const cue = (v: Cue) =>
    only(v, "src volume delay length") &&
    str(v.src, 2048) &&
    (media(v.src) || Object.hasOwn(sounds, v.src)) &&
    range(v.delay, 0, 60000) &&
    range(v.length, 50, 180000) &&
    range(v.volume, 0, 100);
  const key = (v: string) =>
    typeof v === "string" && /^[a-zA-Z0-9_-]{1,45}$/.test(v);
  if (
    !only(
      s,
      "version layers scenes music repeat zone clock corner window zones thickness density alpha scale shift",
    ) ||
    s.version !== 1 ||
    JSON.stringify(s).length > 88000 ||
    !Array.isArray(s.scenes) ||
    s.scenes.length < 1 ||
    s.scenes.length > 24 ||
    !Array.isArray(s.layers) ||
    s.layers.length > 72 ||
    !cue(s.music)
  )
    return "Gardez 1 à 24 scènes et 72 calques maximum. Vérifiez la piste de fond.";
  if (
    !str(s.zone) ||
    !["once", "daily", "weekly"].includes(s.repeat) ||
    !range(s.window, 1, s.repeat === "daily" ? 1440 : 10080) ||
    !["ring", "skip", "bar", "number"].includes(s.clock) ||
    !["tl", "tr", "bl", "br"].includes(s.corner) ||
    !Array.isArray(s.zones) ||
    s.zones.length > 10 ||
    !s.zones.every((z) => key(z)) ||
    !range(s.thickness, 6, 65) ||
    !range(s.scale, 50, 160) ||
    !range(s.alpha, 0, 100) ||
    !range(s.density, 1, 12) ||
    !range(s.shift, -30, 30)
  )
    return "Vérifiez les zones, le cadrage et la répétition.";
  try {
    new Intl.DateTimeFormat("fr", { timeZone: s.zone });
  } catch {
    return "Choisissez un fuseau horaire valide.";
  }
  const ids = new Set<string>();
  for (const [i, f] of s.scenes.entries()) {
    if (
      !only(
        f,
        "id name role ms text image color rank move transition trigger cue",
      ) ||
      !key(f.id) ||
      ids.has(f.id) ||
      !str(f.name) ||
      !f.name.trim() ||
      !str(f.text, 150) ||
      !Object.hasOwn(roles, f.role) ||
      !Object.hasOwn(moves, f.move) ||
      !range(f.ms, 250, 60000) ||
      !Number.isInteger(f.ms) ||
      !Number.isInteger(f.rank) ||
      !range(f.rank, 0, 23) ||
      !media(f.image) ||
      (f.color !== "" && !color(f.color)) ||
      !["fade", "zoom", "slide", "none"].includes(f.transition) ||
      !["auto", "tap"].includes(f.trigger) ||
      !cue(f.cue) ||
      (f.cue.src && f.cue.delay >= f.ms)
    )
      return (
        "Scène " +
        (i + 1) +
        " • indiquez un nom, une durée de 0,25 à 60 s et un son commençant avant la fin."
      );
    ids.add(f.id);
  }
  const seen = new Set<string>();
  for (const [i, l] of s.layers.entries()) {
    const t = l?.style;
    if (
      !only(
        l,
        "id kind x y w h angle opacity hidden locked text src rank color accent finish size style move scene start end logo",
      ) ||
      !key(l.id) ||
      seen.has(l.id) ||
      !Object.hasOwn(layerNames, l.kind) ||
      !Object.hasOwn(moves, l.move) ||
      !Object.hasOwn(finishes, l.finish) ||
      !str(l.text, 150) ||
      (l.logo !== undefined && (
        l.kind !== "logo" ||
        !only(l.logo, "mode split background alpha radius gradient to outline shadow") ||
        !["official","text","image"].includes(l.logo.mode) ||
        typeof l.logo.gradient !== "boolean" ||
        ![l.logo.to,l.logo.outline,l.logo.shadow].every(color) ||
        (l.logo.mode !== "image" && !!l.src) ||
        !Number.isInteger(l.logo.split) ||
        !range(l.logo.split, 0, 150) ||
        !color(l.logo.background) ||
        !range(l.logo.alpha, 0, 100) ||
        !range(l.logo.radius, 0, 35)
      )) ||
      !media(l.src) ||
      !color(l.color) ||
      !color(l.accent) ||
      !range(l.x, 0, 100 - l.w + 0.001) ||
      !range(l.y, 0, 100 - l.h + 0.001) ||
      !range(l.w, 2, 100) ||
      !range(l.h, 2, 100) ||
      !range(l.angle, -180, 180) ||
      !Number.isInteger(l.rank) ||
      !range(l.rank, 0, 23) ||
      !range(l.opacity, 0, 100) ||
      !range(l.size, 30, 150) ||
      !range(l.start, 0, 99) ||
      !range(l.end, l.start + 1, 100) ||
      (l.scene !== "" && !ids.has(l.scene)) ||
      typeof l.hidden !== "boolean" ||
      typeof l.locked !== "boolean" ||
      !only(
        t,
        "font weight tracking italic edge depth shadow face shine glint",
      ) ||
      (t.font !== undefined &&
        !["serif", "sans-serif", "monospace"].includes(t.font)) ||
      !range(t.weight ?? 700, 400, 900) ||
      !range(t.tracking ?? 0, -4, 12) ||
      !range(t.edge ?? 1, 0, 15) ||
      !range(t.depth ?? 1, 0, 30) ||
      [t.face, t.shadow, t.shine].some((v) => v !== undefined && !color(v)) ||
      [t.italic, t.glint].some((v) => v !== undefined && typeof v !== "boolean")
    )
      return (
        "Calque " +
        (i + 1) +
        " • vérifiez la position, les dimensions, l’apparition et le style."
      );
    seen.add(l.id);
  }
  return "";
}
export function faults(
  d: Draft & { id?: string },
  others: Campaign[] = [],
  publish = false,
) {
  const out: Fault[] = [];
  const add = (field: string, message: string) => out.push({ field, message });
  if (!d.title.trim() || d.title.length > 65)
    add("title", "Saisissez un titre de 1 à 65 caractères.");
  if (!d.action.trim() || d.action.length > 36)
    add("action", "Donnez un libellé court au bouton.");
  if (
    !["cart", "product", "home", "search", "categories"].includes(d.destination)
  )
    add("destination", "Choisissez une destination.");
  if (d.poster && !d.image)
    add(
      "image",
      "Choisissez l’affiche ou désactivez le mode affiche complète.",
    );
  if (!range(d.duration, 250, d.kind === "launch" ? 60000 : 6000))
    add(
      "duration",
      "Indiquez une durée de 250 à " +
        (d.kind === "launch" ? 60000 : 6000) +
        " ms.",
    );
  if (d.ends && d.starts && d.ends <= d.starts)
    add("ends", "Placez la fin après le début de la campagne.");
  if (publish && d.ends && Date.parse(d.ends) <= Date.now())
    add("ends", "Programmez une fin dans le futur.");
  if (d.from && d.until && d.until <= d.from)
    add("until", "La fin du filtre de promotion doit suivre son début.");
  if (["widget", "popup"].includes(d.kind)) {
    if (publish && !d.ends)
      add("ends", "Indiquez la fin du compte à rebours commercial.");
    if (d.mode === "manual" && !d.ids.length)
      add("ids", "Choisissez au moins un article disponible.");
    if (d.max && d.min > d.max)
      add("max", "Le maximum doit être supérieur ou égal au minimum.");
  }
  for (const [key, a, b] of [
    ["discount", 0, 100],
    ["stock", 1, 999999],
    ["limit", 1, productLimit(d.kind)],
    ["min", 0, 1e10],
    ["max", 0, 1e10],
    ["priority", 0, 9999],
    ["frequency", 0, 8760],
    ["speed", 0.5, 2],
    ["intensity", 0, 10],
    ["typeSize", 65, 115],
  ] as const)
    if (!range(d[key], a, b) || (key !== "speed" && !Number.isInteger(d[key])))
      add(key, "Entrez une valeur entre " + a + " et " + b + ".");
  if (d.maxViews !== undefined && (d.kind !== "popup" || !Number.isInteger(d.maxViews) || !range(d.maxViews, 0, 1000) || d.frequency !== 0))
    add("maxViews", "Choisissez entre 0 et 1000 affichages, ou conservez l’ancienne fréquence.");
  const s = d.studio;
  if (s) {
    const e = scoreError(s);
    if (e) add("studio", e);
    else {
      if (s.repeat !== "once" && !d.starts)
        add("starts", "Fixez une heure de départ pour les répétitions.");
      if (d.kind === "launch" && duration(s) !== d.duration)
        add(
          "duration",
          "La somme des scènes doit correspondre à la durée du lancement.",
        );
      if (
        d.kind === "festive" &&
        s.zones.some(
          (z) => !positions("festive", d.pages).some(([k]) => k === z),
        )
      )
        add("slot", "Choisissez des zones compatibles avec toutes les pages.");
      for (const l of s.layers)
        if (
          !l.hidden &&
          (["image", "background", "decor"].includes(l.kind) || l.logo?.mode === "image") &&
          !l.src
        )
          add(
            "studio",
            "Calque " +
              (l.text || l.id) +
              " • sélectionnez une image ou masquez le calque.",
          );
    }
  }
  if (publish)
    for (const o of others)
      if (overlaps(d, o))
        add(
          "priority",
          "Créneau partagé avec « " +
            o.title +
            " ». Changez la priorité ou les dates.",
        );
  return out;
}
