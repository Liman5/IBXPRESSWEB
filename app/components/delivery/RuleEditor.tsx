"use client";
import { useState, useEffect } from "react";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
type Rule = {
  id: string;
  version: number;
  title: string;
  state: string;
  body: string;
  required: boolean;
  effective_at?: string;
};
const api = "/api/delivery/publications";
export default function RuleEditor() {
  const [rows, list] = useState<Rule[]>([]),
    [current, choose] = useState<Rule>(),
    [text, edit] = useState(""),
    [required, ask] = useState(false),
    [effective, date] = useState(""),
    [msg, say] = useState("");
  async function load() {
    const r = await deliveryApiFetch<{ rules: Rule[] }>(api + "?admin");
    if (r.ok) list(r.data.rules);
    else say(r.error);
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(action: string) {
    if (!current) return;
    if (
      action !== "draft" &&
      !window.confirm(
        action === "publish"
          ? "Publier cette version validée pour les livreurs ?"
          : "Archiver cette version ?",
      )
    )
      return;
    const r = await deliveryApiFetch(api, {
      method: "POST",
      body: JSON.stringify({
        action,
        id: current.id,
        confirm: true,
        body: text,
        required,
        effective: effective ? new Date(effective).toISOString() : "",
      }),
    });
    if (!r.ok) return say(r.error);
    choose(undefined);
    say("Version enregistrée");
    await load();
  }
  return (
    <details className="my-4">
      <summary>Règlements · versions et publication</summary>
      <p>
        Projets pour le Togo à faire valider avant publication. Les versions publiées restent immuables.
      </p>
      <select
        className="w-full border p-2"
        value={current?.id ?? ""}
        onChange={(e) => {
          const row = rows.find((r) => r.id === e.target.value);
          choose(row);
          edit(row?.body ?? "");
          ask(!!row?.required);
          date("");
        }}
      >
        <option value="">Choisir une version</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title} · v{r.version} · {r.state} {r.effective_at?.slice(0, 10)}
          </option>
        ))}
      </select>
      {current && (
        <div className="grid gap-3">
          <textarea
            className="border p-3"
            rows={9}
            value={text}
            onChange={(e) => edit(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={required} onChange={(e) => ask(e.target.checked)} /> Demander
            une acceptation explicite
          </label>
          <details>
            <summary>Aperçu</summary>
            <h3>{current.title}</h3>
            <p className="whitespace-pre-wrap">{text}</p>
          </details>
          <button onClick={() => save("draft")}>Enregistrer un nouveau brouillon</button>
          {current.state === "draft" && (
            <>
              <label>
                Entrée en vigueur (heure locale){" "}
                <input type="datetime-local" value={effective} onChange={(e) => date(e.target.value)} />
              </label>
              <button
                disabled={!effective || current.body !== text || required !== current.required}
                onClick={() => save("publish")}
              >
                Publier cette version enregistrée
              </button>
            </>
          )}
          {current.state !== "archived" && (
            <button onClick={() => save("archive")}>Archiver cette version</button>
          )}
        </div>
      )}
      <p role="status">{msg}</p>
    </details>
  );
}
