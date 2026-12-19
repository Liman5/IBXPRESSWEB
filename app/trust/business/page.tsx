"use client";
import { useState, useEffect } from "react";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
import { businessDocuments } from "@/app/lib/trust/settings";
const fields = "rounded-lg border p-2 w-full bg-white";
const button =
  "rounded-lg bg-orange-700 text-white px-3 py-2 disabled:opacity-60";
const labels: Record<string, string> = {
  pending: "En vérification",
  approved: "Approuvé",
  additional: "Complément demandé",
  rejected: "Refusé",
  appealed: "Réexamen demandé",
  superseded: "Remplacé",
};
type Data = {
  items: {
    id: string;
    member?: string;
    name?: string;
    shop: string;
    reason?: string;
    kind: keyof typeof businessDocuments;
    status: string;
    created_at: string;
    expires_at?: string;
  }[];
  members: { id: string; full_name: string }[];
  more: boolean;
};
export default function Business() {
  const [admin, review] = useState(false),
    [data, set] = useState<Data>(),
    [offset, page] = useState(0),
    [notice, say] = useState(""),
    [busy, lock] = useState(false),
    [refresh, tick] = useState(0);
  async function api(body?: FormData | object) {
    const token = await getFreshAccessToken();
    if (!token) throw Error("Veuillez vous connecter.");
    const headers = new Headers({ Authorization: "Bearer " + token });
    const multipart = body instanceof FormData;
    if (!multipart) headers.set("Content-Type", "application/json");
    const res = await fetch(
      "/api/trust/business?offset=" +
        offset +
        "&review=" +
        (new URLSearchParams(location.search).get("review") === "1"
          ? "1"
          : "0"),
      {
        cache: "no-store",
        headers,
        method: body ? "POST" : "GET",
        body: multipart ? body : body ? JSON.stringify(body) : undefined,
      },
    );
    const json = await res.json();
    if (!json.ok) throw Error(json.error);
    return json.data;
  }
  useEffect(() => {
    let live = true;
    review(new URLSearchParams(location.search).get("review") === "1");
    set(undefined);
    api()
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) say(e.message);
      });
    return () => {
      live = false;
    };
  }, [offset, refresh]);
  async function send(body: FormData | object, form?: HTMLFormElement) {
    if (busy) return;
    lock(true);
    say("");
    try {
      const r = await api(body);
      if (r.url) {
        window.open(r.url, "_blank", "noopener,noreferrer");
        return;
      }
      form?.reset();
      say("Enregistré. La vérification reste distincte du dépôt.");
      tick((n) => n + 1);
    } catch (e) {
      say(e instanceof Error ? e.message : "Enregistrement non confirmé.");
    } finally {
      lock(false);
    }
  }
  return (
    <main className="max-w-xl mx-auto p-5 space-y-4 text-sm">
      <a
        href={admin ? "/admin/trust/overview" : "/trust/protection"}
        className="text-orange-800 underline"
      >
        Retour
      </a>
      <h1 className="text-xl font-bold">
        {admin ? "Contrôler les justificatifs" : "Justificatifs de la boutique"}
      </h1>
      <p role="status">{notice || (!data ? "Chargement…" : "")}</p>
      {data && !admin && (
        <details className="border rounded-xl p-4">
          <summary>Déposer ou renouveler un justificatif</summary>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(new FormData(e.currentTarget), e.currentTarget);
            }}
          >
            <label>
              Personne concernée
              <select className={fields} name="member">
                <option value="">Boutique</option>
                {data.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Justificatif
              <select name="kind" className={fields}>
                {Object.entries(businessDocuments).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <input
              type="file"
              required
              name="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className={fields}
            />
            <p>
              PDF simple ou image, 4 Mo maximum. Vérifiez votre autorisation et
              masquez les données inutiles. Seuls les contrôleurs habilités
              accèdent à la pièce.
            </p>
            <button disabled={busy} className={button}>
              Transmettre pour examen
            </button>
          </form>
        </details>
      )}
      {data && !data.items.length && <p>Aucun justificatif à afficher.</p>}
      {data?.items.map((p) => (
        <section className="border rounded-xl p-4 space-y-2" key={p.id}>
          <h2 className="font-bold">
            {p.shop} {p.name} · {businessDocuments[p.kind]}
          </h2>
          <p>
            {labels[p.status]} ·{" "}
            {new Date(p.created_at).toLocaleDateString("fr-FR")}
          </p>
          {p.expires_at && (
            <p>
              {Date.parse(p.expires_at) < Date.now()
                ? "Expiré le"
                : "Valable jusqu’au"}{" "}
              {new Date(p.expires_at).toLocaleString("fr-FR")}
            </p>
          )}
          {p.reason && <p>{p.reason}</p>}
          {admin && (
            <button
              disabled={busy}
              className="underline"
              onClick={() => send({ action: "view", id: p.id })}
            >
              Consulter la pièce privée
            </button>
          )}
          {(admin || p.status === "rejected") && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const values = Object.fromEntries(
                  new FormData(e.currentTarget),
                );
                if (window.confirm("Confirmer cette opération ?"))
                  void send({
                    ...values,
                    id: p.id,
                    expires: values.expires
                      ? new Date(String(values.expires)).toISOString()
                      : null,
                  });
              }}
            >
              {admin ? (
                <>
                  <label>
                    Décision
                    <select
                      required
                      defaultValue=""
                      className={fields}
                      name="action"
                    >
                      <option value="">Choisir</option>
                      <option value="additional">Demander un complément</option>
                      <option value="approved">Approuver</option>
                      <option value="rejected">Refuser</option>
                    </select>
                  </label>
                  <label>
                    Expiration éventuelle
                    <input
                      className={fields}
                      name="expires"
                      type="datetime-local"
                    />
                  </label>
                </>
              ) : (
                <input name="action" type="hidden" value="appeal" />
              )}
              <textarea
                name="reason"
                required
                minLength={10}
                maxLength={500}
                placeholder="Motif communiqué à la boutique"
                className={fields}
              />
              <button className={button} disabled={busy}>
                {admin ? "Consigner la décision" : "Demander un réexamen"}
              </button>
            </form>
          )}
        </section>
      ))}
      {offset > 0 && (
        <button onClick={() => page(offset - 20)}>Précédent</button>
      )}{" "}
      {data?.more && <button onClick={() => page(offset + 20)}>Suivant</button>}
    </main>
  );
}
