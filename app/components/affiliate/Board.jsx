"use client";
import { useEffect, useState } from "react";
import { useAuth } from "../../lib/AuthContext";
import { request, url } from "./Links";
import {notifyAdminResult} from "../admin/AdminSaveFeedback";
import s from "./board.module.css";
const money = (n) => Number(n).toLocaleString("fr-FR") + " F CFA";
const date = (v) => new Date(v).toLocaleDateString("fr-FR");
const states = {
  active: "Actif",
  disabled: "Désactivé",
  rejected: "Refusé",
  review: "En examen",
  suspended: "Suspendu",
  renew: "Conditions actualisées",
  pending: "En attente",
  approved: "Validée",
  cancelled: "Annulée",
  credited: "Versée",
  paid: "Payé",
  processing: "En cours",
  failed: "Échec",
  credit: "Versement",
  rules: "Règles",
  apply: "Candidature",
  self_blocked: "Auto-affiliation bloquée",
};
function Rules({ data, run }) {
  const [r, set] = useState(data.rules);
  const update = (k, v) => set((prev) => ({ ...prev, [k]: v }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm("Enregistrer ces règles pour les prochaines ventes ?"))
          run({ op: "rules", ...r, confirm: true });
      }}
    >
      <h3>Règles de partage</h3>
      <p>
        Le taux du paiement est actuellement de {data.rate} %. Le plafond limite
        uniquement la base partagée. La commission du vendeur reste inchangée.
      </p>
      <div className={s.grid}>
        {[
          ["rate_cap", "Taux total partageable (%)", 50],
          ["share", "Part affiliée de la commission (%)", 100],
          [
            "ceiling",
            "Maximum par ligne en F CFA (0 sans plafond)",
            1000000000,
          ],
          ["window_days", "Attribution en jours", 90],
          ["delay_days", "Délai après livraison en jours", 180],
        ].map(([k, label, max]) => (
          <label key={k}>
            {label}
            <input
              type="number"
              required
              min={k === "window_days" ? 1 : 0}
              max={max}
              step={["share", "rate_cap"].includes(k) ? 0.01 : 1}
              value={r[k]}
              onChange={(e) => update(k, +e.target.value)}
            />
          </label>
        ))}
        <strong>
          IBXpress conserve au moins {100 - r.share} % de la commission.
        </strong>
        {[
          ["products", "Produits autorisés (identifiants)"],
          ["categories", "Catégories éligibles"],
          ["excluded", "Produits exclus (identifiants)"],
        ].map(([k, label]) => (
          <label key={k}>
            {label}
            <input
              placeholder="Liste séparée par des virgules"
              defaultValue={r[k].join(", ")}
              onChange={(e) =>
                update(
                  k,
                  e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                )
              }
            />
          </label>
        ))}
        {["starts", "ends"].map((k) => (
          <label key={k}>
            {k === "starts" ? "Début" : "Fin"} (UTC)
            <input
              type="datetime-local"
              value={r[k] ? new Date(r[k]).toISOString().slice(0, 16) : ""}
              onChange={(e) =>
                update(k, e.target.value ? e.target.value + "Z" : null)
              }
            />
          </label>
        ))}
      </div>
      <p>
        Une liste vide laisse ce critère ouvert. Les exclusions ont priorité.
        Modifier les conditions impose une nouvelle acceptation.
      </p>
      <label>
        Conditions approuvées pour la participation
        <textarea
          rows={4}
          maxLength={6000}
          value={r.terms}
          onChange={(e) => update("terms", e.target.value)}
        />
      </label>
      <div className={s.bar}>
        {[
          ["auto_accept", "Admission automatique"],
          ["enabled", "Ouvrir le programme"],
        ].map(([k, name]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={r[k]}
              onChange={() => update(k, !r[k])}
            />{" "}
            {name}
          </label>
        ))}
        <button>Enregistrer les règles</button>
      </div>
    </form>
  );
}
function CommissionChart({ stats }) {
  const parts = [
    ["Déjà versées", Number(stats.credited), "#17715b"],
    ["Validées à verser", Number(stats.approved), "#584abb"],
    ["En attente", Number(stats.pending), "#ed8718"],
    ["Annulées ou déduites", Number(stats.cancelled), "#bd3b47"],
  ];
  const sum = parts.reduce((total, [, value]) => total + value, 0);
  return (
    <section className={s.chart}>
      <div className={s.bar}>
        <b>Répartition des commissions</b>
        <small>Commandes de la période sélectionnée</small>
      </div>
      <div className={s.track} aria-hidden="true">
        {sum > 0 &&
          parts.map(([name, value, color]) => (
            <span
              key={name}
              style={{
                width: (value / sum) * 100 + "%",
                backgroundColor: color,
              }}
            />
          ))}
      </div>
      <div className={s.legend}>
        {parts.map(([name, value, color]) => (
          <div key={name}>
            <i style={{ backgroundColor: color }} />
            {name}
            <strong>{money(value)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
export default function Board({ admin = false }) {
  const { user, loading } = useAuth() || {};
  const [days, period] = useState(30),
    [data, set] = useState(null),
    [msg, say] = useState(""),
    [key, reload] = useState(0),
    [busy, wait] = useState(false),
    [query, search] = useState(""),
    [filter, choose] = useState(""),
    [sort, order] = useState("recent"),
    [accepted, accept] = useState(false);
  useEffect(() => {
    let live = true;
    set(null);
    accept(false);
    if (!user) return;
    request("?days=" + days + (admin ? "&admin=1" : ""))
      .then((x) => {
        if (live) set(x);
      })
      .catch((e) => {
        if (live) say(e.message);
      });
    return () => {
      live = false;
    };
  }, [user, admin, days, key]);
  async function run(action) {
    if (busy) return;
    wait(true);
    say("");
    try {
      await request(action);
      say("Modification enregistrée.");
      if(admin)notifyAdminResult("Modification enregistrée.");
      reload((x) => x + 1);
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  const [catalog,browse]=useState(false);
  const stats = data?.stats;
  const list = ((catalog?data?.catalog:data?.library) || [])
    .filter(
      (x) =>
        x.title.toLowerCase().includes(query.toLowerCase()) &&
        (!filter || x.status === filter),
    )
    .sort((a, b) => (sort === "recent" ? 0 : b[sort] - a[sort]));
  async function send(x, share) {
    try {
      const href = url(
        x.product,
        (await request({ op: "link", product: x.product })).link,
      );
      if (share && navigator.share)
        await navigator.share({ title: x.title, url: href });
      else
        try {
          await navigator.clipboard.writeText(href);
          say("Lien copié.");
        } catch {
          say(href);
        }
    } catch (e) {
      if (e.name !== "AbortError") say(e.message);
    }
  }
  return (
    <main className={s.root}>
      <header>
        <a href="/marketplace">
          <b>IBX</b>press
        </a>
        <img style={{float:"right",width:"25%",height:126}} src="/benefits/affiliation.webp" alt=""/><h1>{admin ? "Programme d’affiliation" : "Mon espace affilié"}</h1>
        <p>
          {admin
            ? "Pilotez les adhésions, la répartition et les contrôles."
            : "Partagez vos produits préférés. Suivez chaque vente jusqu’au versement."}
        </p>
        {stats && (
          <select
            aria-label="Période"
            value={days}
            onChange={(e) => period(+e.target.value)}
          >
            {[7, 30, 90, 365].map((x) => (
              <option key={x} value={x}>
                {x} derniers jours
              </option>
            ))}
          </select>
        )}
      </header>
      {msg && (
        <p role="status" className={s.notice} onClick={() => say("")}>
          {msg}
        </p>
      )}
      {!data && !msg && (
        <p>
          {!user && !loading
            ? "Connectez-vous à IBXpress pour accéder à votre espace."
            : "Chargement…"}
        </p>
      )}
      {data && !admin && !stats && (
        <section>
          <h2>{states[data.state] || "Rejoindre le programme"}</h2>
          <p>
            Chaque lien identifie un produit. Le dernier clic éligible avant
            commande compte pendant {data.days} jours. Une commande protégée
            payée en XOF peut donner droit à {data.share} % de la commission
            partageable. Après livraison, le délai minimal est de {data.delay}{" "}
            jours et la protection doit avoir pris fin.
          </p>
          {data.enabled && ["none", "renew"].includes(data.state) ? (
            <>
              <p style={{ whiteSpace: "pre-wrap" }}>{data.terms}</p>
              <label>
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => accept(e.target.checked)}
                />{" "}
                J’accepte ces conditions de participation.
              </label>
              <button
                disabled={!accepted || busy}
                onClick={() =>
                  run({ op: "apply", version: data.version, accepted })
                }
              >
                {data.auto ? "Activer mon espace" : "Envoyer ma candidature"}
              </button>
            </>
          ) : !data.enabled ? (
            <p>Les inscriptions sont fermées.</p>
          ) : (
            <p>Votre statut actuel ne permet pas de créer de nouveaux liens.</p>
          )}
        </section>
      )}
      {stats && (
        <fieldset disabled={busy}>
          <div className={s.grid}>
            {[
              ["Clics", stats.hits],
              ["Visiteurs mesurés", stats.visitors],
              ["Commandes", stats.orders],
              ["Ventes validées", stats.validated],
              [
                "Conversion",
                stats.conversion == null ? "—" : stats.conversion + " %",
              ],
            ].map(([name, n]) => (
              <section key={name}>
                {name}
                <strong>{n}</strong>
              </section>
            ))}
          </div>
          <CommissionChart stats={stats} />
          {!admin ? (
            <>
              <section>
                <a href="/wallet">Portefeuille client IBXpress →</a>
                <strong>
                  {money(data.available)} ·{" "}
                  {data.walletStatus === "frozen" ? "gelé" : "solde global"}
                </strong>
                <p>
                  Le solde inclut les autres opérations du portefeuille. Seuls
                  les versements comptabilisés y sont crédités.
                </p>
              </section>
              <div className={s.bar}><h2>{catalog?"Opportunités populaires":"Mes produits"} ({list.length})</h2><button onClick={()=>browse(!catalog)}>{catalog?"Ma bibliothèque":"Produits à promouvoir"}</button></div>
              <div className={s.bar}>
                <input
                  placeholder="Chercher un produit"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Disponibilité"
                  value={filter}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Tous les statuts</option>
                  {[...new Set(data.library.map((x) => x.status))].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <select
                  aria-label="Classement"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  <option value="recent">Ajouts récents</option>
                  <option value="potential">Commission décroissante</option>
                  <option value="price">Prix décroissant</option>
                </select>
              </div>
              {!list.length && (
                <p>
                  Enregistrez des produits éligibles depuis leurs fiches.{" "}
                  <a href="/marketplace">Parcourir la boutique →</a>
                </p>
              )}
              <div className={s.grid}>
                {list.map((x) => (
                  <section key={x.product}>
                    <img src={x.image} alt="" />
                    <a href={"/marketplace/product/" + x.product}>{x.title}</a>
                    <p>
                      {x.status} · {x.stock} en stock
                    </p>
                    {x.price != null && money(x.price)}
                    <strong>{money(x.potential)} potentiels</strong>
                    {x.eligible && (
                      <>
                        {x.link && <input
                          readOnly
                          aria-label="Lien d’affiliation"
                          value={url(x.product, x.link)}
                          onFocus={(e) => e.target.select()}
                        />}
                        <button onClick={() => send(x, false)}>Copier</button>{" "}
                        <button onClick={() => send(x, true)}>Partager</button>
                      </>
                    )}{" "}
                    <button
                      onClick={() => run({ op: catalog?"save":"remove", product: x.product }).then(()=>browse(false))}
                    >
                      {catalog?"Enregistrer":"Retirer"}
                    </button>
                  </section>
                ))}
              </div>
            </>
          ) : (
            <>
              <details open><summary>Configuration du programme · version {data.rules.version}
                </summary>
                {data.canConfigure ? (
                  <Rules data={data} run={run} />
                ) : (
                  <p>
                    La modification nécessite le droit de gérer la plateforme.
                  </p>
                )}
              </details>
              <h2>Adhésions ({data.members.length})</h2>
              {data.members.map((m) => (
                <section key={m.uid} className={s.bar}>
                  <b>{states[m.state]}</b>
                  {m.uid} · {date(m.accepted_at)}
                  {["active", "suspended", "disabled", "rejected"]
                    .filter((x) => x !== m.state)
                    .map((state) => (
                      <button
                        key={state}
                        onClick={() => {
                          const reason = prompt(
                            "Motif de la décision (5 caractères minimum)",
                          );
                          if (reason?.trim().length >= 5)
                            run({
                              op: "review",
                              uid: m.uid,
                              state,
                              reason,
                              confirm: true,
                            });
                        }}
                      >
                        {
                          {
                            active: "Activer",
                            suspended: "Suspendre",
                            disabled: "Désactiver",
                            rejected: "Refuser",
                          }[state]
                        }
                      </button>
                    ))}
                </section>
              ))}
              <details>
                <summary>Journal et alertes</summary>
                {data.audit.map((x, i) => (
                  <p key={i}>
                    {date(x.created_at)} · {states[x.action] || x.action} ·{" "}
                    {x.subject || x.actor} {x.detail.reason || ""}{" "}
                    {x.detail.state || ""}
                    {x.action === "rules" && (
                      <code>{JSON.stringify(x.detail.after)}</code>
                    )}
                  </p>
                ))}
              </details>
            </>
          )}
          <h2>Meilleures ventes</h2>
          {stats.top.map((x, i) => (
            <p key={i}>
              {i + 1}. {x.title} · {x.sales} ventes · {money(x.total)}
            </p>
          ))}
          <h2>Commissions par ligne de commande</h2>
          {!data.sales.length && (
            <p>Aucune vente attribuée sur cette période.</p>
          )}
          {data.sales.map((x) => (
            <section className={s.bar} key={x.item}>
              <b>
                {date(x.created_at)} · {x.order_id.slice(0, 8)}
              </b>{" "}
              {admin && x.affiliate}{" "}
              <span>
                {x.anomaly ? "À rapprocher · " : null}
                {states[x.state]} · {money(x.amount)}
              </span>
              {x.initial !== x.amount && (
                <small>Avant ajustement {money(x.initial)}</small>
              )}
              {admin && data.canPay && x.state === "approved" && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Créditer " +
                          money(x.amount) +
                          " au portefeuille de " +
                          x.affiliate +
                          " ?",
                      )
                    )
                      run({
                        op: "credit",
                        item: x.item,
                        amount: x.amount,
                        confirm: true,
                      });
                  }}
                >
                  Valider le versement
                </button>
              )}
            </section>
          ))}
          {(!admin || data.canPay) && (
            <details>
              <summary>Retraits du portefeuille · toutes origines</summary>
              {!data.withdrawals.length && "Aucun retrait sur la période."}
              {data.withdrawals.map((x, i) => (
                <p key={i}>
                  {date(x.created_at)} · {x.requested_by} {x.amount}{" "}
                  {x.currency} · {states[x.status] || x.status}
                </p>
              ))}
            </details>
          )}
        </fieldset>
      )}
    </main>
  );
}
