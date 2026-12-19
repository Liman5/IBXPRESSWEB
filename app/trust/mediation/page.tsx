"use client";
import { progressLabels } from "@/app/lib/trust/execution";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
import { subscribeToConversation } from "@/app/lib/chat/realtime";
import {
  MESSAGE_PAGE_SIZE,
  CONVERSATION_PAGE_SIZE,
} from "@/app/lib/chat/pagination";

type Entry = {
  own?: boolean;
  id: string;
  metadata?: { role: string; action: string; evidence?: string };
  created_at: string;
  body: string;
  reason?: string;
  author?: string;
  dispute_id?: string;
  role?: string;
  joined_at?: string;
};
type Data = {
  handoverEnabled?: boolean;
  handover?: string;
  instruction?: boolean;
  caseInfo?: {
    trust_stage?: string;
    status: string;
    response_due?: string;
    resolution?: string;
  };
  decisions?: {
    id: string;
    outcome: string;
    decided_at?: string;
    trust_execution?: { status: string; due_at: string | null; fee: number };
    reason: string;
    review_reason?: string;
    amount?: number;
    recovery?: string;
    duration_days?: number;
    state: string;
    appeal_by: string;
    rule: string;
    article: number;
  }[];
  items?: Entry[];
  thread?: string;
  role?: string;
  canStart?: boolean;
  more?: boolean;
  url?: string;
  notificationPending?: boolean;
};
const labels: Record<string, string> = {
  warning: "Avertissement",
  restriction: "Restriction",
  suspend: "Suspension",
  exclude: "Exclusion",
  refund: "Remboursement",
  release: "Libération vendeur",
  replace: "Remplacement",
  return: "Retour",
  approved: "Décision approuvée",
  appealed: "Recours enregistré",
  upheld: "Décision maintenue",
  overturned: "Décision annulée",
  mediator: "Médiateur IBXpress",
  driver: "Livreur",
  buyer: "Client",
  seller: "Vendeur",
};
const btn =
  "inline-flex px-3 py-2 text-sm rounded-lg bg-white border hover:border-orange-500 disabled:opacity-50";
async function request(
  params: URLSearchParams,
  payload?: FormData | Record<string, unknown>,
) {
  const token = await getFreshAccessToken();
  if (!token) throw new Error("Connectez-vous pour consulter les dossiers.");
  const form = payload instanceof FormData;
  const res = await fetch("/api/trust/mediation?" + params, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(!form ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? payload : payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  const result = await res.json();
  if (!result.ok) throw new Error(result.error);
  return result.data as Data;
}
export default function Mediation() {
  const [id, setId] = useState<string>();
  const [notes, setNotes] = useState(false),
    [offset, setOffset] = useState(0),
    [refresh, tick] = useState(0);
  const [error, say] = useState(""),
    [data, setData] = useState<Data>(),
    [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(""),
    [internal, setInternal] = useState(""),
    [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(
    () => setId(new URLSearchParams(location.search).get("id") || ""),
    [],
  );
  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    const p = new URLSearchParams({ id, offset: String(offset) });
    if (notes) p.set("notes", "1");
    request(p)
      .then((d) => {
        if (current) {
          say("");
          setData(d);
        }
      })
      .catch((e) => {
        if (current) {
          say(e.message);
          setData(undefined);
        }
      });
    return () => {
      current = false;
    };
  }, [id, notes, offset, refresh]);
  useEffect(() => {
    if (!data?.thread || notes || offset) return;
    const sub = subscribeToConversation(data.thread, {
      onMessagesChanged: () => tick((x) => x + 1),
    });
    return () => sub.close();
  }, [data?.thread, notes, offset]);
  async function send(action: string, entry?: Entry, file?: File) {
    if (busy || !id) return;
    setBusy(true);
    say("");
    setNotice("");
    try {
      const form = new FormData();
      if (file) form.set("file", file);
      const res = await request(
        new URLSearchParams({ id }),
        file
          ? form
          : {
              action,
              confirm: action === "share",
              id: action === "appeal" ? entry?.id : entry?.metadata?.evidence,
              body: action === "note" ? internal : message,
              reason:
                action === "revoke"
                  ? window.prompt(
                      "Motif interne du retrait de l’accès du livreur",
                    )
                  : action === "note"
                    ? reason
                    : action === "appeal"
                      ? entry?.reason
                      : undefined,
            },
      );
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (action === "share")
        setNotice("Pièce présentée au médiateur actuellement affecté.");
      if (res.notificationPending)
        setNotice("Enregistré. Notification à vérifier.");
      if (action === "appeal")
        setNotice("Votre contestation a été enregistrée pour réexamen.");
      if (action === "note") {
        setInternal("");
        setReason("");
      }
      if (["message", "request"].includes(action)) setMessage("");
      setOffset(0);
      tick((v) => v + 1);
    } catch (e) {
      say(e instanceof Error ? e.message : "Envoi interrompu.");
    } finally {
      setBusy(false);
    }
  }
  const step = id ? MESSAGE_PAGE_SIZE : CONVERSATION_PAGE_SIZE;
  const staff = data?.role === "mediator";
  return (
    <main className="max-w-3xl mx-auto p-5 space-y-4 text-gray-900">
      <nav className="text-sm text-orange-700 flex gap-4">
        <a href="/trust/mediation">Mes médiations</a>
        <Link href="/trust">Règlements</Link>
        <Link href="/contact">Assistance</Link>
      </nav>
      <h1 className="font-bold text-2xl">
        {id ? "Dossier " + id.slice(0, 8) : "Mes médiations"}
      </h1>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {notice && <p>{notice}</p>}
      {!error && !data && <p>Chargement…</p>}
      <div className="flex flex-wrap gap-2">
        <button className={btn} onClick={() => tick((x) => x + 1)}>
          Actualiser
        </button>
        {data?.canStart && (
          <button className={btn} disabled={busy} onClick={() => send("start")}>
            Prendre en charge la médiation
          </button>
        )}
        {staff && (
          <>
            <button
              className={btn}
              disabled={busy}
              onClick={() => {
                setNotes(!notes);
                setData(undefined);
                setOffset(0);
              }}
            >
              {notes ? "Retour aux échanges" : "Notes internes"}
            </button>
            {!notes && (
              <>
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => send("revoke")}
                >
                  Retirer l’accès du livreur
                </button>
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => send("driver")}
                >
                  Ajouter le livreur au dossier
                </button>
              </>
            )}
          </>
        )}
      </div>
      {data?.instruction && id && !notes && (
        <a className={btn} href={"/admin/trust/review?id=" + id}>
          Instruire le dossier
        </a>
      )}
      {data?.caseInfo && (
        <p className="rounded-lg bg-orange-50 p-3">
          {
            (
              {
                open: "Nouveau",
                review: "En examen",
                mediation: "En médiation",
                answer: "Attente de réponse",
                evidence: "Attente de pièces",
                escalate: "Transféré au responsable",
                resolve: "Résolu",
                reject: "Rejet motivé",
                close: "Clôturé",
                reopen: "Réouvert",
                closed: "Clôturé",
                resolved: "Résolu",
                rejected: "Rejeté",
                investigating: "En examen",
                awaiting_info: "Attente de réponse",
              } as Record<string, string>
            )[data.caseInfo.trust_stage || data.caseInfo.status]
          }
          {data.caseInfo.response_due &&
            " · Réponse avant le " +
              new Date(data.caseInfo.response_due).toLocaleString("fr-FR")}{" "}
          {data.caseInfo.resolution}
        </p>
      )}
      {data?.decisions?.map((d) => (
        <section
          key={d.id}
          className="p-4 border border-orange-300 rounded-xl space-y-2"
        >
          <h2 className="font-bold">
            {labels[d.outcome]}{" "}
            {d.amount ? d.amount.toLocaleString("fr-FR") + " FCFA" : ""} ·{" "}
            {labels[d.state]}
          </h2>
          <p className="whitespace-pre-wrap break-words">{d.reason}</p>
          {id &&
            data.handoverEnabled &&
            d.trust_execution?.status === "in_transit" &&
            ((d.outcome === "return" && data.role === "seller") ||
              (d.outcome === "replace" && data.role === "buyer")) && (
              <button
                className={btn}
                disabled={busy}
                onClick={async () => {
                  if (
                    !confirm(
                      "Avez-vous le colis en main ? Tout code précédent sera invalidé.",
                    )
                  )
                    return;
                  setBusy(true);
                  try {
                    const res = await request(new URLSearchParams({ id }), {
                      action: "handover",
                      id: d.id,
                    });
                    if (res.handover)
                      alert(
                        "Code de réception valable 10 minutes · " +
                          res.handover +
                          "\nCommuniquez-le uniquement lors de la remise physique. Ne le publiez pas dans le chat.",
                      );
                  } catch {
                    say("Réception indisponible. Actualisez le dossier.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Obtenir mon code de réception
              </button>
            )}
          {d.outcome === "refund" && d.trust_execution && d.amount && (
            <p>
              Décision du{" "}
              {d.decided_at &&
                new Date(d.decided_at).toLocaleDateString("fr-FR")}{" "}
              · Brut {d.amount} FCFA · Frais {d.trust_execution.fee} FCFA · Net{" "}
              {d.amount - d.trust_execution.fee} FCFA · Moyen d’origine
            </p>
          )}
          {d.review_reason && <p>Motif du réexamen · {d.review_reason}</p>}
          {d.duration_days && (
            <p>
              Durée de {d.duration_days} jours. {d.recovery}
            </p>
          )}
          <a
            className="underline text-orange-800"
            href={"/trust?id=" + d.rule + "#article-" + d.article}
          >
            Consulter l’article {d.article} applicable
          </a>
          <p className="text-sm">
            {d.trust_execution
              ? progressLabels[d.trust_execution.status]
              : "Décision enregistrée"}{" "}
            {d.trust_execution?.due_at &&
              " · Échéance le " +
                new Date(d.trust_execution.due_at).toLocaleString("fr-FR")}
          </p>
          {!staff && d.state === "approved" && (
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                const reason = String(
                  new FormData(ev.currentTarget).get("reason") ?? "",
                );
                void send("appeal", {
                  id: d.id,
                  reason,
                  created_at: "",
                  body: "",
                });
              }}
            >
              <label>
                Motif de contestation avant le{" "}
                {new Date(d.appeal_by).toLocaleString("fr-FR")}
                <textarea
                  name="reason"
                  required
                  minLength={5}
                  maxLength={1500}
                  className="block p-2 my-2 border w-full rounded"
                />
              </label>
              <button
                className={btn}
                disabled={busy || Date.parse(d.appeal_by) <= Date.now()}
              >
                Demander un réexamen
              </button>
            </form>
          )}
        </section>
      ))}
      {notes && (
        <h2 className="text-amber-900 font-bold">
          Notes privées réservées aux médiateurs du dossier
        </h2>
      )}
      {data?.items?.length === 0 && (
        <p>{notes ? "Aucune note interne." : "Aucune médiation à afficher."}</p>
      )}
      {data?.items?.map((e) =>
        e.dispute_id ? (
          <a
            key={e.dispute_id}
            className="block border rounded-lg p-4"
            href={"?id=" + e.dispute_id}
          >
            <strong>Dossier {e.dispute_id.slice(0, 8)}</strong> ·{" "}
            {labels[e.role!]} ·{" "}
            {new Date(e.joined_at!).toLocaleDateString("fr-FR")}
          </a>
        ) : (
          <section
            key={e.id}
            className={
              "p-3 rounded-xl border " + (notes ? "bg-amber-50" : "bg-gray-50")
            }
          >
            <div className="text-xs text-gray-600">
              {e.metadata ? (
                <strong className="text-orange-800">
                  {labels[e.metadata.role]}{" "}
                  {e.metadata.action === "request" ? "· Demande de preuve" : ""}
                </strong>
              ) : (
                e.author
              )}{" "}
              · {new Date(e.created_at).toLocaleString("fr-FR")}
            </div>
            {notes && <strong>{e.reason}</strong>}
            <p className="whitespace-pre-wrap break-words mt-1">{e.body}</p>
            {e.metadata?.evidence && e.own && !staff && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Autoriser le nouveau médiateur affecté à consulter cette pièce antérieure ?",
                    )
                  )
                    void send("share", e);
                }}
              >
                Présenter au nouveau médiateur
              </button>
            )}
            {e.metadata?.evidence && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => send("view", e)}
              >
                Consulter la pièce
              </button>
            )}
          </section>
        ),
      )}
      {offset > 0 && (
        <button className={btn} onClick={() => setOffset(offset - step)}>
          Page précédente
        </button>
      )}
      {data?.more && (
        <button className={btn} onClick={() => setOffset(offset + step)}>
          Voir la suite
        </button>
      )}
      {data?.thread && (
        <fieldset className="space-y-2" disabled={busy}>
          {notes ? (
            <>
              <input
                className="border p-3 w-full rounded-lg"
                placeholder="Motif de la note privée"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <textarea
                className="border border-amber-500 p-3 w-full rounded-lg"
                value={internal}
                onChange={(e) => setInternal(e.target.value)}
                placeholder="Note interne"
                maxLength={4000}
              />
              <button className={btn} onClick={() => send("note")}>
                Enregistrer la note privée
              </button>
            </>
          ) : (
            <>
              <label htmlFor="message" className="text-sm">
                Tous les participants pourront lire ce message. Ne transmettez
                aucun code ou document d’identité.
              </label>
              <textarea
                className="border p-3 w-full rounded-lg"
                id="message"
                placeholder="Votre message"
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  className={btn + " !bg-orange-600 text-white"}
                  onClick={() => send("message")}
                >
                  Envoyer
                </button>
                {staff && (
                  <button className={btn} onClick={() => send("request")}>
                    Demander une preuve
                  </button>
                )}
              </div>
              <label className="block text-sm">
                Joindre une image, un PDF simple ou une vidéo MP4 aux échanges,
                4 Mo maximum. Masquez les données inutiles.
                <input
                  className="block py-2 max-w-full"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (
                      file &&
                      window.confirm(
                        "Partager cette pièce avec les participants du dossier ?",
                      )
                    )
                      void send("evidence", undefined, file);
                    e.target.value = "";
                  }}
                />
              </label>
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}
