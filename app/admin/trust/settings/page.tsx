"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import {
  options,
  initial,
  invalidSettings,
  type Values,
} from "@/app/lib/trust/settings";
import { previewReturn } from "@/app/lib/trust/policy";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
type Data = {
  id: string | null;
  owner: boolean;
  reviewer: boolean;
  enabled: boolean;
  current: Values;
  draft?: { id: string; values_json: Values; reason: string };
  history: {
    id: number;
    actor: string;
    recorded_at: string;
    status: string;
    reason: string;
  }[];
};
const groups = Array.from(
  new Set(Object.values(options).map((x) => x.section)),
);
const field = "p-2 border rounded-lg bg-white w-full text-sm";
async function call(body?: object) {
  const token = await getFreshAccessToken();
  if (!token) throw Error("Veuillez vous connecter.");
  const res = await fetch("/api/trust/settings", {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const r = await res.json();
  if (!r.ok) throw Error(r.error);
  return r.data;
}
export default function Settings() {
  const [data, set] = useState<Data>(),
    [values, edit] = useState(initial),
    [reason, explain] = useState(""),
    [group, show] = useState(groups[0]),
    [notice, say] = useState(""),
    [busy, lock] = useState(false);
  async function load() {
    const d: Data = await call();
    set(d);
    edit({ ...initial, ...(d.draft?.values_json ?? d.current) });
  }
  useEffect(() => {
    load().catch((e) => say(e.message));
  }, []);
  async function save(action: string) {
    lock(true);
    say("");
    try {
      if (action !== "reject" && invalidSettings(values))
        throw Error(invalidSettings(values));
      await call({ action, values, id: data?.draft?.id ?? data?.id, reason });
      explain("");
      await load();
      say("Décision enregistrée.");
    } catch (e) {
      say(e instanceof Error ? e.message : "Enregistrement interrompu.");
    } finally {
      lock(false);
    }
  }
  const [paid, setPaid] = useState(""),
    [cause, setCause] = useState<"change_of_mind" | "defect">("defect");
  const preview = () => {
    const gross = Number(paid);
    if (!Number.isSafeInteger(gross) || gross <= 0 || invalidSettings(values))
      return "Saisissez un montant entier positif et des paramètres valides.";
    try {
      const result = previewReturn(
        [
          {
            id: "preview",
            quantity: 1,
            requested: 1,
            alreadyReturned: 0,
            paid: gross,
            sellerNet: gross,
          },
        ],
        cause,
        {
          exempt: false,
          responsible: cause === "defect" ? "seller" : "buyer",
          version: "simulation",
          reason: "Instruction du retour",
          fixed: values.feeFixed,
          basisPoints: values.feeRate,
          cap: values.feeCap,
        },
      );
      return (
        "Brut " +
        gross +
        " FCFA · Frais " +
        result.fee +
        " FCFA · Net " +
        result.refund +
        " FCFA"
      );
    } catch {
      return "Frais incompatibles avec le montant. Examen manuel requis.";
    }
  };
  const changes = Object.entries(options).filter(
    ([k]) => values[k] !== data?.current[k],
  );
  return (
    <main className="mx-auto max-w-3xl p-5 text-gray-900 text-sm space-y-4">
      <Link className="text-orange-800" href="/admin/trust/overview">
        ← Centre de confiance
      </Link>
      <h1 className="font-bold text-2xl">Paramètres de confiance</h1>
      {notice && (
        <p role="status" className="rounded-lg p-3 bg-orange-50">
          {notice}
        </p>
      )}
      {!data && !notice && <p>Chargement…</p>}
      {data && (
        <>
          <p>
            {data.id
              ? "Version active " + data.id.slice(0, 8)
              : "Valeurs proposées pour relecture. Aucune version active."}{" "}
            {!data.enabled && "Activation verrouillée."} Les engagements déjà
            conclus sont conservés. Les tarifs de retour et les plafonds restent
            soumis aux autorisations nécessaires.
          </p>
          {data.draft && (
            <p className="p-3 bg-amber-50 rounded-lg">
              Révision à contrôler · {data.draft.reason}
            </p>
          )}
          <select
            className={field}
            aria-label="Rubrique"
            onChange={(e) => show(e.target.value)}
            value={group}
          >
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <fieldset
            disabled={busy || !data.owner || !!data.draft}
            className="grid sm:grid-cols-2 gap-4 border rounded-xl p-4"
          >
            {Object.entries(options)
              .filter(([, o]) => o.section === group)
              .map(([key, o]) => (
                <label
                  key={key}
                  className="flex flex-col justify-between gap-1"
                >
                  {o.label}
                  {key.startsWith("case_") || key.startsWith("incident_") ? (
                    <select
                      className={field}
                      value={values[key]}
                      onChange={(e) =>
                        edit({ ...values, [key]: Number(e.target.value) })
                      }
                    >
                      {(key.startsWith("case_")
                        ? ["Standard", "Prioritaire", "Urgent"]
                        : ["Gravité signalée", "Au moins moyenne", "Élevée"]
                      ).map((label, n) => (
                        <option key={n} value={n}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : o.max === 1 ? (
                    <select
                      className={field}
                      disabled={o.min === 1}
                      value={values[key]}
                      onChange={(e) =>
                        edit({ ...values, [key]: Number(e.target.value) })
                      }
                    >
                      <option value="0">Non</option>
                      <option value="1">Oui</option>
                    </select>
                  ) : (
                    <input
                      className={field}
                      type="number"
                      min={o.min}
                      max={o.max}
                      value={Number.isFinite(values[key]) ? values[key] : ""}
                      onChange={(e) =>
                        edit({ ...values, [key]: e.target.valueAsNumber })
                      }
                    />
                  )}
                </label>
              ))}
          </fieldset>
          <details className="rounded-lg border p-3">
            <summary>Simuler les frais de retour</summary>
            <p className="my-2">
              Aucun prélèvement. Vérifiez la version du règlement et la
              responsabilité avant toute décision.
            </p>
            <label>
              Montant à rembourser en FCFA
              <input
                className={field}
                type="number"
                min="1"
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
              />
            </label>
            <label>
              Cause du retour
              <select
                className={field}
                value={cause}
                onChange={(e) =>
                  setCause(
                    e.target.value === "defect" ? "defect" : "change_of_mind",
                  )
                }
              >
                <option value="defect">Défaut ou erreur du vendeur</option>
                <option value="change_of_mind">
                  Changement d’avis, acheteur responsable sans exonération
                </option>
              </select>
            </label>
            <output className="block font-semibold my-2">{preview()}</output>
          </details>
          <details open={!!data.draft}>
            <summary>{changes.length} modification(s)</summary>
            {changes.map(([k, v]) => (
              <p key={k}>
                {v.section} · {v.label} · {data.current[k]} → {values[k]}
              </p>
            ))}
          </details>
          {(data.draft ? data.reviewer : data.owner) && (
            <fieldset className="space-y-2" disabled={busy}>
              <label>
                Motif de la décision
                <textarea
                  minLength={10}
                  maxLength={500}
                  className={field}
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
              {(data.draft ? ["approve", "reject"] : ["submit"]).map((a) => (
                <button
                  key={a}
                  disabled={
                    reason.trim().length < 10 ||
                    (a === "approve" && !data.enabled)
                  }
                  onClick={() => save(a)}
                  className="mr-2 bg-orange-700 text-white rounded-lg p-2 disabled:opacity-50"
                >
                  {
                    (
                      {
                        submit: "Soumettre au contrôle indépendant",
                        approve: "Approuver cette version",
                        reject: "Rejeter",
                      } as Record<string, string>
                    )[a]
                  }
                </button>
              ))}
            </fieldset>
          )}
          <details>
            <summary>Journal des dernières décisions</summary>
            {data.history.map((x) => (
              <p key={x.id} className="border-b py-2">
                {new Date(x.recorded_at).toLocaleString("fr-FR")} ·{" "}
                {x.actor.slice(0, 8)} ·{" "}
                {
                  (
                    {
                      approved: "Approuvé",
                      pending: "En attente",
                      rejected: "Rejeté",
                    } as Record<string, string>
                  )[x.status]
                }{" "}
                · {x.reason}
              </p>
            ))}
          </details>
        </>
      )}
    </main>
  );
}
