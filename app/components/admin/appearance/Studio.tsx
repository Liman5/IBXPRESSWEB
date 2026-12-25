"use client";
import { Agenda, guides } from "./Agenda";
import Archive from "./Archive";
import { Editor } from "./Editor";
import { Brand } from "./Canvas";
import {notifyAdminResult} from "../AdminSaveFeedback";
import {
  assetPath,inWindow,layer,
  score,
  fromZone,
  zoneInput,
  defaults,
  mediaIds,
  duration,
} from "../../../lib/appearance/score";
import { faults, type Fault } from "../../../lib/appearance/checks";
import { filterSummary, incompatibilities, manualSelectionReset, type PickerResult } from "../../../lib/appearance/picker";
import w from "./work.module.css";
const steps = [
  "Informations générales",
  "Design et apparence",
  "Animations et audio",
  "Produits et ciblage",
  "Programmation",
  "Simulation et publication",
];
const sectionOf = (field: string) =>
  ["title", "subtitle", "template"].includes(field)
    ? 0
    : ["studio", "image", "art", "typeSize"].includes(field)
      ? 1
      : ["duration", "speed", "intensity","sceneName","sceneMs","sceneSound"].includes(field)
        ? 2
        : [
              "ids",
              "sellers",
              "mode",
              "discount",
              "min",
              "max",
              "stock",
              "category",
              "limit",
              "from",
              "until",
              "destination",
              "action",
              "slot",
            ].includes(field)
          ? 3
          : 4;
import React, { useState, useCallback, useEffect } from "react";
import { getAccessToken } from "../../../lib/delivery/clientApi";
import { SHOP_CATEGORY_OPTIONS } from "../../../lib/products/categories";
import {
  templates,
  sections,
  positions,
  preset, productLimit,
  modes,
  pages,
  type Kind,
  type Offer,
  type Asset,
  type Campaign,
  type Draft,
  type Page,
} from "../../../lib/appearance/model";
import { finishes, motions } from "../../../lib/appearance/art";
import {Management} from "../../benefits/Management";
import Preview from "./Preview";
import styles from "./studio.module.css";

type Edit = Draft & Partial<Pick<Campaign, "id" | "revision">>;
type Snapshot = {
  archives?:{id:string;label:string;folder:string}[];
  campaigns: Campaign[];
  assets: Asset[];
  history: {
    campaign_id: string;
    created_at: string;
    actor: string;
    revision: number;
    snapshot: { config: Draft; enabled: boolean; published: boolean };
  }[];
};
export async function request<T>(
  url = "",
  data?: unknown,
  method = data ? "POST" : "GET",
): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw Error("Connectez-vous avec un compte habilité.");
  const file = data instanceof FormData;
  const res = await fetch("/api/admin/appearance" + url, {
    method,
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + token,
      ...(file ? {} : { "Content-Type": "application/json" }),
    },
    body: file ? data : JSON.stringify(data),
  });
  const payload = await res.json();
  if (!res.ok || !payload.ok)
    throw Error(payload.error || "Opération impossible.");
  return payload.data;
}

function list<T extends string>(items: T[], v: T) {
  return items.includes(v) ? items.filter((x) => x !== v) : [...items, v];
}

export default function Studio({ showProfileCards = false }: { showProfileCards?: boolean } = {}) {
  const [kind, change] = useState<Kind>("launch");
  const [data, load] = useState<Snapshot>({
    campaigns: [],
    assets: [],
    history: [],
  });
  const [notice, say] = useState("Chargement…");
  const [busy, setBusy] = useState(false);
  const [hiddenRevisions, setHiddenRevisions] = useState<string[]>([]);
  const [hiddenCampaigns, setHiddenCampaigns] = useState<string[]>([]);
  const [showHiddenHistory, setShowHiddenHistory] = useState(false);
  const [showHiddenCampaigns, setShowHiddenCampaigns] = useState(false);
  useEffect(() => {
    const readHidden = (key: string): string[] => {
      try {
        const value = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string").slice(-1000) : [];
      } catch { return []; }
    };
    setHiddenRevisions(readHidden("ibx:studio:hidden-revisions:v1"));
    setHiddenCampaigns(readHidden("ibx:studio:hidden-campaigns:v1"));
  }, []);
  function hideEntry(key: string, id: string, hidden: boolean) {
    const revisions = key === "revisions";
    const next = (revisions ? hiddenRevisions : hiddenCampaigns).filter(x => x !== id);
    if (hidden) next.push(id);
    (revisions ? setHiddenRevisions : setHiddenCampaigns)(next);
    try { localStorage.setItem("ibx:studio:hidden-" + key + ":v1", JSON.stringify(next.slice(-1000))); } catch {}
  }
  const [states, set] = useState(
    () =>
      Object.fromEntries(
        Object.keys(sections).map((k) => [k, preset(k as Kind)]),
      ) as Record<Kind, Edit>,
  );
  const refresh = useCallback(async () => {
    load(await request<Snapshot>());
  }, []);
  useEffect(() => {
    refresh()
      .then(() => say(""))
      .catch((e) => say(e.message));
  }, [refresh]);
  const d = states[kind];
  const put = (next: Edit) => set((old) => ({ ...old, [kind]: next }));
  const patch = (changes: Partial<Edit>) => {
    if (
      d.studio && !Object.hasOwn(changes,"studio") &&
      changes.duration !== undefined &&
      d.studio.scenes.length === 1
    )
      changes.studio = {
        ...d.studio,
        scenes: [{ ...d.studio.scenes[0], ms: changes.duration }],
      };
    if(changes.art!==undefined&&d.studio&&!Object.hasOwn(changes,"studio")&&kind!=="festive"){const layers=d.studio.layers.filter(l=>l.id!=="art");if(changes.art)layers.push(layer("image","art",{src:changes.art,x:66,y:12,w:26,h:19})); changes.studio={...d.studio,layers}}
 if (changes.motion && d.studio&&!Object.hasOwn(changes,"studio"))
      changes.studio = {
        ...d.studio,
        layers: d.studio.layers.map((l) =>
          l.kind === "title"
            ? {
                ...l,
                move:
                  defaults({ ...d, ...changes }).layers.find(
                    (x) => x.kind === "title",
                  )?.move ?? "fade",
              }
            : l,
        ),
      };
    put({ ...d, ...changes });
    report(old=>old.filter(e=>!Object.hasOwn(changes,e.field)&&!(changes.studio&&e.field.startsWith("scene"))));
  };
  const [mode, tab] = useState<
    "quick" | "editor" | "agenda" | "home" | "media"
  >("home");
  const [step, stepTo] = useState(0),
    [issues, report] = useState<Fault[]>([]),
    [index, go] = useState(0),
    [when, simulate] = useState("");
  const [command, send] = useState({
    nonce: 0,
    index: 0,
    start: false,
    only: false,
  });
  const [items, loadItems] = useState<Offer[]>([]),
    [failure, explain] = useState("");
  const zone = score(d).zone;
  function play(only: boolean) {
    send((prev) => ({
      nonce: prev.nonce + 1,
      index: only ? index : 0,
      start: true,
      only,
    }));
  }
  function jump(field: string) {
    const n = sectionOf(field);
    if(field==="sceneName"||field==="sceneMs"||field==="sceneSound"){
      tab("editor");stepTo(2)
      go(Math.max(0,score(d).scenes.findIndex(f=>!f.name.trim()||f.ms<250||f.ms>60000||f.cue.src&&f.cue.delay>=f.ms)))
    }else if (field === "studio") {
      tab("editor");
      stepTo(1);
    } else if (field === "image" || field === "art") tab("media");
    else {
      tab("quick");
      stepTo(n);
    }
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el =
          document.querySelector<HTMLElement>('[data-field="' + field + '"]') ||
          document.querySelector<HTMLElement>('[data-step="' + n + '"]');
        el?.closest("details")?.setAttribute("open", "");el?.querySelector("details")?.setAttribute("open","");
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.querySelector<HTMLElement>("input,select,button")?.focus({
          preventScroll: true,
        });
      }),
    );
  }
  const err = (field: string) => issues.find((e) => e.field === field)?.message;
  const feedback = (field: string) =>
    err(field) && <span className={w.invalid}>{err(field)}</span>;
  function open(v: Edit) {
    change(v.kind);
    set((old) => ({ ...old, [v.kind]: v }));
    report([]);
    go(0);
    tab("quick");
    say("");
    send((c) => ({ ...c, nonce: c.nonce + 1, index: 0, start: false }));
  }
  const needs =
    d.kind === "widget" ||
    d.kind === "popup" ||
    !!d.studio?.layers.some((l) => l.kind === "product");
  useEffect(() => {
    let live = true;
    loadItems([]);
    explain("");
    if (!needs) return;
    const id = setTimeout(() => {
      loadOffers(d)
        .then((rows) => {
          if (live) {
            loadItems(rows);
            if (!rows.length) {
              const filters=filterSummary(d);
              explain("Aucun produit disponible avec ces critères cumulés. "+(filters.length?"Filtres actifs : "+filters.join(" · ")+". ":"")+"Vérifiez les articles dans Produits et ciblage.");
            }
          }
        })
        .catch((e) => {
          if (live) explain(e.message);
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [
    needs,
    d.kind,
    d.template,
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
  ]);
  const advanced = mode === "editor",
    quick = mode === "quick",
    gallery = mode === "media";
  const show = (i: number) => quick || (advanced && step === i);
  const [seeded, mark] = useState(false);
  useEffect(() => {
    if(seeded)return;
    const params=new URLSearchParams(location.search);
    const id=params.get("campaign"),proposal=params.get("proposal");
    const display=(row:Edit)=>{
      open(row);
      tab("editor");
      stepTo(params.get("view")==="edit"?1:5);
      if(params.get("view")==="play")play(false);
    };
    if(proposal){
      mark(true);
      void request<Edit>("?proposal="+encodeURIComponent(proposal)).then(display).catch(e=>say(e.message));
    }else if(data.campaigns.length){
      mark(true);
      const row=data.campaigns.find(x=>x.id===id);
      if(row)display(row);
    }
  }, [data, seeded]);

  const campaigns = data.campaigns.filter((c) => c.kind === kind);
  async function run(fn: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await fn();
      await refresh();
      say(message);notifyAdminResult(message);
    } catch (e) {
      const text = (e as Error).message;
      say(text);
      const [key, msg] = text.split(" • ");
      if (msg && /^[a-zA-Z]+$/.test(key)) {
        report([{ field: key, message: msg }]);
        jump(key);
      }
    } finally {
      setBusy(false);
    }
  }
  function save(published: boolean, enabled: boolean) {
    const candidate = { ...d, studio: score(d), published, enabled };
    const errors = faults(candidate, data.campaigns, enabled);
    if (published && !enabled && offers && !d.ends)
      errors.push({ field: "ends", message: "Indiquez une date de fin." });
    if (enabled && needs && !items.length)
      errors.push({
        field: "ids",
        message: failure || "Attendez le catalogue ou modifiez vos critères.",
      });
    for(const error of errors){if(error.field==="studio"&&error.message.startsWith("Scène ")){const f=candidate.studio.scenes[Number(error.message.split(" ")[1])-1];error.field=!f?.name.trim()?"sceneName":f.ms<250||f.ms>60000?"sceneMs":"sceneSound"}}
    report(errors);
    if (errors.length) {
      jump(errors[0].field);
      return;
    }
    if (
      enabled &&
      !confirm(
        "Confirmer la diffusion de « " +
          d.title +
          " » " +
          (d.starts
            ? "à partir du " + zoneInput(d.starts, zone)
            : "dès maintenant") +
          " ?",
      )
    )
      return;
    const needsConfirmation = published || !!data.campaigns.find(c => c.id === d.id)?.published;
    if (!enabled && needsConfirmation && !confirm(
      (published ? "Publier en pause" : "Repasser en brouillon") + " et arrêter toute diffusion de « " + d.title + " » ?"
    )) return;
    void run(async () => {
      const next = await request<Campaign>("", {
        campaign: candidate,
        confirm: needsConfirmation,
        id: d.id,
        revision: d.revision,
      });
      put(next);
    }, "Version enregistrée.");
  }
  function pauseAll() {
    if (
      !confirm(
        "Désactiver toutes les campagnes de cette rubrique, y compris les diffusions programmées ?",
      )
    )
      return;
    void run(async () => {
      const rows = await request<Pick<Campaign, "id" | "revision">[]>("", {
        pauseAll: kind,
        confirm: true,
      });
      const current = rows.find((r) => r.id === d.id);
      if (current && current.revision === (d.revision ?? 0) + 1)
        patch({ enabled: false, revision: current.revision });
    }, "Diffusion désactivée pour cette rubrique.");
  }
  const widget = kind === "widget",
    festive = kind === "festive",
    launch = kind === "launch",
    offers = widget || kind === "popup";
  const field = (
    k: keyof Draft,
    label: string,
    type = "text",
    settings: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label data-field={k} data-error={!!err(k)}>
      {label}
      <input
        {...settings}
        type={type}
        value={
          type === "datetime-local"
            ? zoneInput(String(d[k]), zone)
            : String(d[k])
        }
        onChange={(e) => {
          const v = e.target.value;
          patch({
            [k]:
              type === "number"
                ? Number(v)
                : type === "datetime-local" && v
                  ? fromZone(v, zone)
                  : v,
          });
        }}
      />
      {feedback(k)}
    </label>
  );
  const combo = (
    k: keyof Draft,
    label: string,
    options: Record<string, string>,
  ) => (
    <label data-field={k} data-error={!!err(k)}>
      {label}
      <select
        value={String(d[k])}
        onChange={(e) => patch({ [k]: e.target.value })}
      >
        {Object.entries(options).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      {feedback(k)}
    </label>
  );
  const chooseTemplate = (t: string) => {
    const next = preset(kind, t);go(0);
    patch({
      studio: undefined,
      template: t,
      title: next.title,subtitle:next.subtitle,
      finish: next.finish,
      motion: next.motion,
      color: next.color,
      accent: next.accent,
      mode: next.mode,
    });
  };
  return (
    <section className={styles.studio}>
      <header>
        <div style={{ width: 136, height: 39 }}>
          <Brand />
        </div>
        <h2>Campagnes et apparence</h2>
        <p>
          Préparez vos temps forts, composez vos visuels et vérifiez leur
          diffusion.
        </p>
        <div className={w.tools}>
          <button aria-pressed={mode === "home"} onClick={() => tab("home")}>
            Vue d’ensemble ·{" "}
            {
              data.campaigns.filter(
                (c) =>
                  c.enabled&&inWindow(c,Date.now()),
              ).length
            }{" "}
            en diffusion
          </button>
          <button
            aria-pressed={mode === "agenda"}
            onClick={() => tab("agenda")}
          >
            Calendrier
          </button>
          <button aria-pressed={gallery} onClick={() => tab("media")}>
            Médiathèque
          </button>
          <button aria-pressed={quick} onClick={() => tab("quick")}>
            Mode rapide
          </button>
          <button
            aria-pressed={advanced}
            onClick={() => {
              tab("editor");
              stepTo(1);
            }}
          >
            Studio graphique
          </button>
          <a href="/ai" target="_blank" rel="noreferrer">
            Assistant IBX AI ↗
          </a>
        </div>
      </header>
      {mode==="home"&&<Management assets={data.assets} standalone={showProfileCards}/> }
      <nav>
        {(Object.keys(sections) as Kind[]).map((k) => (
          <button
            key={k}
            disabled={busy}
            aria-pressed={k === kind}
            onClick={() => {
              change(k);
              go(0);
              tab("quick");
              report([]);
              say("");
            }}
          >
            {sections[k]}
          </button>
        ))}
      </nav>
      <div role="status" aria-live="polite">
        {notice}
      </div>
      {(mode === "agenda" || mode === "home") && (
        <Agenda
          rows={data.campaigns}
          open={open}
          when={when}
          simulate={simulate}
          zone={zone}
          calendar={mode === "agenda"}
          start={(k) => open(preset(k))}
          hidden={hiddenCampaigns}
          showHidden={showHiddenCampaigns}
          toggleHidden={() => setShowHiddenCampaigns(v => !v)}
          hide={(id, hidden) => hideEntry("campaigns", id, hidden)}
        />
      )}
      {issues.length > 0 && (
        <article className={w.problems} role="alert">
          <h3>Avant de continuer</h3>
          {issues.map((e, i) => (
            <div key={i}>
              {steps[sectionOf(e.field)]} · {e.message}{" "}
              <button onClick={() => jump(e.field)}>Corriger</button>
            </div>
          ))}
        </article>
      )}
      {advanced && (
        <div className={w.steps}>
          {steps.map((name, n) => (
            <button
              key={name}
              aria-pressed={step === n}
              onClick={() => stepTo(n)}
            >
              {n + 1} · {name}
            </button>
          ))}
        </div>
      )}
      {(advanced || quick || gallery) && (
        <div className={styles.layout}>
          <fieldset disabled={busy}>
            {advanced && (step === 1 || step === 2) && (
              <>
                <Editor
                  key={kind + d.template + (d.id || "")}
                  {...{
                    d,
                    patch,
                    assets: data.assets,
                    items,
                    index,
                    go,
                    play,
                    animation: step === 2,issues,
                  }}
                />
                {feedback("studio")}
              </>
            )}
            {show(0) && (
              <article data-step="0">
                <div className={styles.row}>
                  <h3>{sections[kind]}</h3>
                  <p>{guides[kind]}</p>
                  {campaigns.some((c) => c.enabled) && (
                    <button onClick={pauseAll}>
                      Tout désactiver dans cette rubrique
                    </button>
                  )}
                </div>
                <div className={styles.row}>
                  <label>
                    Campagne
                    <select
                      value={d.id || ""}
                      onChange={(e) =>
                        put(
                          campaigns.find((c) => c.id === e.target.value) ||
                            preset(kind),
                        )
                      }
                    >
                      <option value="">Nouvelle campagne</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.priority} · {c.title} ·{" "}
                          {c.enabled
                            ? "activée"
                            : c.published
                              ? "en pause"
                              : "brouillon"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() => {
                      say("");
                      put(preset(kind));
                    }}
                  >
                    Nouvelle
                  </button>
                  <button
                    onClick={() =>
                      put({
                        ...d,
                        id: undefined,
                        revision: undefined,
                        published: false,
                        enabled: false,
                        title: d.title.slice(0, 53) + " · copie",
                      })
                    }
                  >
                    Dupliquer
                  </button>
                </div>
                <div className={styles.templates}>
                  {Object.entries(templates[kind]).map(([key, label]) => (
                    <button
                      key={key}
                      aria-pressed={key === d.template}
                      onClick={() => chooseTemplate(key)}
                    >
                      {<img loading="lazy" src={assetPath(kind, key)} alt="" />}
                      {label}
                    </button>
                  ))}
                </div>
                {field("title", festive ? "Nom interne" : "Titre", "text", {
                  maxLength: 65,
                })}
                {!festive && (
                  <>
                    {field("subtitle", "Sous-titre", "text", {
                      maxLength: 150,
                    })}
                    <div className={styles.row}>
                      {combo("finish", "Style typographique", finishes)}
                      {combo("motion", "Animation du titre", motions)}
                      {field("typeSize", "Taille (%)", "number", {
                        min: 65,
                        max: 115,
                      })}
                    </div>
                  </>
                )}
              </article>
            )}
            {(show(1) || show(2) || gallery) && (
              <article data-step="1">
                <div className={styles.row}>
                  {field("color", "Fond", "color")}
                  {field("accent", "Accent", "color")}
                  {field("intensity", "Intensité (0–10)", "number", {
                    min: 0,
                    max: 10,
                  })}
                  {field("speed", "Vitesse", "number", {
                    min: 0.5,
                    max: 2,
                    step: 0.1,
                  })}
                </div>
                {!festive && (
                  <div className={styles.row}>
                    {combo("transition", "Transition", {
                      zoom: "Zoom",
                      slide: "Glissement",
                      fade: "Fondu",
                      none: "Aucune",
                    })}
                    {field(
                      "duration",
                      launch ? "Affichage (ms)" : "Animation (ms)",
                      "number",
                      {
                        min: 250,
                        max: launch ? 60000 : 6000,
                        step: 50,
                        disabled: launch && score(d).scenes.length > 1,
                      },
                    )}
                  </div>
                )}
                {launch && (
                  <label>
                    <input
                      type="checkbox"
                      checked={d.rotate}
                      onChange={() => patch({ rotate: !d.rotate })}
                    />{" "}
                    Rotation à chaque démarrage, par priorité
                  </label>
                )}
                {offers && (
                  <div className={styles.row}>
                    {field("action", "Libellé du bouton", "text", {
                      maxLength: 36,
                    })}
                    {combo("destination", "Destination de la sélection", {
                      cart: "Panier",
                      product: "Fiche du premier produit",
                      home: "Accueil",
                      categories: "Catégories",
                      search: "Recherche",
                    })}
                  </div>
                )}
                <p>
                  {launch
                    ? "10 000 ms correspondent à 10 secondes. Pour plusieurs scènes, la durée totale est calculée dans Animations et audio."
                    : "La durée d’animation règle les transitions de la carte. Chaque scène possède son propre minutage."}
                </p>
                <div data-field="image" data-error={!!err("image")}>
                  <Media
                    key={kind + mode}
                    {...{ d, data, patch, run }}
                    expanded={gallery}
                  />
                  {feedback("image")}
                </div>
              </article>
            )}
            {(show(4) || (advanced && step === 3)) && (
              <article data-step="4">
                <h3>Programmation</h3>
                <div className={styles.row}>
                  <label>
                    Fuseau horaire
                    <select
                      value={zone}
                      onChange={(e) =>
                        patch({ studio: { ...score(d), zone: e.target.value } })
                      }
                    >
                      {[
                        ...new Set([
                          zone,
                          "Africa/Abidjan",
                          "Africa/Dakar",
                          "Africa/Conakry",
                          "Africa/Douala",
                          "Africa/Lagos",
                          "Europe/Paris",
                          "UTC",
                          ...Intl.supportedValuesOf("timeZone"),
                        ]),
                      ].map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Répétition
                    <select
                      value={score(d).repeat}
                      onChange={(e) =>
                        patch({
                          studio: {
                            ...score(d),
                            repeat: e.target.value as
                              "daily" | "weekly" | "once",
                          },
                        })
                      }
                    >
                      <option value="once">En continu</option>
                      <option value="daily">Chaque jour</option>
                      <option value="weekly">Chaque semaine</option>
                    </select>
                  </label>
                  {score(d).repeat !== "once" && (
                    <label>
                      Durée par passage (minutes)
                      <input
                        type="number"
                        min={1}
                        value={score(d).window}
                        onChange={(e) =>
                          patch({
                            studio: { ...score(d), window: +e.target.value },
                          })
                        }
                      />
                    </label>
                  )}
                </div>
                <p>
                  Les dates encadrent la diffusion. La fréquence des pop-ups est indépendante du calendrier.
                  La fin de diffusion borne également
                  le décompte commercial.
                </p>

                <div className={styles.row}>
                  {field("starts", "Début de campagne", "datetime-local")}
                  {field(
                    "ends",
                    offers
                      ? "Fin obligatoire à la publication"
                      : "Fin de campagne",
                    "datetime-local",
                  )}
                </div>
                <div className={styles.row}>
                  {field(
                    "priority",
                    "Priorité (la plus élevée d’abord)",
                    "number",
                    { min: 0, max: 9999 },
                  )}
                  {kind === "popup" && (
                    <div data-field="maxViews" data-error={!!err("maxViews")}>
                      <label>Fréquence d'affichage du pop-up
                        <select value={d.maxViews === undefined ? "legacy" : d.maxViews === 0 ? "opening" : "limit"}
                          onChange={e => {
                            if (e.target.value === "legacy") patch({maxViews: undefined, frequency: 24});
                            else patch({maxViews: e.target.value === "opening" ? 0 : 1, frequency: 0});
                          }}>
                          {d.maxViews === undefined && <option value="legacy">Ancien réglage (conservé)</option>}
                          <option value="opening">À chaque ouverture</option>
                          <option value="limit">Limiter le nombre total d'affichages</option>
                        </select>
                      </label>
                      {d.maxViews === undefined && field("frequency", "Délai entre deux vues (h)", "number", {min: 0, max: 8760})}
                      {!!d.maxViews && <label>Nombre maximum d’affichages pendant la campagne
                        <input type="number" min={1} max={1000} step={1} value={d.maxViews} onChange={e => {const n=Number(e.target.value); if(Number.isInteger(n) && n>=1 && n<=1000) patch({maxViews:n});}} />
                      </label>}
                      <p>Une seule fois par ouverture, sur les pages ciblées et pendant la période programmée. Le plafond est mémorisé par compte sur l’appareil de l’utilisateur, pas entre plusieurs appareils. La simulation n’est pas concernée.</p>
                      {feedback("maxViews")}
                    </div>
                  )}
                </div>
                {!launch && (
                  <nav>
                    {(Object.keys(pages) as Page[]).map((p) => (
                      <button
                        key={p}
                        aria-pressed={d.pages.includes(p)}
                        onClick={() => {
                          const targets = list(d.pages, p);
                          if (!targets.length) return;
                          const opts = positions(kind, targets);
                          patch({
                            pages: targets,...(d.studio?{studio:{...d.studio,zones:d.studio.zones.filter(z=>opts.some(([k])=>k===z))}}:{}),
                            slot: opts.some(([s]) => s === d.slot)
                              ? d.slot
                              : opts[0][0],
                          });
                        }}
                      >
                        {pages[p]}
                      </button>
                    ))}
                  </nav>
                )}
                {(widget || festive) &&
                  combo(
                    "slot",
                    "Position sur les pages choisies",
                    Object.fromEntries(positions(kind, d.pages)),
                  )}
              </article>
            )}
            {show(3) && (needs || festive || launch) && (
              <article>
                <h3>Produits du catalogue</h3>
                <p>
                  La sélection automatique est recalculée à la consultation.
                  Pour figer les références tout en actualisant leurs prix,
                  utilisez la sélection manuelle. IBX AI peut préparer une
                  sélection depuis le chat.
                </p>
                {items.length > 0 && (
                  <button
                    onClick={() =>
                      patch({ mode: "manual", ids: items.map((x) => x.id) })
                    }
                  >
                    Figer les {items.length} articles
                  </button>
                )}
                {!festive && (
                  <>
                    <div className={styles.row}>
                      {combo("mode", "Sélection", modes)}
                      {field("limit", "Articles (1–12)", "number", {
                        min: 1,
                        max: 12,
                      })}
                      {field("stock", "Stock minimum", "number", { min: 1 })}
                    </div>
                    <div className={styles.row}>
                      {field("min", "Minimum FCFA", "number")}
                      {field("max", "Maximum (0 = libre)", "number")}
                      {field("discount", "Remise min. (%)", "number")}
                    </div>
                    <label data-field="category" data-error={!!err("category")}>
                      Catégorie des articles
                      <select value={d.category} onChange={e=>patch({category:e.target.value})}>
                        <option value="">Toutes les catégories (aucun filtre)</option>
                        {SHOP_CATEGORY_OPTIONS.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
                        {d.category&&!SHOP_CATEGORY_OPTIONS.some(c=>c.value===d.category)&&
                          <option value={d.category}>Filtre existant : {d.category} (à vérifier)</option>}
                      </select>
                      {d.category&&/^(tout|tous|toutes)(\s+(les\s+)?cat[eé]gories)?$/i.test(d.category.trim())&&
                        <p style={{color:"#934312"}}>« {d.category.trim()} » est enregistré comme un nom de catégorie exact, pas comme toutes les catégories. Choisissez « Toutes les catégories » dans la liste pour enlever ce filtre.</p>}
                      {feedback("category")}
                    </label>
                    <div className={styles.row}>
                      {field(
                        "from",
                        "Promotion valide après",
                        "datetime-local",
                      )}
                      {field(
                        "until",
                        "Début de promotion avant",
                        "datetime-local",
                      )}
                    </div>
                    <p>
                      Le filtre de période utilise les dates des ventes flash.
                      Seuls les prix réellement applicables du catalogue sont
                      affichés.
                    </p>
                  </>
                )}
                <div data-field="ids" data-error={!!err("ids")}>
                  <Picker {...{ d, patch }} />
                  {feedback("ids")}
                </div>
              </article>
            )}
            {show(5) && (
              <article data-step="5">
                <h3>Simulation et publication</h3>
                <p>
                  {d.title} · {score(d).scenes.length} scène(s) · {zone}
                </p>
                <button onClick={() => play(false)}>Rejouer la simulation</button>
                <p>Relancez autant de fois que nécessaire. Aucun enregistrement ni diffusion publique. Pour vérifier une date de programmation, choisissez-la dans le simulateur.</p>
                <nav>
                  <button onClick={() => save(false, false)}>
                    {d.published
                      ? "Dépublier en brouillon"
                      : "Enregistrer le brouillon"}
                  </button>
                  <button onClick={() => save(true, false)}>
                    {d.enabled ? "Désactiver" : "Publier en pause"}
                  </button>
                  <button
                    className={styles.primary}
                    onClick={() => save(true, true)}
                  >
                    {d.enabled ? "Enregistrer en ligne" : "Publier et activer"}
                  </button>
                </nav>
                <p role="status">{notice}</p>
                {d.id && (
                  <details>
                    <summary>Historique des versions · v{d.revision}</summary>
                    <p>Les versions enregistrées sont conservées pour contrôle. Vous pouvez les masquer uniquement sur cet appareil, sans supprimer l'audit.</p>
                    <button aria-pressed={showHiddenHistory} onClick={() => setShowHiddenHistory(v => !v)}>{showHiddenHistory ? "Masquer les versions retirées" : "Afficher les versions retirées"}</button>
                    {data.history
                      .filter((x) => x.campaign_id === d.id && (showHiddenHistory || !hiddenRevisions.includes(x.campaign_id + ":" + x.revision)))
                      .map((x) => (
                        <details key={x.revision}>
                          <summary>
                            v{x.revision} ·{" "}
                            {new Date(x.created_at).toLocaleString("fr")} ·{" "}
                            {x.snapshot.enabled ? "activée" : "inactive"}
                          </summary>
                          <button onClick={() => hideEntry("revisions", x.campaign_id + ":" + x.revision, !hiddenRevisions.includes(x.campaign_id + ":" + x.revision))}>{hiddenRevisions.includes(x.campaign_id + ":" + x.revision) ? "Restaurer dans la liste" : "Retirer de l’affichage"}</button>
                          <pre>{JSON.stringify(x.snapshot, null, 2)}</pre>
                        </details>
                      ))}
                  </details>
                )}
              </article>
            )}
          </fieldset>
          <Preview
            key={kind + d.template + (d.id || "")}
            {...{
              d,
              assets: data.assets,
              items,
              error: failure,
              patch,
              command,
              date: when,
            }}
          />
        </div>
      )}
    </section>
  );
}
async function loadOffers(d: Edit) {
  return request<Offer[]>("", {
    campaign: { ...d, published: false, enabled: false },
    preview: true,
  });
}
type Props = { d: Edit; patch: (p: Partial<Edit>) => void };
function Picker({ d, patch }: Props) {
  const [q, set] = useState(""), [error, say] = useState(""),[loading,wait]=useState(true);
  const [catalog,load]=useState<PickerResult>({items:[],selected:[],productNames:{},sellerNames:{}});
  const ids=d.ids.join(","), sellers=d.sellers.join(",");
  useEffect(() => {
    let ok=true;
    wait(true);
    const t=setTimeout(()=>{
      request<PickerResult>("?"+new URLSearchParams({picker:"1",q,ids,sellers}).toString()).then(v=>{
        if(ok){load(v);say("");wait(false);}
      }).catch(e=>{if(ok){say(e.message);wait(false);}});
    },350);
    return()=>{ok=false;clearTimeout(t);};
  },[q,ids,sellers]);
  const filters=filterSummary(d);
  const selected=new Map(catalog.selected.map(p=>[p.id,p]));
  const reasons=(id:string)=>{
    const p=selected.get(id);
    if(!p)return loading?[]:["Article absent du catalogue public : vérifiez sa visibilité, son prix FCFA, son image et sa disponibilité."];
    return incompatibilities(d,p,Date.now(),true);
  };
  const money=(n:number)=>Number(n).toLocaleString("fr-FR")+" FCFA";
  return <details>
    <summary>Choisir des articles et vendeurs · {d.ids.length} article(s), {d.sellers.length} vendeur(s)</summary>
    {d.kind==="popup"&&<p>Sélection multiple : choisissez jusqu’à {productLimit(d.kind)} articles. La limite affichée augmente automatiquement lors de nouveaux choix.</p>}
    {d.kind!=="festive"&&<>
      <p>Le catalogue ci-dessous permet de choisir les références. Les filtres de catégorie, vendeur, prix, réduction, stock et période se cumulent avec la sélection manuelle.</p>
      <p><b>Filtres facultatifs actifs :</b> {filters.length?filters.join(" · "):"Aucun. Le stock minimum reste de "+d.stock+"."}</p>
      {d.ids.length>0&&filters.length>0&&<><button type="button" onClick={()=>patch(manualSelectionReset(d))}>Conserver les articles choisis, retirer les filtres facultatifs</button>
        <p>Cette option conserve les références cochées, retire les filtres ci-dessus et garde le stock minimum à 1. Les vrais prix et la disponibilité restent contrôlés. Rien n'est publié automatiquement.</p></>}
      {d.sellers.length>0&&<button type="button" onClick={()=>patch({sellers:[]})}>Toutes les boutiques</button>}
      {d.category&&<button type="button" onClick={()=>patch({category:""})}>Toutes les catégories</button>}
    </>}
    <label>Recherche par nom<input value={q} onChange={e=>set(e.target.value)}/></label>
    {error&&<p role="alert">{error}</p>}
    {loading&&<p role="status">Actualisation du catalogue…</p>}
    {!loading&&!error&&!catalog.items.length&&<p>Aucun article trouvé pour cette recherche.</p>}
    <div className={styles.scroll}>
      {catalog.items.map(p=>{
        const conflicts=d.kind==="festive"?[]:incompatibilities(d,p,Date.now(),true);
        const shop=catalog.sellerNames[p.seller_id]||"Boutique";
        return <div key={p.id} style={{padding:"6px 0",borderBottom:"1px solid #e6e1df"}}>
          <div className={styles.row}>
            <img src={p.image||undefined} alt="" width={44}/>
            <button type="button" aria-pressed={d.ids.includes(p.id)} disabled={!d.ids.includes(p.id)&&d.ids.length>=(d.kind==="popup"?productLimit(d.kind):40)} onClick={()=>{const ids=list(d.ids,p.id);patch({ids,mode:"manual",...(d.kind==="popup"&&ids.length>d.limit&&ids.length<=productLimit(d.kind)?{limit:ids.length}:{})})}}>{p.name} · {money(p.price)}</button>
            {d.kind!=="festive"&&<>
              <button type="button" disabled={!d.sellers.includes(p.seller_id)&&d.sellers.length>=40} onClick={()=>patch({sellers:list(d.sellers,p.seller_id)})} aria-pressed={d.sellers.includes(p.seller_id)}>{shop}</button>
              <button type="button" aria-pressed={d.category===p.category} onClick={()=>patch({category:d.category===p.category?"":p.category})}>{p.category}</button>
            </>}
          </div>
          {d.kind!=="festive"&&<p style={{color:conflicts.length?"#934312":"#176e43",margin:"0 0 4px"}}>{conflicts.length?"Incompatible avec les filtres : "+conflicts.join(" · "):"Compatible après sélection · stock "+p.public_stock}</p>}
        </div>
      })}
    </div>
    {!!d.ids.length&&<div>
      <h4>Articles choisis {d.kind!=="festive"&&"· affichage selon les critères réels"}</h4>
      {d.kind!=="festive"&&d.ids.length>d.limit&&<p>Seulement les {d.limit} premiers articles compatibles seront affichés (limite configurée).</p>}
      {d.ids.map(id=>{
        const conflicts=d.kind==="festive"?[]:reasons(id);
        const name=catalog.productNames[id]||"Article "+id.slice(0,8);
        return <div key={id} style={{margin:"5px 0"}}>
          <button type="button" aria-label={"Retirer "+name} onClick={()=>patch({ids:list(d.ids,id)})}>{name} ×</button>
          {conflicts.length>0&&<p style={{color:"#934312"}}>{conflicts.join(" · ")}</p>}
        </div>;
      })}
    </div>}
    {!!d.sellers.length&&<div><h4>Boutiques choisies</h4>
      {d.sellers.map(id=><button type="button" key={id} onClick={()=>patch({sellers:list(d.sellers,id)})}>{catalog.sellerNames[id]||"Boutique "+id.slice(0,8)} ×</button>)}
    </div>}
  </details>;
}

function Media({
  expanded,
  d,
  patch,
  data,
  run,
}: Props & {
  data: Snapshot;
  expanded: boolean;
  run: (fn: () => Promise<void>, message: string) => void;
}) {
  const [target, select] = useState<"image" | "art">("image"),
    [type, filter] = useState(""),
    [q, search] = useState("");
  const selected = data.assets.find((a) => a.id === d[target]);
  const usage = (id: string) =>
    data.campaigns.filter(
      (x) => x.art === id || x.image === id || mediaIds(x.studio).includes(id),
    );
  return (
    <details open={expanded || undefined}>
      <summary>Bibliothèque Cloudflare R2</summary>
      <Archive files={data.archives||[]} copy={source=>run(async()=>{
        const form=new FormData();
        form.set("archive",source.id);form.set("confirm","copy");form.set("kind",d.kind);
        if(selected)form.set("previous",selected.id);
        const result=await request<{id:string}>("",form);
        patch({[target]:result.id,...(target==="image"?{poster:d.kind==="launch"&&source.folder==="launch/posters"}:{})});
      },"Copie créée. L’original reste privé.")}/>
      <nav>
        {(["image", "art"] as const).map((k) => (
          <button key={k} aria-pressed={target === k} onClick={() => select(k)}>
            {k === "image"
              ? d.kind === "festive"
                ? "Guirlande"
                : "Fond ou affiche"
              : "Élément décoratif"}
          </button>
        ))}
      </nav>
      {selected && (
        <div className={styles.row}>
          <img width={82} src={selected.url} alt={selected.name} />
          <button
            onClick={() =>
              patch({
                [target]: "",
                ...(target === "image" ? { poster: false } : {}),
              })
            }
          >
            Détacher
          </button>
        </div>
      )}
      {d.image && ["launch", "popup"].includes(d.kind) && (
        <label>
          <input
            type="checkbox"
            checked={d.poster}
            onChange={() => patch({ poster: !d.poster })}
          />{" "}
          Affiche complète
        </label>
      )}
      <label>
        Ajouter ou remplacer ici · 4 Mo maximum
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,audio/mpeg,audio/wav,.mp3,.wav"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const form = new FormData();
            form.set("file", file);
            if(selected&&!file.type.startsWith("audio/"))form.set("previous",selected.id);
            const audio = file.type.startsWith("audio/");
            form.set(
              "kind",
              audio ? "audio" : type === "audio" ? d.kind : type || d.kind,
            );
            run(async () => {
              const a = await request<{ id: string }>("", form);
              if (!audio) patch({ [target]: a.id });
            }, "Ressource importée. Enregistrez votre campagne.");
          }}
        />
      </label>
      <div className={styles.row}>
        <label>
          Rechercher
          <input value={q} onChange={(e) => search(e.target.value)} />
        </label>
        <label>
          Classement
          <select value={type} onChange={(e) => filter(e.target.value)}>
            <option value="">Tous les types</option>
            {Object.entries({
              ...sections,
              shared: "Partagées",
              audio: "Sons MP3 et WAV",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.scroll}>
        {data.assets
          .filter(
            (a) =>
              (!type || a.kind === type) &&
              a.name.toLowerCase().includes(q.toLowerCase()),
          )
          .map((a) => (
            <div className={styles.row} key={a.id}>
              {a.kind === "audio" ? (
                <div>
                  <audio
                    controls
                    preload="none"
                    style={{ maxWidth: "100%" }}
                    src={a.url}
                  />
                  <p>
                    {a.name} · {Math.ceil(a.bytes / 1024)} Ko
                  </p>
                </div>
              ) : (
                <button
                  aria-pressed={d[target] === a.id}
                  onClick={() => patch({ [target]: a.id })}
                >
                  <img alt="" loading="lazy" src={a.url} width={72} />
                  {a.name} · {a.width}×{a.height} · {Math.ceil(a.bytes / 1024)}{" "}
                  Ko
                </button>
              )}
              {a.archive_id && <small>Copie de l’archive</small>}
              {a.previous_id && <button onClick={()=>patch({[target]:a.previous_id!})}>Reprendre la version précédente</button>}
              {data.assets.some(x=>x.previous_id===a.id)&&<span>Version conservée</span>}
              {usage(a.id).length ? (
                <p>
                  Utilisée par{" "}
                  {usage(a.id)
                    .map((x) => x.title)
                    .join(", ")}
                </p>
              ) : (
                <button
                  disabled={
                    data.assets.some(x=>x.previous_id===a.id) ||
                    d.image === a.id ||
                    d.art === a.id ||
                    mediaIds(d.studio).includes(a.id)
                  }
                  onClick={() => {
                    if (
                      confirm("Supprimer définitivement " + a.name + " de R2 ?")
                    )
                      run(async () => {
                        await request("?confirm=delete&id=" + a.id, undefined, "DELETE");
                      }, "Ressource supprimée.");
                  }}
                >
                  Supprimer
                </button>
              )}
            </div>
          ))}
      </div>
    </details>
  );
}
