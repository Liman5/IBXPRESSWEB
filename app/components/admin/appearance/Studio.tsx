"use client";
import React, { useState, useCallback, useEffect } from "react";
import { getAccessToken } from "../../../lib/delivery/clientApi";
import {
  templates,
  sections,
  positions,
  preset,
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
import Preview from "./Preview";
import styles from "./studio.module.css";

type Edit = Draft & Partial<Pick<Campaign, "id" | "revision">>;
type Snapshot = {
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
function local(v: string) {
  if (!v) return "";
  const date = new Date(v);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function list<T extends string>(items: T[], v: T) {
  return items.includes(v) ? items.filter((x) => x !== v) : [...items, v];
}

export default function Studio() {
  const [kind, change] = useState<Kind>("launch");
  const [data, load] = useState<Snapshot>({
    campaigns: [],
    assets: [],
    history: [],
  });
  const [notice, say] = useState("Chargement…");
  const [busy, setBusy] = useState(false);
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
  const patch = (changes: Partial<Edit>) => put({ ...d, ...changes });
  const campaigns = data.campaigns.filter((c) => c.kind === kind);
  async function run(fn: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await fn();
      await refresh();
      say(message);
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function save(published: boolean, enabled: boolean) {
    void run(async () => {
      const next = await request<Campaign>("", {
        campaign: { ...d, published, enabled },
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
    <label>
      {label}
      <input
        {...settings}
        type={type}
        value={type === "datetime-local" ? local(String(d[k])) : String(d[k])}
        onChange={(e) => {
          const v = e.target.value;
          patch({
            [k]:
              type === "number"
                ? Number(v)
                : type === "datetime-local" && v
                  ? new Date(v).toISOString()
                  : v,
          });
        }}
      />
    </label>
  );
  const combo = (
    k: keyof Draft,
    label: string,
    options: Record<string, string>,
  ) => (
    <label>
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
    </label>
  );
  const chooseTemplate = (t: string) => {
    const next = preset(kind, t);
    patch({
      template: t,
      title: next.title,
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
        <small>IBXpress / Studio mobile</small>
        <h2>Campagnes et apparence</h2>
      </header>
      <nav>
        {(Object.keys(sections) as Kind[]).map((k) => (
          <button
            key={k}
            disabled={busy}
            aria-pressed={k === kind}
            onClick={() => {
              change(k);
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
      <div className={styles.layout}>
        <fieldset disabled={busy}>
          <article>
            <div className={styles.row}>
              <h3>{sections[kind]}</h3>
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
                  {launch && (
                    <img
                      loading="lazy"
                      src={"/campaigns/" + key + ".webp"}
                      alt=""
                    />
                  )}
                  {label}
                </button>
              ))}
            </div>
            {field("title", festive ? "Nom interne" : "Titre", "text", {
              maxLength: 65,
            })}
            {!festive && (
              <>
                {field("subtitle", "Sous-titre", "text", { maxLength: 150 })}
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
                  { min: 250, max: 6000, step: 50 },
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
            <Media key={kind} {...{ d, data, patch, run }} />
          </article>
          <article>
            <h3>Diffusion</h3>
            <div className={styles.row}>
              {field("starts", "Début local", "datetime-local")}
              {field(
                "ends",
                offers ? "Fin obligatoire à la publication" : "Fin locale",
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
              {kind === "popup" &&
                field("frequency", "Délai entre deux vues (h)", "number", {
                  min: 0,
                  max: 8760,
                })}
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
                        pages: targets,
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
          {(offers || (festive && d.slot === "card")) && (
            <article>
              <h3>Produits du catalogue</h3>
              {offers && (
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
                  {field("category", "Catégorie exacte")}
                  <div className={styles.row}>
                    {field("from", "Promotion valide après", "datetime-local")}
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
              <Picker {...{ d, patch }} />
            </article>
          )}
          <article>
            <h3>Enregistrement</h3>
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
                <summary>Historique · v{d.revision}</summary>
                {data.history
                  .filter((x) => x.campaign_id === d.id)
                  .map((x) => (
                    <details key={x.revision}>
                      <summary>
                        v{x.revision} ·{" "}
                        {new Date(x.created_at).toLocaleString("fr")} ·{" "}
                        {x.snapshot.enabled ? "activée" : "inactive"}
                      </summary>
                      <pre>{JSON.stringify(x.snapshot, null, 2)}</pre>
                    </details>
                  ))}
              </details>
            )}
          </article>
        </fieldset>
        <Preview key={kind} {...{ d, data, patch }} getOffers={loadOffers} />
      </div>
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
  const [q, set] = useState(""),
    [error, say] = useState("");
  const [items, load] = useState<
    (Offer & { category: string; seller_id: string })[]
  >([]);
  useEffect(() => {
    let ok = true;
    const t = setTimeout(() => {
      request<typeof items>("?q=" + encodeURIComponent(q))
        .then((v) => {
          if (ok) {
            load(v);
            say("");
          }
        })
        .catch((e) => {
          if (ok) say(e.message);
        });
    }, 350);
    return () => {
      ok = false;
      clearTimeout(t);
    };
  }, [q]);
  return (
    <details>
      <summary>
        Choisir des articles et vendeurs · {d.ids.length} articles,{" "}
        {d.sellers.length} vendeurs
      </summary>
      <label>
        Recherche par nom
        <input value={q} onChange={(e) => set(e.target.value)} />
      </label>
      {error}
      <div className={styles.scroll}>
        {items.map((p) => (
          <div key={p.id} className={styles.row}>
            <img src={p.image} alt="" width={44} />
            <button
              aria-pressed={d.ids.includes(p.id)}
              onClick={() => patch({ ids: list(d.ids, p.id), mode: "manual" })}
            >
              {p.name} · {p.price} F
            </button>
            {d.kind !== "festive" && (
              <>
                <button
                  onClick={() =>
                    patch({ sellers: list(d.sellers, p.seller_id) })
                  }
                  aria-pressed={d.sellers.includes(p.seller_id)}
                >
                  Ce vendeur
                </button>
                <button onClick={() => patch({ category: p.category })}>
                  {p.category}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {(["ids", "sellers"] as const).map((k) => (
        <div key={k}>
          {d[k].map((id) => (
            <button key={id} onClick={() => patch({ [k]: list(d[k], id) })}>
              {k === "ids" ? "Article" : "Vendeur"} {id.slice(0, 8)} ×
            </button>
          ))}
        </div>
      ))}
    </details>
  );
}
function Media({
  d,
  patch,
  data,
  run,
}: Props & {
  data: Snapshot;
  run: (fn: () => Promise<void>, message: string) => void;
}) {
  const [target, select] = useState<"image" | "art">("image"),
    [type, filter] = useState(""),
    [q, search] = useState("");
  const selected = data.assets.find((a) => a.id === d[target]);
  const usage = (id: string) =>
    data.campaigns.filter((x) => x.art === id || x.image === id);
  return (
    <details>
      <summary>Bibliothèque Cloudflare R2</summary>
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
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const form = new FormData();
            form.set("file", file);
            form.set("kind", type || d.kind);
            run(async () => {
              const a = await request<{ id: string }>("", form);
              patch({ [target]: a.id });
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
            {Object.entries({ ...sections, shared: "Partagées" }).map(
              ([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ),
            )}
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
              <button
                aria-pressed={d[target] === a.id}
                onClick={() => patch({ [target]: a.id })}
              >
                <img alt="" loading="lazy" src={a.url} width={72} />
                {a.name} · {a.width}×{a.height} · {Math.ceil(a.bytes / 1024)} Ko
              </button>
              {usage(a.id).length ? (
                <p>
                  Utilisée par{" "}
                  {usage(a.id)
                    .map((x) => x.title)
                    .join(", ")}
                </p>
              ) : (
                <button
                  disabled={d.image === a.id || d.art === a.id}
                  onClick={() => {
                    if (
                      confirm("Supprimer définitivement " + a.name + " de R2 ?")
                    )
                      run(async () => {
                        await request("?id=" + a.id, undefined, "DELETE");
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
