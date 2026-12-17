"use client";
import { useState, useEffect } from "react";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import { useBuilder, describeRun, type Run } from "../../lib/delivery/runView";
async function call<T>(body?: object) {
  const r = await deliveryApiFetch<T>(
    "/api/delivery/runs",
    body ? { method: "POST", body: JSON.stringify(body) } : {},
  );
  if (!r.ok) throw Error(r.error);
  return r.data;
}
const box =
  "p-4 my-3 bg-white rounded-xl border space-y-3 [&_button]:rounded-lg [&_button]:bg-slate-900 [&_button]:text-white [&_button]:p-3 [&_button:disabled]:opacity-50";
export function Builder({ items, target }: { items: Parameters<typeof useBuilder>[0]; target: string }) {
  const { orders, ids, pick, suggest, submit, totals, button, msg, busy } = useBuilder(
    items,
    target,
    call,
  );
  if (target.startsWith("urgent:") || orders.length < 2) return null;
  return (
    <details className={box}>
      <summary className="cursor-pointer font-bold">
        Créer une tournée · {target ? "Partenaire sélectionné" : "Réseau général"}
      </summary>
      <button disabled={busy} onClick={suggest}>
        Suggérer par destination
      </button>
      {orders.map((x) => (
        <label className="block p-3 border rounded-xl" key={x.id}>
          <input
            type="checkbox"
            checked={ids.includes(x.id)}
            disabled={busy}
            onChange={() => pick(ids.includes(x.id) ? ids.filter((i) => i !== x.id) : [...ids, x.id])}
          />{" "}
          #{x.orderId.slice(0, 8)} · {x.pickup.address} → {x.dropoff.city}
        </label>
      ))}
      <p className="whitespace-pre-line">
        {ids.length} colis · {totals}
      </p>
      <button disabled={busy || ids.length < 2} onClick={submit}>
        {button}
      </button>
      <p>{msg}</p>
    </details>
  );
}
export function Runs({
  position,
  refresh,
  nextStep,
}: {
  position: () => Promise<object | null>;
  refresh: () => Promise<unknown>;
  nextStep: (id: string) => void;
}) {
  const [runs, set] = useState<Run[]>([]),
    [busy, lock] = useState(false),
    [error, note] = useState("");
  async function load() {
    try {
      set((await call<{ runs: Run[] }>()).runs);
      note("");
    } catch (e) {
      note(String(e));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function answer(id: string, action: string) {
    lock(true);
    try {
      const point = action === "accept" ? await position() : {};
      if (!point) throw Error("Autorisez une position précise pour accepter.");
      await call({ id, action, ...point });
      await Promise.all([refresh(), load()]);
    } catch (e) {
      note(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div>
      {error && <p>{error}</p>}
      {runs.map((r) => {
        const { title, body, next } = describeRun(r);
        return (
          <article className={box} key={r.id}>
            <strong>{title}</strong>
            <div className="bg-emerald-50 text-emerald-800 rounded-xl p-3">
              Rémunération totale{" "}
              <b className="text-xl">
                {r.amount.toLocaleString("fr-FR")} {r.currency}
              </b>
            </div>
            <p className="whitespace-pre-line">{body}</p>
            {r.active ? (
              next?.id && (
                <button onClick={() => nextStep(next.id!)}>Étape suivante · {next.city}</button>
              )
            ) : (
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => answer(r.id, "decline")}>
                  Refuser
                </button>
                <button
                  disabled={busy || Date.parse(r.expires) <= Date.now()}
                  onClick={() => answer(r.id, "accept")}
                >
                  Accepter la tournée
                </button>
              </div>
            )}
          </article>
        );
      })}
      <button className="text-sm font-bold py-3" disabled={busy} onClick={load}>
        Actualiser les tournées
      </button>
    </div>
  );
}
