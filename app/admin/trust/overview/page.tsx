"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
import {
  DISPUTE_STATUS_LABELS,
  DISPUTE_CATEGORIES,
  type DisputeStatus,
} from "@/app/lib/delivery/casePolicy";
type Snapshot = {
  businessEnabled: boolean;
  levelEnabled: boolean;
  levels: {
    id: string;
    driver: string;
    previous: number;
    target: number;
    reason: string;
    delivery_drivers: { full_name: string };
  }[];
  risk: Record<string, number>;
  stats: Record<string, number | null>;
  agents?: { id: string; name: string }[];
  cases: {
    trust_routing: number;
    trust_priority: number;
    trust_assignee?: string;
    id: string;
    status: DisputeStatus;
    category: string;
    subject: string;
    created_at: string;
  }[];
  more: boolean;
};
const field = "bg-white rounded-lg border text-sm px-3 py-2";
export default function Overview() {
  const [data, set] = useState<Snapshot>(),
    [error, say] = useState(""),
    [days, period] = useState("30"),
    [status, filter] = useState(""),
    [query, search] = useState(""),
    [offset, page] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const p = new URLSearchParams({
      days,
      status,
      q: query,
      offset: String(offset),
    });
    set(undefined);
    say("");
    getFreshAccessToken()
      .then((token) =>
        fetch("/api/trust/overview?" + p, {
          signal: controller.signal,
          cache: "no-store",
          headers: { Authorization: "Bearer " + token },
        }),
      )
      .then((r) => r.json())
      .then((r) => {
        if (!controller.signal.aborted) {
          if (!r.ok) throw Error(r.error);
          set(r.data);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) say(e.message);
      });
    return () => controller.abort();
  }, [days, status, query, offset]);
  return (
    <main className="max-w-5xl mx-auto p-5 space-y-5">
      <nav className="text-orange-700 text-sm flex flex-wrap gap-4">
        <Link href="/admin">Administration</Link>
        {data?.businessEnabled && (
          <Link href="/trust/business?review=1">Contrôle des boutiques</Link>
        )}{" "}
        <Link href="/admin/trust/settings">Paramètres et journal</Link>{" "}
        <Link href="/admin/trust">Règlements</Link>
        <Link href="/trust/mediation">Médiations</Link>
      </nav>
      <h1 className="font-bold text-2xl">Centre de confiance et de sécurité</h1>
      <div className="flex gap-3 items-center">
        <select
          aria-label="Période"
          className={field}
          value={days}
          onChange={(e) => {
            period(e.target.value);
            page(0);
          }}
        >
          {[7, 30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n} derniers jours
            </option>
          ))}
        </select>
        <span className="text-xs text-gray-600">
          Les montants concernent les opérations couvertes par le centre. Une
          approbation ne confirme aucun versement.
        </span>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>Chargement des données…</p>
      ) : (
        <dl className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          {Object.entries(data.stats).map(([name, value]) => (
            <div className="p-3 bg-gray-50 border rounded-xl" key={name}>
              <dt className="text-sm text-gray-600">{name}</dt>
              <dd className="text-xl font-bold">
                {value === null
                  ? "Non disponible"
                  : value.toLocaleString("fr-FR")}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {data && (
        <details className="bg-white border rounded-xl p-4 text-sm">
          <summary>Contrôles et rapprochement</summary>
          <p className="my-2">
            Ces indicateurs demandent un examen humain. Les règlements à
            reprendre sont comptés à l’instant présent.
          </p>
          {Object.entries(data.risk ?? {}).map(([k, n]) => (
            <p key={k}>
              {k} · <b>{n}</b>
            </p>
          ))}
        </details>
      )}
      {data?.levelEnabled && (
        <details className="bg-white border rounded-xl p-4 text-sm">
          <summary>Progression des livreurs</summary>
          <p>
            Le propriétaire vérifie les demandes d’un autre responsable. Chaque
            étape est journalisée.
          </p>
          {[...data.levels, null].map((item) => (
            <form
              key={item?.id ?? "new"}
              className="space-y-2 my-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const values = Object.fromEntries(
                  new FormData(e.currentTarget),
                );
                if (!window.confirm("Confirmer cette opération de niveau ?"))
                  return;
                try {
                  const token = await getFreshAccessToken();
                  const result = await fetch("/api/trust/overview", {
                    method: "POST",
                    headers: {
                      Authorization: "Bearer " + token,
                      "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                      ...values,
                      confirm: true,
                      id: item?.id,
                      driver: item?.driver ?? values.driver,
                    }),
                  });
                  const json = await result.json();
                  if (!json.ok) say(json.error);
                  else window.location.reload();
                } catch {
                  say(
                    "Enregistrement non confirmé. Actualisez avant de réessayer.",
                  );
                }
              }}
            >
              {item ? (
                <>
                  <p>
                    {item.delivery_drivers.full_name} · {item.previous} →{" "}
                    {item.target} · {item.reason}
                  </p>
                  <select
                    name="step"
                    required
                    defaultValue=""
                    className={field}
                  >
                    <option value="">Décision</option>
                    <option value="approve">Approuver</option>
                    <option value="reject">Refuser</option>
                  </select>
                </>
              ) : (
                <>
                  <input type="hidden" name="step" value="submit" />
                  <input
                    name="driver"
                    className={field}
                    required
                    placeholder="Identifiant du livreur"
                  />
                </>
              )}
              <input
                name="reason"
                minLength={10}
                maxLength={500}
                className={field}
                placeholder="Motif détaillé"
                required
              />
              <button className="font-bold text-orange-700">
                {item ? "Enregistrer" : "Proposer le niveau suivant"}
              </button>
            </form>
          ))}
        </details>
      )}
      <h2 className="text-xl font-bold">Litiges de livraison</h2>
      <form
        className="flex gap-2 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q") || ""));
          page(0);
        }}
      >
        <input name="q" className={field} placeholder="Rechercher un objet" />
        <select
          aria-label="État"
          className={field}
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            page(0);
          }}
        >
          <option value="">Tous les états</option>
          {Object.entries(DISPUTE_STATUS_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <button className={field}>Rechercher</button>
      </form>
      {data?.cases.length === 0 && <p>Aucun dossier pour cette sélection.</p>}
      {data?.cases.map((c) => (
        <section className="rounded-xl border p-2" key={c.id}>
          <Link
            href={"/trust/mediation?id=" + c.id}
            className="block rounded-lg border p-3 hover:border-orange-500"
          >
            <p className="text-sm text-orange-800">
              {DISPUTE_CATEGORIES[c.category]} ·{" "}
              {DISPUTE_STATUS_LABELS[c.status]} ·{" "}
              {new Date(c.created_at).toLocaleDateString("fr-FR")}
            </p>
            <strong>{c.subject}</strong>
            <p>
              {["Standard", "Prioritaire", "Urgent"][c.trust_priority]} ·{" "}
              {data.agents?.find((a) => a.id === c.trust_assignee)?.name ||
                "À attribuer"}
            </p>
          </Link>
          {!!data.agents?.length &&
            !["closed", "resolved", "rejected"].includes(c.status) && (
              <details className="text-sm mt-2">
                <summary>Attribuer ou modifier la priorité</summary>
                <form
                  className="flex gap-2 flex-wrap mt-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const values = Object.fromEntries(
                      new FormData(e.currentTarget),
                    );
                    if (
                      !window.confirm(
                        "Confirmer l’attribution ? Le médiateur rejoint le dossier. Les autres intervenants conservent leurs droits.",
                      )
                    )
                      return;
                    try {
                      const token = await getFreshAccessToken();
                      const r = await fetch("/api/trust/overview", {
                        method: "POST",
                        headers: {
                          Authorization: "Bearer " + token,
                          "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                          ...values,
                          id: c.id,
                          revision: c.trust_routing,
                          step: "assign",
                          confirm: true,
                        }),
                      });
                      const j = await r.json();
                      if (j.ok) window.location.reload();
                      else say(j.error);
                    } catch {
                      say("Attribution non confirmée. Actualisez la file.");
                    }
                  }}
                >
                  <select
                    className={field}
                    name="agent"
                    defaultValue={c.trust_assignee || ""}
                    required
                  >
                    <option value="">Médiateur</option>
                    {data.agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className={field}
                    name="priority"
                    defaultValue={c.trust_priority}
                  >
                    <option value="0">Standard</option>
                    <option value="1">Prioritaire</option>
                    <option value="2">Urgent</option>
                  </select>
                  <input
                    className={field}
                    name="reason"
                    placeholder="Motif"
                    required
                    minLength={10}
                    maxLength={500}
                  />
                  <button className={field}>Attribuer</button>
                </form>
              </details>
            )}
        </section>
      ))}
      {offset > 0 && (
        <button className={field} onClick={() => page(offset - 20)}>
          Précédent
        </button>
      )}
      {data?.more && (
        <button className={field} onClick={() => page(offset + 20)}>
          Suivant
        </button>
      )}
    </main>
  );
}
