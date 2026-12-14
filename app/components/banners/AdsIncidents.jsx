"use client";
import { useCallback, useEffect, useState } from "react";
export default function AdsIncidents({ authHeaders }) {
  const [page, setPage] = useState(0),
    [data, setData] = useState(),
    [error, warn] = useState("");
  const refresh = useCallback(
    async (signal) => {
      try {
        const response = await fetch(
          "/api/admin/banners/incidents?page=" + page,
          { headers: await authHeaders(), signal, cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        setData(result.data);
        warn("");
      } catch (e) {
        if (!signal?.aborted) warn(e.message);
      }
    },
    [authHeaders, page],
  );
  useEffect(() => {
    const c = new AbortController();
    void refresh(c.signal);
    const timer = setInterval(() => void refresh(c.signal), 60000);
    return () => {
      clearInterval(timer);
      c.abort();
    };
  }, [refresh]);
  async function annotate(id) {
    const note = window.prompt(
      "Décrivez votre intervention ou le suivi nécessaire",
    );
    if (!note?.trim()) return;
    try {
      const r = await fetch("/api/admin/banners/incidents", {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ id, note }),
      });
      if (!r.ok) throw Error();
      await refresh();
    } catch {
      warn("Note non enregistrée.");
    }
  }
  return (
    <section className="space-y-4 text-sm">
      <div className="flex justify-between">
        <h2 className="text-lg font-bold">Surveillance des campagnes</h2>
        <button onClick={() => refresh()}>Actualiser</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p
            className={
              data.tick && Date.now() - Date.parse(data.tick) < 150000
                ? "text-green-700"
                : "text-red-600"
            }
          >
            Dernière rotation réussie ·{" "}
            {data.tick
              ? new Date(data.tick).toLocaleString("fr-FR")
              : "Aucun passage enregistré"}
          </p>
          {data.issues.length === 0 && !page && (
            <p>Aucune anomalie détectée sur les campagnes.</p>
          )}
          {data.issues.map((i) => (
            <article className="rounded-xl border p-4" key={i.id + i.issue}>
              <button
                className="float-right text-orange-600"
                onClick={() => annotate(i.id)}
              >
                Consigner une intervention
              </button>
              <strong>
                {i.issue} · {i.title}
              </strong>
              <p>
                {i.status} · {i.placement_code} ·{" "}
                {new Date(i.starts_at).toLocaleString("fr-FR")}
              </p>
              <small>{i.id}</small>
            </article>
          ))}
          <h3 className="font-bold">
            Historique des interventions et des erreurs
          </h3>
          {data.history.map((h) => (
            <div key={h.id} className="border-b pb-2">
              <b>{h.action}</b> ·{" "}
              {new Date(h.created_at).toLocaleString("fr-FR")}
              <p>{h.note}</p>
              <small>
                {h.campaign_id} · {h.actor}
              </small>
            </div>
          ))}
          <div className="flex gap-4">
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              Précédent
            </button>
            {page + 1}
            <button
              disabled={Math.max(data.history.length, data.issues.length) < 50}
              onClick={() => setPage(page + 1)}
            >
              Suivant
            </button>
          </div>
        </>
      )}
    </section>
  );
}
