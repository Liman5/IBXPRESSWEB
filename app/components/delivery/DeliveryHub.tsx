"use client";
import RuleEditor from "./RuleEditor";
import { useEffect, useState, useCallback } from "react";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import {
  countdown,
  metrics,
  description,
  proposal,
  relation,
  stage,
  journey,
  type Directory,
  type Ticket,
} from "../../lib/delivery/networkView";
import type { DriverMeResponse, DriverEarningsResponse } from "../../lib/delivery/apiTypes";
const card = "bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-sm text-slate-800";
const btn = "min-h-11 px-4 py-2 rounded-xl font-bold bg-slate-900 text-white disabled:opacity-50";
const field = "p-3 rounded-xl border border-slate-300 w-full";
const api = "/api/delivery/network";
export function sendNetwork(body: object) {
  return deliveryApiFetch<{ ok: boolean }>(api, { method: "POST", body: JSON.stringify(body) });
}
export function Art({ name }: { name: string }) {
  return (
    <img alt="" src={"/livraison/" + name + ".svg"} className="w-14 h-14 shrink-0" loading="lazy" />
  );
}
export function Journey({ status }: { status: string }) {
  const current = stage(status);
  if (current < 0) return null;
  return (
    <div className={card}>
      <strong>
        Étape {current + 1} sur 7 · {journey[current]}
      </strong>
      <div className="flex gap-1">
        {journey.map((label, i) => (
          <span
            key={label}
            title={label}
            className={"h-2 flex-1 rounded-full " + (i <= current ? "bg-teal-600" : "bg-slate-200")}
          />
        ))}
      </div>
    </div>
  );
}
export function PickupRequest({ id }: { id: string }) {
  const [ticket, set] = useState<Ticket | null>(null),
    [start, begin] = useState(0),
    [now, tick] = useState(0),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    if (!ticket) return;
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticket]);
  async function request() {
    lock(true);
    fail("");
    const r = await deliveryApiFetch<{ status: Ticket }>(
      "/api/delivery/driver/missions/" + id + "/pickup-code",
      { method: "POST", body: JSON.stringify({ action: "request", expected: ticket?.issueCount }) },
    );
    lock(false);
    if (!r.ok) return fail(r.error);
    set(r.data.status);
    begin(Date.now());
    tick(Date.now());
  }
  return (
    <section className={card}>
      <Art name="securite" />
      <p>
        Assurez-vous d’être arrivé chez le vendeur avant de générer et d’utiliser votre code de collecte.
      </p>
      {ticket && (
        <p className="font-bold">
          {countdown(ticket, now - start)} · {Math.max(0, 5 - ticket.issueCount)} génération(s)
          restante(s)
        </p>
      )}
      <button className={btn} disabled={busy || (ticket?.issueCount ?? 0) >= 5} onClick={request}>
        {ticket ? "Régénérer et invalider le précédent" : "Afficher mon code chez le vendeur"}
      </button>
      {error && <p role="alert">{error}</p>} <a href="/contact">Assistance</a>
    </section>
  );
}
export function Network({
  seller = false,
  value = "",
  choose,
  version = 0,
}: {
  seller?: boolean;
  value?: string;
  choose?: (v: string) => void;
  version?: number;
}) {
  const [data, set] = useState<Directory>(),
    [error, fail] = useState(""),
    [q, query] = useState(""),
    [busy, lock] = useState(false);
  const load = useCallback(async () => {
    const r = await deliveryApiFetch<Directory>(api + "?role=" + (seller ? "seller" : "driver"));
    if (r.ok) set(r.data);
    else fail(r.error);
  }, [seller]);
  useEffect(() => {
    void load();
  }, [load, version]);
  async function act(action: string, id: string, missionId?: string) {
    lock(true);
    fail("");
    const r = await sendNetwork({ action, id, missionId });
    if (!r.ok) fail(r.error);
    else {
      if (action === "remove" && id === value) choose?.("");
      await load();
    }
    lock(false);
  }
  const trusted =
    data?.people.filter((p) => ["pending", "favorite", "accepted"].includes(p.state ?? "")) ?? [];
  return (
    <section className={card}>
      <div className="flex items-center gap-3">
        <Art name="partenaires" />
        <h2 className="font-bold text-lg">
          {seller ? "Mes livreurs de confiance" : "Mes vendeurs partenaires"}
        </h2>
      </div>
      {seller && (
        <select
          className={field}
          aria-label="Destinataire réseau"
          value={value}
          onChange={(e) => choose?.(e.target.value)}
        >
          <option value="">Réseau IBXpress · Tous les livreurs compatibles</option>
          {trusted.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.available}>
              {p.name} · {p.available ? "Proposition directe" : "Indisponible"}
            </option>
          ))}
        </select>
      )}
      {error && <p role="alert">{error}</p>}
      <button onClick={load}>Actualiser</button>
      {data?.offers
        ?.filter((o) => o.state !== "published")
        .map((o) => (
          <div key={o.delivery_id} className="flex flex-wrap items-center gap-2">
            Mission {o.delivery_id.slice(0, 8)} · {proposal[o.state]} ·{" "}
            {new Date(o.expires_at).toLocaleString("fr-FR")}
            {o.state === "pending" ? (
              <button
                disabled={busy}
                className={btn}
                onClick={() => act("cancel", o.driver_id, o.delivery_id)}
              >
                Annuler la proposition
              </button>
            ) : (
              <>
                <button
                  disabled={busy}
                  className={btn}
                  onClick={() => act("publish", o.driver_id, o.delivery_id)}
                >
                  Publier dans le réseau
                </button>
                {value && (
                  <button
                    disabled={busy}
                    className={btn}
                    onClick={() => act("offer", value, o.delivery_id)}
                  >
                    Proposer au livreur sélectionné
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      <details open={!seller}>
        <summary className="cursor-pointer font-bold py-3">
          {seller ? "Livreurs recommandés dans votre zone" : "Invitations et collaborations"}
        </summary>
        <input
          className={field}
          value={q}
          placeholder="Rechercher par nom ou localité"
          onChange={(e) => query(e.target.value)}
        />
        {!data && !error && <p>Chargement…</p>}
        {data?.people.length === 0 && (
          <>
            <Art name="vide" />
            Aucune relation disponible dans cette zone.
          </>
        )}
        {data?.people
          .filter((p) => [p.name, ...(p.cities ?? [])].join(" ").toLowerCase().includes(q.toLowerCase()))
          .map((p) => (
            <article key={p.id} className="border-b py-4 space-y-2">
              {p.photo && <img className="rounded-full w-12 h-12 object-cover" src={p.photo} alt="" />}
              <b>
                {p.name} · {relation[p.state ?? ""] ?? "Livreur approuvé"}
              </b>
              {seller && <p>{description(p)}</p>}
              {p.recent?.length ? (
                <details>
                  <summary className="cursor-pointer py-2 font-bold">Livraisons récentes</summary>
                  {p.recent.map((row) => (
                    <p key={row.reference} className="py-1 text-sm">
                      #{row.reference} · {new Date(row.date).toLocaleDateString("fr-FR")} ·{" "}
                      {row.from || "Départ"} → {row.to || "Arrivée"}
                    </p>
                  ))}
                </details>
              ) : (
                p.lastDelivery && (
                  <p>
                    Dernière livraison ensemble · {new Date(p.lastDelivery).toLocaleDateString("fr-FR")}
                  </p>
                )
              )}
              <div className="flex flex-wrap gap-2">
                {(seller
                  ? !p.state
                    ? [["favorite", "Ajouter"]]
                    : [...(p.state === "favorite" ? [["invite", "Inviter"]] : []), ["remove", "Retirer"]]
                  : p.state === "pending"
                    ? [
                        ["accept", "Accepter"],
                        ["decline", "Refuser"],
                      ]
                    : [["end", "Mettre fin"]]
                ).map(([action, label]) => (
                  <button key={action} disabled={busy} className={btn} onClick={() => act(action, p.id)}>
                    {label}
                  </button>
                ))}
                {p.contact && (
                  <button
                    className={btn}
                    onClick={async () => {
                      const r = await deliveryApiFetch<{ conversation: { id: string } }>(
                        "/api/chat/conversations",
                        {
                          method: "POST",
                          body: JSON.stringify(
                            seller ? { buyerId: p.contact } : { sellerId: p.contact },
                          ),
                        },
                      );
                      if (r.ok) location.assign("/messages?c=" + r.data.conversation.id);
                      else fail(r.error);
                    }}
                  >
                    Discuter
                  </button>
                )}
              </div>
            </article>
          ))}
      </details>
    </section>
  );
}
export function Zones({ me, reload }: { me: DriverMeResponse; reload: () => Promise<void> }) {
  const [cities, set] = useState(me.coverage?.cities ?? []),
    [intercity, enable] = useState(!!me.coverage?.intercity),
    [options, fill] = useState<string[]>([]),
    [q, search] = useState(""),
    [info, say] = useState("");
  useEffect(() => {
    void deliveryApiFetch<{ cities: { countryCode: string; name: string }[] }>(
      "/api/delivery/catalog",
    ).then((r) =>
      r.ok
        ? fill(r.data.cities.filter((c) => c.countryCode === me.driver.countryCode).map((c) => c.name))
        : say(r.error),
    );
  }, [me.driver.countryCode]);
  return (
    <section className={card}>
      <Art name="zones" />
      <h2 className="font-bold">Mes zones de livraison · {cities.length}</h2>
      <p>La première ville est votre base. Touchez une ville sélectionnée pour la retirer.</p>
      <div className="flex flex-wrap gap-2">
        {cities.map((c) => (
          <button key={c} className={btn} onClick={() => set(cities.filter((x) => x !== c))}>
            {c} ×
          </button>
        ))}
      </div>
      <input
        className={field}
        placeholder="Chercher une localité"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {options
        .filter((c) => !cities.includes(c) && c.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 10)
        .map((c) => (
          <button className="p-3" key={c} onClick={() => set([...cities, c])}>
            + {c}
          </button>
        ))}
      <label className="block">
        <input type="checkbox" checked={intercity} onChange={(e) => enable(e.target.checked)} /> Trajets
        interurbains
      </label>
      <button
        className={btn}
        onClick={async () => {
          const r = await sendNetwork({ action: "coverage", cities, intercity });
          say(r.ok ? "Zones enregistrées" : r.error);
          if (r.ok) await reload();
        }}
      >
        Enregistrer
      </button>{" "}
      {info}
    </section>
  );
}
export function Activity({ me, gains = false }: { me: DriverMeResponse; gains?: boolean }) {
  const a = me.activity;
  if (gains)
    return (
      <section className={card}>
        <Art name="gains" />
        <strong>Rémunérations créées · UTC, hors retenues et annulations</strong>
        {!a?.earnings.length && <p>Aucune donnée disponible</p>}
        {a?.earnings.map((e) => (
          <div key={e.currency}>
            {[e.today, e.week, e.month].map((n, i) => (
              <div key={i}>
                {["Jour", "Semaine", "Mois"][i]} · {n.toLocaleString("fr-FR")} {e.currency}
                <div
                  className="h-2 bg-teal-600 rounded"
                  style={{ width: (100 * n) / Math.max(1, e.week, e.month) + "%" }}
                />
              </div>
            ))}
          </div>
        ))}
      </section>
    );
  return (
    <section className={card}>
      <Art name="performances" />
      <b>Mes performances · UTC</b>
      <div className="grid grid-cols-3 gap-3">
        {metrics(a).map(([label, n]) => (
          <div key={label}>
            {label}
            <b className="block text-lg">{n ?? "—"}</b>
          </div>
        ))}
      </div>
      <p>Réussite sur les missions clôturées · Acceptation sur les réponses enregistrées.</p>
    </section>
  );
}
export function Home({
  me,
  go,
  toggle,
  busy,
}: {
  me: DriverMeResponse;
  go: (id: string) => void;
  toggle: () => void;
  busy: boolean;
}) {
  const [earn, set] = useState<DriverEarningsResponse>();
  useEffect(() => {
    void deliveryApiFetch<DriverEarningsResponse>("/api/delivery/drivers/me/earnings").then((r) => {
      if (r.ok) set(r.data);
    });
  }, []);
  const d = me.driver;
  return (
    <>
      <div className="flex items-center gap-3 mb-3">
        {me.avatar ? (
          <img className="rounded-full w-12 h-12 object-cover" src={me.avatar} alt="" />
        ) : (
          <Art name="profil" />
        )}
        <div className="flex-1">
          Niveau {d.level} · {me.coverage?.cities.join(", ") || d.city || "Zones à préciser"}
        </div>
        <button className={btn} disabled={busy || !me.activeForMissions} onClick={toggle}>
          {d.isAvailable ? "Disponible ✓" : "Indisponible"}
        </button>
      </div>
      {d.activeDeliveries > 0 && (
        <button
          className="bg-teal-800 text-white p-4 rounded-2xl font-bold w-full"
          onClick={() => go("missions")}
        >
          {d.activeDeliveries} en cours · Continuer →
        </button>
      )}
      <figure className="relative overflow-hidden rounded-3xl my-3">
        <img
          className="w-full"
          src={me.banner || "/livraison/accueil.webp"}
          alt="Livreur IBXpress à moto"
        />
        <figcaption className="absolute left-0 inset-y-0 w-[32%] bg-gradient-to-r from-orange-50 to-transparent flex items-center pl-3 text-sm sm:text-2xl font-black text-slate-900">
          Livrez et gagnez avec IBXpress
        </figcaption>
      </figure>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          [
            "Disponible",
            earn?.wallet
              ? earn.wallet.available.toLocaleString("fr-FR") + " " + earn.wallet.currency
              : "—",
          ],
          [
            "En attente",
            earn ? earn.summary.pending.toLocaleString("fr-FR") + " " + earn.summary.currency : "—",
          ],
          ["Livraisons", me.activity?.total ?? "—"],
          ["Note", d.ratingCount ? d.ratingAvg + " / 5" : "Sans avis"],
        ].map(([l, v]) => (
          <div key={l} className={card}>
            {l}
            <strong className="block text-lg">{v}</strong>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["missions", "gains", "zones", "partenaires", "performances", "profil"].map((k) => (
          <button
            key={k}
            className="bg-slate-50 rounded-2xl flex flex-col items-center text-xs sm:text-base capitalize font-semibold py-3"
            onClick={() => go(k)}
          >
            <Art name={k} />
            {k}
          </button>
        ))}
      </div>
    </>
  );
}
export function Settings() {
  const [slides, change] = useState(
    [
      "Livrez et gagnez avec IBXpress",
      "Chaque livraison compte",
      "Développez votre réseau de vendeurs partenaires",
    ].map((title, slot) => ({ slot, title, url: "", visible: true })),
  );
  const patch = (slot: number, fields: Partial<(typeof slides)[number]>) =>
    change((old) => old.map((v) => (v.slot === slot ? { ...v, ...fields } : v)));
  const [banner, set] = useState(""),
    [minutes, delay] = useState(""),
    [msg, say] = useState("");
  useEffect(() => {
    void deliveryApiFetch<{ banner: string; slides?: typeof slides; response_minutes: number }>(
      api + "?role=admin",
    ).then((r) => {
      if (r.ok) {
        set(r.data.banner ?? "");
        if (r.data.slides) change(r.data.slides);
        delay(String(r.data.response_minutes));
      } else say(r.error);
    });
  }, []);
  return (
    <details className={card}>
      <summary>Réseau de livraison</summary>
      <RuleEditor />
      <h3 className="font-bold">Carrousel institutionnel mobile</h3>
      {slides.map((v, i) => (
        <fieldset key={v.slot} className="my-2 rounded-lg border p-2">
          <input
            className={field}
            maxLength={68}
            value={v.title}
            onChange={(e) => patch(v.slot, { title: e.target.value })}
          />
          <label>
            <input
              type="checkbox"
              checked={v.visible}
              onChange={(e) => patch(v.slot, { visible: e.target.checked })}
            />{" "}
            Afficher
          </label>
          <button
            className="mx-3"
            disabled={!i}
            onClick={() =>
              change((a) => {
                const next = [...a];
                [next[i - 1], next[i]] = [next[i], next[i - 1]];
                return next;
              })
            }
          >
            Monter ↑
          </button>
          <input
            type="file"
            accept="image/webp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const body = new FormData();
              body.set("file", f);
              say("Transfert R2…");
              const r = await deliveryApiFetch<{ url: string }>("/api/delivery/publications", {
                method: "POST",
                body,
              });
              if (r.ok) patch(v.slot, { url: r.data.url });
              say(r.ok ? "Image transférée. Enregistrez pour appliquer." : r.error);
            }}
          />
          {v.url && <img alt={v.title} src={v.url} className="max-w-full" />}
        </fieldset>
      ))}
      <label>
        Bannière institutionnelle commune · URL HTTPS, vide pour le visuel IBXpress
        <input className={field} value={banner} onChange={(e) => set(e.target.value)} />
      </label>
      <label>
        Délai de réponse en minutes
        <input className={field} type="number" value={minutes} onChange={(e) => delay(e.target.value)} />
      </label>
      <button
        className={btn}
        onClick={async () => {
          const r = await sendNetwork({ action: "settings", minutes, banner, slides });
          say(r.ok ? "Enregistré" : r.error);
        }}
      >
        Enregistrer
      </button>
      {msg}
    </details>
  );
}
