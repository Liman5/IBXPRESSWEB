"use client";
import {
  progressLabels,
  nextStep,
  type Execution,
} from "@/app/lib/trust/execution";
import { useEffect, useState, type FormEvent } from "react";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
import { uuidPattern } from "@/app/lib/trust/legal";
const outcomes: Record<string, string> = {
  return: "Retour",
  replace: "Remplacement",
  refund: "Remboursement",
  release: "Libération vendeur",
  warning: "Avertissement",
  restriction: "Restriction",
  suspend: "Suspension",
  exclude: "Exclusion",
};
const states: Record<string, string> = {
  proposed: "En attente de validation",
  approved: "Approuvée",
  rejected: "Rejetée",
  appealed: "Contestée",
  upheld: "Maintenue",
  overturned: "Annulée",
  driver: "Livreur",
  buyer: "Client",
  seller: "Vendeur",
  order: "Commande",
  delivery: "Livraison",
  dispute: "Litige",
};
type FileRef = { id: string; created_at: string };
type Review = {
  preservation?: {
    complaint: string;
    reason: string;
    state: string;
    created_at: string;
  }[];
  dispute: {
    subject: string;
    status: string;
    trust_stage?: string;
    response_due?: string;
    resolution?: string;
  };
  canSupervise: boolean;
  mission: { id: string; status: string };
  order: {
    id: string;
    payment_status: string;
    total_amount: number;
    currency: string;
  };
  lines: {
    item_id: string;
    gross: number;
    hold_tx?: string;
    resolution_tx?: string;
    net: number;
    quantity: number;
    order_items: { product_name: string };
  }[];
  participants: { user_id: string; role: string }[];
  proofs: FileRef[];
  bindings: {
    object_type: string;
    version_id: string;
    trust_versions: { title: string; version: number };
  }[];
  history: { event_type: string; created_at: string }[];
  codes: { purpose: string; consumed_at: string }[];
  decisions: {
    id: string;
    state: string;
    subject_user?: string;
    item_id?: string;
    outcome: string;
    restoreOriginal: boolean;
    canExecute: boolean;
    trust_execution?: Execution;
    appeal_by?: string;
    amount?: number;
    evidence: string;
    article: number;
    rule: string;
    reason: string;
    duration_days?: number;
    recovery?: string;
    review_reason?: string;
    trust_appeals?: { reason: string };
    canApprove: boolean;
    canReview: boolean;
  }[];
};
const field = "block border rounded-lg px-3 py-2 w-full mt-1 bg-white";
const card = "rounded-xl border p-4 space-y-3 bg-white";
const button =
  "rounded-lg bg-orange-700 px-4 py-2 text-white font-semibold disabled:opacity-50";
const date = (v: string) => new Date(v).toLocaleString("fr-FR");
async function request(
  id: string,
  payload?: Record<string, unknown>,
  proof = false,
) {
  const token = await getFreshAccessToken();
  if (!token) throw Error("Connexion requise.");
  const res = await fetch(
    "/api/trust/" + (proof ? "mediation" : "review") + "?id=" + id,
    {
      method: payload ? "POST" : "GET",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: payload ? JSON.stringify(payload) : undefined,
    },
  );
  const result = await res.json();
  if (!result.ok) throw Error(result.error);
  return result.data;
}
const stages: Record<string, string> = {
  open: "Nouveau",
  review: "En examen",
  mediation: "En médiation",
  answer: "Attente de réponse",
  evidence: "Attente de pièces",
  escalate: "Transféré au responsable",
  risk: "Signaler une suspicion de fraude au responsable",
  resolve: "Résolu",
  reject: "Rejet motivé",
  close: "Clôturé",
  reopen: "Réouvert",
};
export default function ReviewPage() {
  const [id, setId] = useState(""),
    [data, setData] = useState<Review>(),
    [notice, say] = useState(""),
    [busy, lock] = useState(false);
  const [choice, choose] = useState("return"),
    [refresh, reload] = useState(0);
  const [moneyItem, setMoneyItem] = useState("");
  const [moneyAmount, setMoneyAmount] = useState("");
  useEffect(() => {
    const val = new URLSearchParams(location.search).get("id");
    if (val && uuidPattern.test(val)) setId(val);
    else say("Dossier invalide.");
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    request(id)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) {
          say(e.message);
          setData(undefined);
        }
      });
    return () => {
      active = false;
    };
  }, [id, refresh]);
  async function submit(e: FormEvent<HTMLFormElement>, decision?: string) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const values = Object.fromEntries(
      new FormData(form, (e.nativeEvent as SubmitEvent).submitter),
    );
    lock(true);
    say("");
    try {
      const deadline = values.deadline
        ? new Date(String(values.deadline)).toISOString()
        : undefined;
      const result = await request(id, {
        ...values,
        deadline,
        id: decision,
        confirm: values.confirm === "on",
      });
      if (values.action === "preserve" && result?.pieces) {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(result, null, 2)], {
            type: "application/json",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "inventaire-" + id + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      form.reset();
      if (!decision) {
        choose("return");
        setMoneyItem("");
        setMoneyAmount("");
      }
      say("Enregistré dans le dossier.");
      reload((n) => n + 1);
    } catch (err) {
      say(err instanceof Error ? err.message : "Enregistrement impossible.");
    } finally {
      lock(false);
    }
  }
  async function view(evidence: string) {
    try {
      const result = await request(id, { action: "view", id: evidence }, true);
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch {
      say("Pièce inaccessible. Vérifiez votre accès au dossier.");
    }
  }
  const money = choice === "release" || choice === "refund";
  const isRefund = choice === "refund";
  const heldLines = data?.lines.filter((line) => line.hold_tx && !line.resolution_tx) ?? [];
  const selectedLine = heldLines.find((line) => line.item_id === moneyItem);
  const refundLimit = isRefund ? selectedLine?.gross : undefined;
  const enteredAmount = Number(moneyAmount);
  const validRefund =
    refundLimit !== undefined &&
    Number.isSafeInteger(enteredAmount) &&
    enteredAmount > 0 &&
    enteredAmount <= refundLimit;
  const discipline = ["warning", "restriction", "suspend", "exclude"].includes(
    choice,
  );
  const confirm = (
    <>
      <label className="block">
        Motif communicable à la partie concernée
        <textarea
          name="reason"
          required
          minLength={10}
          maxLength={1500}
          className={field}
        />
      </label>
      <label className="block">
        <input type="checkbox" required name="confirm" /> J’ai vérifié les
        pièces, les montants éventuels et le règlement applicable.
      </label>
    </>
  );
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5 text-sm text-gray-900">
      <a
        className="text-orange-800 underline"
        href={"/trust/mediation?id=" + id}
      >
        Retour aux échanges et aux notes
      </a>
      <h1 className="font-bold text-2xl">Instruction du dossier</h1>
      <p className="bg-orange-50 rounded-lg p-3">
        L’exécution nécessite une décision contrôlée et l’expiration du délai de
        recours. Les règlements sont vérifiés sur justificatif.
      </p>
      {notice && (
        <p
          role="status"
          className="sticky top-2 border rounded-lg bg-white p-3 shadow"
        >
          {notice}
        </p>
      )}
      {!data && !notice && <p>Chargement…</p>}
      {data && (
        <>
          <section className={card}>
            <h2 className="text-lg font-bold break-words">
              {data.dispute.subject}
            </h2>
            <p>
              Commande {data.order.id} · {data.order.total_amount}{" "}
              {data.order.currency} · {data.order.payment_status}
            </p>
            <p>
              Mission {data.mission.id} · {data.mission.status}
            </p>
            {data.codes.map((c) => (
              <p key={c.purpose}>
                {c.purpose === "pickup" ? "Collecte" : "Remise"} vérifiée le{" "}
                {date(c.consumed_at)}
              </p>
            ))}
            <p>
              Participants ·{" "}
              {data.participants.map((p) => states[p.role]).join(", ")}
            </p>
            <details>
              <summary>Derniers événements de livraison</summary>
              {data.history.map((h, i) => (
                <p key={i}>
                  {date(h.created_at)} · {h.event_type}
                </p>
              ))}
            </details>
            <h3 className="font-bold">Articles sous litige</h3>
            {!data.lines.length && (
              <p>Aucun droit financier réservé à ce dossier.</p>
            )}
            {data.lines.map((l) => (
              <div key={l.item_id}>
                {l.quantity} × {l.order_items.product_name} · Brut {l.gross}{" "}
                FCFA ·{" "}
                {l.hold_tx && !l.resolution_tx
                  ? "Net réservé " + l.net + " FCFA"
                  : "Sans gel en cours"}
              </div>
            ))}
          </section>
          <details className={card}>
            <summary className="cursor-pointer font-semibold">
              Dossier ·{" "}
              {stages[data.dispute.trust_stage || data.dispute.status] ||
                states[data.dispute.status]}
            </summary>
            {data.dispute.response_due && (
              <p>Réponse attendue avant le {date(data.dispute.response_due)}</p>
            )}
            <p>{data.dispute.resolution}</p>
            <form onSubmit={(e) => submit(e)} className="space-y-3">
              <input type="hidden" name="action" value="stage" />
              <input
                type="hidden"
                name="before"
                value={data.dispute.trust_stage || data.dispute.status}
              />
              <label>
                Nouvelle étape
                <select name="stage" className={field} defaultValue="" required>
                  <option value="">Choisir une étape</option>
                  {(data.dispute.status === "closed"
                    ? ["reopen"]
                    : ["resolved", "rejected"].includes(data.dispute.status)
                      ? ["close", "reopen"]
                      : [
                          "review",
                          "mediation",
                          "answer",
                          "evidence",
                          "escalate",
                          "risk",
                          "resolve",
                          "reject",
                        ]
                  )
                    .filter(
                      (k) =>
                        data.canSupervise ||
                        !["resolve", "reject", "close", "reopen"].includes(k),
                    )
                    .map((k) => (
                      <option key={k} value={k}>
                        {stages[k]}
                      </option>
                    ))}
                </select>
              </label>
              {confirm}
              <button
                className="bg-orange-700 text-white p-2 rounded-lg"
                disabled={busy}
              >
                Enregistrer l’étape
              </button>
            </form>
          </details>
          {data.preservation && (
            <details className={card}>
              <summary>Conservation et demandes officielles</summary>
              <p>
                L’inventaire contient les empreintes des pièces. Conservez-le
                dans l’espace autorisé. Aucune transmission automatique.
              </p>
              {data.preservation.map((r) => (
                <p key={r.complaint}>
                  {r.complaint} ·{" "}
                  {
                    (
                      {
                        requested: "À examiner",
                        approved: "Autorisée",
                        refused: "Refusée",
                        exported: "Inventaire généré",
                        released: "Conservation levée",
                      } as Record<string, string>
                    )[r.state]
                  }{" "}
                  · {r.reason}
                </p>
              ))}
              <form className="space-y-3" onSubmit={(e) => submit(e)}>
                <input name="action" type="hidden" value="preserve" />
                <label>
                  Référence de plainte
                  <input
                    name="reference"
                    className={field}
                    required
                    maxLength={80}
                  />
                </label>
                <label>
                  Pièce à préserver
                  <select className={field} name="piece">
                    <option value="">Dossier existant</option>
                    {data.proofs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {date(p.created_at)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Opération
                  <select
                    name="operation"
                    className={field}
                    required
                    defaultValue=""
                  >
                    <option value="">Choisir</option>
                    <option value="request">Ouvrir une demande</option>
                    <option value="approve">Autoriser l’inventaire</option>
                    <option value="refuse">Refuser</option>
                    <option value="export">
                      Télécharger l’inventaire autorisé
                    </option>
                    <option value="release">Lever la conservation</option>
                  </select>
                </label>
                {confirm}
                <button className={button} disabled={busy}>
                  Consigner et exécuter
                </button>
              </form>
            </details>
          )}
          <h2 className="font-bold text-lg">Décisions et recours</h2>
          {!data.decisions.length && <p>Aucune décision visible.</p>}
          {data.decisions.map((d) => (
            <section key={d.id} className={card}>
              <h3 className="font-bold">
                {outcomes[d.outcome]}{" "}
                {d.amount ? (d.outcome === "refund" ? "net : " : "") + d.amount + " FCFA" : ""} ·{" "}
                {states[d.state]}
              </h3>
              <p>
                {data.participants.find((p) => p.user_id === d.subject_user)
                  ? states[
                      data.participants.find(
                        (p) => p.user_id === d.subject_user,
                      )!.role
                    ]
                  : data.lines.find((l) => l.item_id === d.item_id)?.order_items
                      .product_name}{" "}
                {d.duration_days ? d.duration_days + " jours" : ""} {d.recovery}
              </p>
              <p className="break-words">{d.reason}</p>
              <a
                className="underline"
                href={"/trust?id=" + d.rule + "#article-" + d.article}
                target="_blank"
                rel="noreferrer"
              >
                Article {d.article}
              </a>
              <button
                type="button"
                className="ml-4 underline"
                onClick={() => view(d.evidence)}
              >
                Consulter la pièce citée
              </button>
              {d.trust_appeals && <p>Recours · {d.trust_appeals.reason}</p>}
              {d.review_reason && <p>Réexamen · {d.review_reason}</p>}
              {d.appeal_by && (
                <p>
                  Recours jusqu’au{" "}
                  {new Date(d.appeal_by).toLocaleString("fr-FR")}
                </p>
              )}
              {d.trust_execution && (
                <p>
                  {progressLabels[d.trust_execution.status]}{" "}
                  {d.trust_execution.due_at &&
                    " · Échéance le " +
                      new Date(d.trust_execution.due_at).toLocaleString(
                        "fr-FR",
                      )}
                </p>
              )}
              {d.canExecute &&
                d.trust_execution &&
                nextStep(d.trust_execution) && (
                  <form className="space-y-2" onSubmit={(e) => submit(e, d.id)}>
                    <input type="hidden" name="action" value="execute" />
                    <input
                      type="hidden"
                      name="revision"
                      value={d.trust_execution.revision}
                    />

                    {["return", "replace"].includes(d.outcome) &&
                      ["requested", "in_transit"].includes(
                        d.trust_execution.status,
                      ) && (
                        <>
                          <label>
                            Preuve de transport consultée
                            <select
                              required
                              name="transportProof"
                              className={field}
                              defaultValue=""
                            >
                              <option value="">Sélectionner la pièce</option>
                              {data.proofs.map((p) => (
                                <option value={p.id} key={p.id}>
                                  {date(p.created_at)}
                                </option>
                              ))}
                            </select>
                          </label>
                          {d.trust_execution.status === "requested" ? (
                            <>
                              <p>
                                L’adresse de collecte initiale sert au retour.
                                Le remplacement conserve l’adresse de remise
                                initiale. Vérifiez-les avant de consigner le
                                transport.
                              </p>
                              <input
                                required
                                className={field}
                                name="tracking"
                                placeholder="Référence de suivi"
                                minLength={5}
                                maxLength={100}
                              />
                              <input
                                required
                                className={field}
                                type="number"
                                min={1}
                                name="quantity"
                                placeholder="Quantité concernée"
                              />
                              <label>
                                Transport
                                <select
                                  required
                                  name="carrier"
                                  className={field}
                                >
                                  <option value="network">
                                    Réseau IBXpress
                                  </option>
                                  <option value="seller">Boutique</option>
                                  <option value="external">Externe</option>
                                </select>
                              </label>
                              <label>
                                Frais à la charge de
                                <select name="payer" className={field} required>
                                  <option value="seller">Boutique</option>
                                  <option value="carrier">Transporteur</option>
                                  <option value="platform">Plateforme</option>
                                </select>
                              </label>
                            </>
                          ) : (
                            <>
                              <label>
                                Code du destinataire
                                <input
                                  className={field}
                                  name="handover"
                                  required
                                  pattern="[A-Fa-f0-9]{12}"
                                  maxLength={12}
                                  autoComplete="off"
                                />
                              </label>
                              <label>
                                État du produit
                                <select
                                  name="condition"
                                  required
                                  className={field}
                                >
                                  <option value="intact">Intact</option>
                                  <option value="damaged">Endommagé</option>
                                  <option value="incomplete">Incomplet</option>
                                </select>
                              </label>
                            </>
                          )}
                        </>
                      )}
                    {confirm}
                    <button
                      disabled={busy}
                      name="step"
                      value={nextStep(d.trust_execution)![0]}
                      className="rounded-lg bg-orange-700 text-white px-3 py-2"
                    >
                      {nextStep(d.trust_execution)![1]}
                    </button>
                    {d.restoreOriginal &&
                      d.trust_execution.status === "reserved" && (
                        <button
                          name="step"
                          value="restore_original"
                          disabled={busy}
                          className={button}
                        >
                          Restituer {d.amount} FCFA au portefeuille débité
                        </button>
                      )}
                  </form>
                )}
              {(d.canApprove || d.canReview) && (
                <form onSubmit={(e) => submit(e, d.id)} className="space-y-2">
                  <label>
                    Décision
                    <select
                      name="action"
                      required
                      defaultValue=""
                      className={field}
                    >
                      <option value="">Choisir</option>
                      {d.canApprove ? (
                        <>
                          <option value="approve">
                            Approuver la proposition
                          </option>
                          <option value="reject">Rejeter la proposition</option>
                        </>
                      ) : (
                        <>
                          <option value="uphold">Maintenir la décision</option>
                          <option value="overturn">Annuler la décision</option>
                        </>
                      )}
                    </select>
                  </label>
                  {d.canApprove && (
                    <label className="block">
                      Fin du délai de recours si approbation, heure locale
                      <input
                        name="deadline"
                        type="datetime-local"
                        className={field}
                      />
                    </label>
                  )}
                  {confirm}
                  <button className={button} disabled={busy}>
                    Consigner la décision
                  </button>
                </form>
              )}
            </section>
          ))}
          <form onSubmit={(e) => submit(e)} className={card}>
            <h2 className="text-lg font-bold">Proposer une résolution</h2>
            <input type="hidden" name="action" value="propose" />
            <label className="block">
              Proposition
              <select
                name="outcome"
                value={choice}
                onChange={(e) => {
                  choose(e.target.value);
                  setMoneyItem("");
                  setMoneyAmount("");
                }}
                className={field}
              >
                {Object.entries(outcomes).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {["return", "replace"].includes(choice) && (
              <label>
                Article à transporter
                <select name="item" required className={field} defaultValue="">
                  <option value="">Sélectionner</option>
                  {data.lines.map((l) => (
                    <option value={l.item_id} key={l.item_id}>
                      {l.order_items.product_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {money && (
              <>
                <label className="block">
                  Article
                  <select
                    name="item"
                    required
                    className={field}
                    value={moneyItem}
                    onChange={(e) => {
                      setMoneyItem(e.target.value);
                      setMoneyAmount("");
                    }}
                  >
                    <option value="">Sélectionner un article gelé</option>
                    {heldLines.map((l) => (
                        <option value={l.item_id} key={l.item_id}>
                          {l.order_items.product_name} · plafond{" "}
                          {choice === "refund" ? l.gross : l.net} FCFA
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block">
                  {isRefund ? "Montant net à rembourser en FCFA" : "Montant proposé en FCFA"}
                  <input
                    name="amount"
                    type="number"
                    required
                    min={1}
                    step={1}
                    max={refundLimit}
                    value={moneyAmount}
                    onChange={(e) => setMoneyAmount(e.target.value)}
                    className={field}
                  />
                </label>
                {isRefund && refundLimit !== undefined && (
                  <div role="status" className="rounded-lg border bg-gray-50 p-3">
                    <p>Maximum remboursable pour cet article : {refundLimit} FCFA.</p>
                    {validRefund && (
                      <p className="font-semibold">
                        Net proposé au client : {enteredAmount} FCFA.
                      </p>
                    )}
                    <p>Cette proposition ne déclenche aucun remboursement.</p>
                  </div>
                )}
              </>
            )}
            {discipline && (
              <label className="block">
                Compte concerné
                <select
                  name="subject"
                  required
                  className={field}
                  defaultValue=""
                >
                  <option value="">Sélectionner</option>
                  {data.participants.map((p) => (
                    <option key={p.user_id} value={p.user_id}>
                      {states[p.role]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {["restriction", "suspend"].includes(choice) && (
              <>
                <label className="block">
                  Durée en jours
                  <input
                    name="days"
                    type="number"
                    required
                    min={1}
                    max={365}
                    className={field}
                  />
                </label>
                <label className="block">
                  Conditions de rétablissement
                  <textarea
                    name="recovery"
                    minLength={6}
                    maxLength={1000}
                    required
                    className={field}
                  />
                </label>
              </>
            )}
            <label className="block">
              Pièce examinée
              <select
                className={field}
                name="evidence"
                required
                defaultValue=""
              >
                <option value="">Choisir dans les échanges</option>
                {data.proofs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {date(p.created_at)} · {p.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Règlement applicable
              <select className={field} name="rule" required defaultValue="">
                <option value="">Sélectionner une version liée</option>
                {data.bindings
                  .filter(
                    (b) =>
                      b.object_type !== "dispute" ||
                      ["return", "replace"].includes(choice),
                  )
                  .map((b) => (
                    <option
                      key={b.object_type + b.version_id}
                      value={b.version_id}
                    >
                      {states[b.object_type]} · {b.trust_versions.title} v
                      {b.trust_versions.version}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              N° d’article
              <input
                name="article"
                type="number"
                min={1}
                required
                className={field}
              />
            </label>
            {confirm}
            <button className={button} disabled={busy || (isRefund && !validRefund)}>
              Soumettre à validation indépendante
            </button>
          </form>
        </>
      )}
    </main>
  );
}
