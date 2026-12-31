"use client";
import { useState, useEffect } from "react";
import { request } from "./benefits/marketKit";
import { initial, rank } from "../lib/smart/engine";
import s from "./smart.module.css";
const tabs = [
  "Vue d’ensemble",
  "Tendances",
  "Recherches clients",
  "Performances produits",
  "Visibilité des vendeurs",
  "Centres d’intérêt",
  "Recommandations",
  "Notifications intelligentes",
  "Configuration de l’algorithme",
  "Sécurité et anomalies",
];
const labels = {
  interest: "Affinité",
  quality: "Qualité",
  popularity: "Popularité",
  fairness: "Équité",
  value: "Qualité-prix",
  novelty: "Nouveauté",
  promotion: "Promotion",
  personal: "Affinités",
  hot: "Populaires",
  rotation: "Anciens",
  newcomers: "Nouveaux",
  discovery: "Découvertes",
  view: "Consultation",
  search: "Recherche",
  favorite: "Favori",
  cart: "Panier",
  purchase: "Achat",
  ignore: "Pas intéressé",
  halfLife: "Demi-vie (j)",
  retention: "Conservation (j)",
  refresh: "Recalcul (min)",
  sellerCap: "Vendeur / 10",
  oldDays: "Ancien dès (j)",
  newDays: "Nouveau (j)",
  scale: "Échelle de popularité",
  repeats: "Répétition (j)",
  threshold: "Seuil / 100",
  daily: "Envois / jour",
  weekly: "Envois / semaine",
  gap: "Délai (min)",
  quietStart: "Repos dès (h)",
  quietEnd: "Reprise (h)",
  rollout: "Déploiement (%)",
  template: "Modèle de notification",
};
const metrics = {
  visitors: "Visiteurs",
  searches: "Recherches",
  missing: "Sans résultat",
  views: "Consultations",
  impressions: "Impressions",
  clicks: "Clics",
  carts: "Paniers",
  favorites: "Favoris",
  sales: "Achats",
  attributed: "Achats attribués",
  ads: "Impr. sponsorisées",
};
const fmt = (n) =>
  n == null
    ? "—"
    : Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const ratio = (n, d) => (d ? fmt((n * 100) / d) + " %" : "—");
const iso = (n) =>
  new Date(Date.now() - 86400000 * n).toISOString().slice(0, 10);
export default function SmartCenter({ seller = false }) {
  const [tab, T] = useState(seller ? 4 : 0),
    [dates, D] = useState([iso(6), iso(0)]),
    [data, A] = useState(),
    [error, E] = useState(""),
    [msg, M] = useState(""),
    [cfg, C] = useState(initial),
    [trial, S] = useState(),
    [profile, P] = useState("phone"),
    [hour, H] = useState(12),
    [sent, Q] = useState(false),
    [consent, K] = useState(true),
    [sort, O] = useState("volume"),
    [page, G] = useState(0),
    [filter, F] = useState(""),
    [metric, B] = useState("impressions"),
    [busy, W] = useState(false),
    [tick, R] = useState(0);
  useEffect(() => {
    if (!dates.every(Boolean)) return;
    let ok = true;
    E("");
    A(null);
    S(null);
    request(
      "smart?view=" +
        (seller ? "seller" : "admin") +
        "&from=" +
        dates[0] +
        "&to=" +
        dates[1],
    )
      .then((x) => {
        if (ok) {
          A(x);
          C(x.versions?.[0]?.rules || x.live || initial);
        }
      })
      .catch((e) => {
        if (ok) E(e.message);
      });
    return () => {
      ok = false;
    };
  }, [dates, tick, seller]);
  const select = (axis, old = false) =>
    (data?.[old ? "previous" : "current"] || []).filter((x) => x.axis === axis);
  const total = select("total")[0] || {},
    prev = select("total", true)[0] || {},
    days = select("jour").sort((a, b) => a.label.localeCompare(b.label));
  const axis = [
    "catégorie",
    "catégorie",
    "recherche",
    "produit",
    "boutique",
    "catégorie",
    "zone",
    "action",
    "action",
    "action",
  ][tab];
  const old = new Map(select(axis, true).map((x) => [x.label, x]));
  const rows = select(axis)
    .map((x) => ({ ...x, delta: x.volume - (old.get(x.label)?.volume || 0) }))
    .filter((x) => x.label?.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => b[sort] - a[sort]);
  const maximum = Math.max(1, ...days.map((x) => x[metric]));
  const base = Number(data?.versions?.[0]?.id || 0);
  const chooseTab = (i) => {
    T(i);
    F("");
    G(0);
    O("volume");
    M("");
  };
  async function command(op, source) {
    if (busy || !data) return;
    if (
      op !== "simulate" &&
      !confirm(
        {
          draft: "Enregistrer ce brouillon ?",
          live: "Activer ce brouillon pour la proportion choisie ?",
          restore: "Restaurer cette version ?",
          stop: "Arrêter le moteur et revenir au tri classique ?",
        }[op],
      )
    )
      return;
    W(true);
    M("");
    try {
      const x = await request("smart", {
        op,
        base,
        source,
        confirm: true,
        rules: op === "stop" ? initial : cfg,
        profile,
        hour,
        sent,
        consent,
      });
      if (op === "simulate") S(x);
      else {
        M("Version " + x.id + " enregistrée.");
        R(tick + 1);
      }
    } catch (e) {
      M(e.message);
    } finally {
      W(false);
    }
  }
  const button = (op, label, off = false, id) => (
    <button
      disabled={busy || off}
      className={op === "stop" ? s.danger : s.dark}
      onClick={() => command(op, id)}
    >
      {label}
    </button>
  );
  const field = (k) => (
    <label key={k} className={k === "template" ? s.full : ""}>
      {labels[k]}
      <input
        value={cfg[k]}
        type={k === "template" ? "text" : "number"}
        onChange={(e) => {
          S(null);
          C({
            ...cfg,
            [k]: k === "template" ? e.target.value : Number(e.target.value),
          });
        }}
      />
    </label>
  );
  const sample =
    tab === 3 && data?.pool
      ? rank(data.pool, [], "admin", data.live, Date.now(), 100)
      : [];
  return (
    <div className={s.center}>
      <header>
        <div>
          <small>
            IBX SMART ENGINE　 /　 {seller ? "MA BOUTIQUE" : "PILOTAGE"}
          </small>
          <h2>
            {seller
              ? "Ma visibilité naturelle"
              : "IBX Intelligence commerciale"}
          </h2>
          <p>
            {seller
              ? "Uniquement vos produits"
              : !data
                ? "État indisponible"
                : data.live.rollout
                  ? "Diffusion · " + data.live.rollout + " %"
                  : "Tri classique · moteur désactivé"}
            　 •　UTC
          </p>
        </div>
        <div className={s.line}>
          <select
            aria-label="Période"
            defaultValue="7"
            onChange={(e) => {
              const n = +e.target.value;
              D(n === -1 ? [iso(1), iso(1)] : [iso(n - 1), iso(0)]);
            }}
          >
            {[
              [1, "Aujourd’hui"],
              [-1, "Hier"],
              [7, "7 jours"],
              [30, "30 jours"],
              [90, "3 mois"],
            ].map(([n, v]) => (
              <option key={n} value={n}>
                {v}
              </option>
            ))}
          </select>
          {dates.map((v, i) => (
            <input
              key={i}
              type="date"
              value={v}
              max={iso(0)}
              onChange={(e) =>
                D(dates.map((x, j) => (j === i ? e.target.value : x)))
              }
            />
          ))}
        </div>
      </header>
      <nav>
        {tabs.map((v, i) =>
          !seller || [3, 4].includes(i) ? (
            <button
              key={i}
              aria-pressed={tab === i}
              onClick={() => chooseTab(i)}
            >
              {v}
            </button>
          ) : null,
        )}
      </nav>
      {error ? (
        <p role="alert">
          {error} <button onClick={() => R(tick + 1)}>Réessayer</button>
        </p>
      ) : !data ? (
        <p>Lecture des indicateurs…</p>
      ) : (
        <>
          {msg && <p role="status">{msg}</p>}
          {tab === 0 && (
            <div className={s.tiles}>
              {Object.entries(metrics)
                .filter(([k]) => !["missing", "ads", "favorites"].includes(k))
                .map(([k, v]) => (
                  <button
                    key={k}
                    onClick={() => B(k)}
                    aria-pressed={metric === k}
                  >
                    {v}
                    <strong>{fmt(total[k])}</strong>
                    <small>
                      {prev[k]
                        ? fmt((100 * (total[k] - prev[k])) / prev[k]) +
                          " % sur la période précédente"
                        : "Comparaison indisponible"}
                    </small>
                  </button>
                ))}
            </div>
          )}
          {[0, 1, 5].includes(tab) && (
            <section>
              <div className={s.line}>
                <h3>Activité quotidienne</h3>
                <select value={metric} onChange={(e) => B(e.target.value)}>
                  {Object.entries(metrics).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <b>
                  Clics {ratio(total.clicks, total.impressions)}　 Achats / vues{" "}
                  {ratio(total.sales, total.views)}
                </b>
              </div>
              {days.length ? (
                <div className={s.bars}>
                  {days.map((d) => (
                    <button
                      title={d.label + " · " + fmt(d[metric])}
                      key={d.label}
                      onClick={() => D([d.label, d.label])}
                    >
                      <i
                        style={{
                          height: Math.max(1, (d[metric] / maximum) * 125),
                        }}
                      />
                      <small>{days.length < 20 ? d.label.slice(5) : ""}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <p>Aucun signal mesuré sur cette période.</p>
              )}
            </section>
          )}
          {[1, 2].includes(tab) && (
            <section>
              <h3>Opportunités du marché</h3>
              <p>
                Hypothèses à étudier. Une recherche infructueuse ne garantit
                aucune vente.
              </p>
              {select("recherche")
                .filter((x) => x.missing)
                .sort((a, b) => b.missing - a.missing)
                .slice(0, 8)
                .map((x) => (
                  <button
                    key={x.label}
                    onClick={() => navigator.clipboard.writeText(x.label)}
                  >
                    {x.label} · {x.missing} sans résultat · Copier
                  </button>
                ))}
            </section>
          )}
          {tab === 5 && (
            <section>
              {["marque", "prix"].map((k) => (
                <div key={k}>
                  <h3>Activité par {k}</h3>
                  {select(k).map((x) => (
                    <span key={x.label}>
                      {x.label} · {fmt(x.volume)}　
                    </span>
                  ))}
                </div>
              ))}
              <h3>Heures d’activité · UTC</h3>
              {select("heure").map((x) => (
                <span key={x.label}>
                  {x.label} h · {fmt(x.volume)}　
                </span>
              ))}
            </section>
          )}
          {tab < 7 && (
            <section>
              <div className={s.line}>
                <h3>Par {axis}</h3>
                <input
                  placeholder="Filtrer les lignes"
                  value={filter}
                  onChange={(e) => {
                    F(e.target.value);
                    G(0);
                  }}
                />
                <select
                  value={sort}
                  onChange={(e) => {
                    O(e.target.value);
                    G(0);
                  }}
                >
                  <option value="volume">Activité</option>
                  <option value="delta">Progression</option>
                  {Object.entries(metrics).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              {tab === 2 && (
                <p>
                  Termes commerciaux autorisés, à partir de trois comptes
                  distincts.
                </p>
              )}
              {tab === 4 && (
                <p>
                  Part du premier vendeur par impressions naturelles ·{" "}
                  {ratio(
                    Math.max(0, ...rows.map((x) => x.impressions)),
                    total.impressions,
                  )}
                </p>
              )}
              <div className={s.table}>
                <table>
                  <thead>
                    <tr>
                      <th>{axis}</th>
                      <th>Écart activités</th>
                      {Object.entries(metrics).map(([k, v]) => (
                        <th key={k}>{v}</th>
                      ))}
                      <th>Part naturelle</th>
                      <th>Clics / impr.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(page * 12, page * 12 + 12).map((x) => (
                      <tr key={x.label}>
                        <td>{x.label}</td>
                        <td>
                          {x.delta > 0 ? "+" : ""}
                          {fmt(x.delta)}
                        </td>
                        {Object.keys(metrics).map((k) => (
                          <td key={k}>{fmt(x[k])}</td>
                        ))}
                        <td>{ratio(x.impressions, total.impressions)}</td>
                        <td>{ratio(x.clicks, x.impressions)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length ? (
                <p>Données indisponibles pour ce filtre.</p>
              ) : (
                <div>
                  <button disabled={!page} onClick={() => G(page - 1)}>
                    Précédent
                  </button>{" "}
                  {page + 1} / {Math.ceil(rows.length / 12)}{" "}
                  <button
                    disabled={(page + 1) * 12 >= rows.length}
                    onClick={() => G(page + 1)}
                  >
                    Suivant
                  </button>
                </div>
              )}
            </section>
          )}
          {[6, 7, 8].includes(tab) && (
            <section>
              <h3>Simulateur · aucune diffusion</h3>
              <div className={s.line}>
                <select
                  value={profile}
                  onChange={(e) => {
                    P(e.target.value);
                    S(null);
                  }}
                >
                  {Object.entries({
                    phone: "Smartphones",
                    mode: "Mode",
                    budget: "Petits prix",
                    new: "Sans historique",
                    mixed: "Intérêts variés",
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <label>
                  Heure locale
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={hour}
                    onChange={(e) => {
                      H(+e.target.value);
                      S(null);
                    }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={sent}
                    onChange={() => {
                      Q(!sent);
                      S(null);
                    }}
                  />{" "}
                  Envoi récent
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={() => {
                      K(!consent);
                      S(null);
                    }}
                  />{" "}
                  Consentement simulé
                </label>
                {button("simulate", "Simuler")}
              </div>
              {trial && (
                <p>
                  {trial.samples} signaux fictifs ·{" "}
                  {trial.notification.reason || trial.notification.body}　
                  {trial.notification.deepLink}
                </p>
              )}
            </section>
          )}
          {((tab === 3 && !seller) || (trial && tab >= 6)) && (
            <section>
              <h3>
                {tab === 3
                  ? "Classement général estimé · échantillon"
                  : "Sélection simulée"}
              </h3>
              {(tab === 3 ? sample : trial.products)
                .filter((p) =>
                  p.name.toLowerCase().includes(filter.toLowerCase()),
                )
                .slice(0, 20)
                .map((p) => (
                  <div className={s.item} key={p.id}>
                    {p.image && <img src={p.image} alt="" />}
                    <div>
                      <b>{p.name}</b>
                      <p>
                        {p.shop} · {p.category} · {fmt(p.price)} F · Stock{" "}
                        {p.stock} · {p.created_at?.slice(0, 10)}
                      </p>
                    </div>
                    <div>
                      <b>{p.score} / 100</b>
                      <p>{p.reasons.map((x) => labels[x]).join(" · ")}</p>
                    </div>
                  </div>
                ))}
            </section>
          )}
          {tab === 7 && (
            <section>
              <h3>Recommandations · envoi automatique désactivé</h3>
              {data.notices && (
                <p>
                  Historique existant · {data.notices.generated} lignes générées
                  · {data.notices.sent} push acceptées · {data.notices.failed}{" "}
                  échecs · {data.notices.skipped} ignorées · {data.notices.read}{" "}
                  lectures dans l’application
                </p>
              )}
              <p>
                Les plafonds FCM existants restent prioritaires. Les envois,
                échecs, ouvertures et ventes de cette nouvelle campagne sont
                indisponibles.
              </p>
              {Object.keys(labels).slice(25, -1).map(field)}
              {field("template")}
            </section>
          )}
          {tab === 8 && (
            <>
              <section>
                <div className={s.line}>
                  <h3>Paramètres</h3>
                  {button("stop", "Arrêt d’urgence")}
                </div>
                {[
                  [0, 7, "Classement · 100 %"],
                  [7, 12, "Composition · 100 %"],
                  [12, 18, "Comportements"],
                  [18, 26, "Rotation et conservation"],
                  [26, 35, "Alertes et diffusion"],
                ].map(([a, b, title]) => (
                  <div key={a}>
                    <h4>{title}</h4>
                    <div className={s.fields}>
                      {Object.keys(labels).slice(a, b).map(field)}
                    </div>
                  </div>
                ))}
                <div className={s.line}>
                  {button("draft", "Enregistrer le brouillon")}
                  {button(
                    "live",
                    "Activer après simulation",
                    !trial || data.versions[0]?.action !== "draft",
                  )}
                </div>
              </section>
              <section>
                <h3>Historique des versions</h3>
                {data.versions.map((v) => (
                  <div key={v.id} className={s.item}>
                    v{v.id} · {v.action} · {v.at.slice(0, 16)} ·{" "}
                    {v.actor?.slice(0, 8)}{" "}
                    {v.action !== "draft" &&
                      button("restore", "Restaurer", false, v.id)}
                  </div>
                ))}
              </section>
            </>
          )}
          {tab === 9 && (
            <section>
              <h3>Événements rejetés ou répétés</h3>
              <p>Contrôle à effectuer avant de conclure à une fraude.</p>
              {!data.flags.length && "Aucune anomalie enregistrée."}
              {data.flags.map((x) => (
                <p key={x.day}>
                  {x.day} · {fmt(x.ignored)}
                </p>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
