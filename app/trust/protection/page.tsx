"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
type Line = {
  item_id: string;
  mission?: string;
  quantity: number;
  net?: number;
  resolution_tx?: string;
  hold_tx?: string;
  due_at?: string;
  dispute?: string;
  confirmed_at?: string;
  protected_until?: string;
  order_items: { product_name: string };
  delivery_disputes?: { subject: string; status: string; created_at: string };
};
type Statement = {
  cashReceipts?: {
    delivery_id: string;
    gross: number;
    receipt: string;
    collected_at: string;
  }[];
  cash?: { gross: number; receipt: string; collected_at: string };
  business?: boolean;
  packing?: boolean;
  payments?: {
    reference: string;
    status: string;
    amount: number;
    created_at: string;
    payment_transactions: { status: string; id: string }[];
  }[];
  canPay?: boolean;
  lines: Line[];
  receipts?: {
    receipt: string;
    gross: number;
    commission: number;
    net: number;
    collected_at: string;
  }[];
  exposure?: { due: number; committed: number; ceiling: number | null };
  more?: boolean;
};
const btn =
  "font-semibold border rounded-lg px-3 py-2 text-sm hover:bg-orange-50 disabled:opacity-50";
async function call(body?: unknown) {
  const token = await getFreshAccessToken();
  if (!token) throw Error("Connectez-vous pour consulter votre relevé.");
  const res = await fetch("/api/trust/protection" + location.search, {
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.ok) throw Error(json.error);
  return json.data;
}
export default function Protection() {
  const [data, set] = useState<Statement>(),
    [order, setOrder] = useState(false),
    [error, say] = useState(""),
    [offset, page] = useState(0);
  const [busy, lock] = useState(false),
    [status, notice] = useState(""),
    [refresh, tick] = useState(0);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setOrder(!!p.get("order"));
    page(Number(p.get("offset") || 0));
    let active = true;
    call()
      .then((r) => {
        if (active) {
          set(r);
          say("");
        }
      })
      .catch((e) => {
        if (active) say(e.message);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  async function submit(
    form: HTMLFormElement,
    mission: string,
    action: string,
    items: string[],
  ) {
    const input = new FormData(form);
    const selected = action === "confirm" ? items : input.getAll("items");
    if (!selected.length) {
      say("Sélectionnez les articles contestés.");
      return;
    }
    if (
      !window.confirm(
        action === "confirm"
          ? "Confirmez-vous la conformité de tous les articles de ce colis ? La protection financière conserve son échéance. Vos garanties et droits légaux restent applicables."
          : "Ouvrir le dossier pour les seuls articles sélectionnés ?",
      )
    )
      return;
    lock(true);
    say("");
    notice("");
    try {
      const r = await call({
        items: selected,
        quantities: Object.fromEntries(
          selected.map((k) => [k, Number(input.get("qty-" + k))]),
        ),
        category: input.get("category"),
        reference: crypto.randomUUID(),
        mission,
        action,
        reason: input.get("reason"),
        confirmed: true,
      });
      notice(
        r.dispute
          ? (r.frozen
              ? "Dossier enregistré avec gel ciblé • "
              : "Dossier enregistré sans gel automatique • ") + r.dispute
          : "Conformité enregistrée.",
      );
      tick((n) => n + 1);
    } catch (e) {
      say(e instanceof Error ? e.message : "Connexion interrompue.");
    } finally {
      lock(false);
    }
  }
  return (
    <main className="max-w-2xl mx-auto p-5 space-y-4 text-gray-900">
      <Link href="/trust" className="text-orange-700">
        ← Centre de confiance
      </Link>
      <h1 className="font-bold text-2xl">
        {order
          ? "Protection de ma commande"
          : "Litiges vendeur et reçus de livraison"}
      </h1>
      <p>
        Pour un défaut découvert plus tard, un désaccord sur les espèces ou un
        colis non reçu,{" "}
        <Link href="/contact" className="underline text-orange-800">
          contacter l’assistance
        </Link>
        . Les garanties légales restent applicables.
      </p>
      {error && (
        <p role="alert" className="text-red-800">
          {error}{" "}
          <button className={btn} onClick={() => tick((n) => n + 1)}>
            Actualiser
          </button>
        </p>
      )}
      {status && (
        <p role="status" className="text-green-800">
          {status}
        </p>
      )}
      {!data && !error && <p>Chargement…</p>}
      {data && !data.cash && !data.lines.length && !data.receipts?.length && (
        <p>Aucune opération couverte par ce relevé.</p>
      )}
      {data?.business && (
        <Link className={btn} href="/trust/business">
          Justificatifs de ma boutique
        </Link>
      )}
      {data?.packing && (
        <Link href="/trust/packing" className={btn}>
          Préparer mes colis
        </Link>
      )}
      {data?.exposure && (
        <section className="border rounded-xl p-4 space-y-1">
          <h2 className="font-bold">Commissions à reverser</h2>
          <p>
            {data.exposure.due} FCFA dues · {data.exposure.committed} FCFA sur
            les missions acceptées
          </p>
          {data.exposure.ceiling != null && (
            <p>Plafond {data.exposure.ceiling} FCFA</p>
          )}
          <p>
            Ces espèces sont déjà entre vos mains. Elles ne s’ajoutent pas au
            solde numérique.
          </p>
        </section>
      )}
      {data?.exposure && data.exposure.due > 0 && (
        <section className="border rounded-xl p-4 text-sm">
          {data.canPay ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const amount = Number(
                  new FormData(e.currentTarget).get("amount"),
                );
                if (
                  !window.confirm(
                    "Demander le règlement de " +
                      amount +
                      " FCFA via Mobile Money ?",
                  )
                )
                  return;
                lock(true);
                say("");
                try {
                  const res = await call({
                    action: "commission",
                    amount,
                    confirmed: true,
                    key: crypto.randomUUID(),
                  });
                  notice(
                    "Demande " +
                      res.reference +
                      " enregistrée. Aucun paiement confirmé. Consultez le suivi avant toute autre demande.",
                  );
                  tick((n) => n + 1);
                } catch (err) {
                  say(
                    err instanceof Error ? err.message : "Demande interrompue.",
                  );
                } finally {
                  lock(false);
                }
              }}
            >
              <label>
                Montant à reverser en FCFA
                <input
                  className="p-2 rounded border block my-2"
                  type="number"
                  name="amount"
                  min={1}
                  max={data.exposure.due}
                  defaultValue={data.exposure.due}
                  required
                />
              </label>
              <button
                disabled={
                  busy || data.payments?.some((p) => p.status === "pending")
                }
                className={btn}
              >
                Demander un règlement Mobile Money
              </button>
            </form>
          ) : (
            <p>
              Règlement Mobile Money indisponible. Contactez l’assistance pour
              le suivi de vos commissions.
            </p>
          )}
          <p>La dette reste inscrite jusqu’à confirmation du règlement.</p>
        </section>
      )}
      {data?.payments?.map((p) => (
        <section className="border rounded-xl p-3 text-sm" key={p.reference}>
          <strong>
            {p.amount} FCFA ·{" "}
            {p.status === "succeeded"
              ? "Confirmé"
              : p.status === "pending"
                ? "En attente"
                : "Non réglé"}
          </strong>
          <p>
            {new Date(p.created_at).toLocaleDateString("fr-FR")} · {p.reference}
          </p>
          {p.payment_transactions
            ?.filter((t) => t.status === "succeeded")
            .map((t) => (
              <p key={t.id}>Justificatif {t.id}</p>
            ))}
        </section>
      ))}
      {data?.cashReceipts?.map((cash, index) => (
        <section key={cash.receipt} className="border rounded-xl p-3 text-sm">
          <strong>
            Colis {index + 1} · Espèces enregistrées · {cash.gross} FCFA
          </strong>
          <p>
            Reçu {cash.receipt} ·{" "}
            {new Date(cash.collected_at).toLocaleString("fr-FR")}
          </p>
          <Link className="underline" href="/contact">
            Signaler un écart de montant
          </Link>
        </section>
      ))}
      {data?.receipts?.map((r) => (
        <section className="border p-4 rounded-xl" key={r.receipt}>
          <strong>
            Reçu du {new Date(r.collected_at).toLocaleString("fr-FR")}
          </strong>
          <p>
            Espèces {r.gross} FCFA · Commission {r.commission} FCFA · Gain net{" "}
            {r.net} FCFA
          </p>
          <small>{r.receipt}</small>
        </section>
      ))}
      {data &&
        Array.from(new Set(data.lines.map((l) => l.mission))).map((m) => {
          const lines = data.lines.filter((l) => l.mission === m);
          const end = lines[0].protected_until;
          const eligible = order && m && end;
          const late = !!end && Date.parse(end) <= Date.now();
          return (
            <form
              key={m || "waiting"}
              className="border p-4 space-y-3 rounded-xl"
              onSubmit={(e) => e.preventDefault()}
            >
              {order && (
                <p>
                  {end
                    ? "Votre colis a été livré. Vérifiez que les articles reçus correspondent à votre commande et qu'ils sont en bon état."
                    : "Protection en attente de livraison."}
                </p>
              )}
              {end && (
                <p className="font-bold">
                  Fin de protection le {new Date(end).toLocaleString("fr-FR")} ·{" "}
                  {Math.max(
                    0,
                    Math.ceil((Date.parse(end) - Date.now()) / 60000),
                  )}{" "}
                  min restantes à l’ouverture
                </p>
              )}
              {late && (
                <p>
                  La protection interne est échue. Votre réclamation reste
                  possible sans gel automatique.
                </p>
              )}
              {lines.map((l) => (
                <div key={l.item_id}>
                  <label>
                    {eligible && !l.dispute && (
                      <input name="items" type="checkbox" value={l.item_id} />
                    )}{" "}
                    {l.quantity} × {l.order_items.product_name}
                  </label>
                  {eligible && !l.dispute && (
                    <label className="block text-sm">
                      Quantité concernée{" "}
                      <input
                        type="number"
                        className="border rounded w-20 p-1"
                        min={1}
                        max={l.quantity}
                        defaultValue={1}
                        name={"qty-" + l.item_id}
                      />
                    </label>
                  )}
                  {l.confirmed_at && <p>Conformité confirmée</p>}
                  {l.dispute && (
                    <p>
                      {l.net != null && (
                        <strong>
                          {l.resolution_tx
                            ? "Gel traité"
                            : l.hold_tx
                              ? l.net + " FCFA sous litige"
                              : "Sans gel automatique"}{" "}
                          · {l.delivery_disputes?.status} ·{" "}
                          {l.delivery_disputes?.subject} ·{" "}
                          {new Date(
                            l.delivery_disputes!.created_at,
                          ).toLocaleDateString("fr-FR")}{" "}
                          ·{" "}
                        </strong>
                      )}
                      Dossier {l.dispute.slice(0, 8)} ·{" "}
                      <Link
                        className="underline"
                        href={"/trust/mediation?id=" + l.dispute}
                      >
                        Consulter la médiation
                      </Link>
                    </p>
                  )}
                </div>
              ))}
              {eligible && lines.some((l) => !l.dispute) && (
                <fieldset disabled={busy} className="space-y-2">
                  <label className="block">
                    Motif
                    <select
                      name="category"
                      className="block w-full p-2 rounded border"
                    >
                      <option value="not_as_described">
                        Produit non conforme
                      </option>
                      <option value="damaged">Produit endommagé</option>
                      <option value="not_delivered">Article manquant</option>
                      <option value="wrong_amount">Montant incorrect</option>
                      <option value="late">Retard</option>
                      <option value="driver_conduct">
                        Conduite du livreur
                      </option>
                      <option value="other">Autre</option>
                    </select>
                  </label>
                  <textarea
                    className="w-full rounded-lg p-2 border"
                    maxLength={250}
                    name="reason"
                    placeholder="Décrivez le problème pour les articles cochés, sans donnée privée."
                  />
                  <button
                    type="button"
                    className={btn}
                    onClick={(e) =>
                      submit(e.currentTarget.form!, m!, "claim", [])
                    }
                  >
                    Signaler un problème
                  </button>{" "}
                  {!late && !lines.some((l) => l.dispute || l.confirmed_at) && (
                    <button
                      type="button"
                      className={btn}
                      onClick={(e) =>
                        submit(
                          e.currentTarget.form!,
                          m!,
                          "confirm",
                          lines.map((l) => l.item_id),
                        )
                      }
                    >
                      Tout est conforme
                    </button>
                  )}
                </fieldset>
              )}
            </form>
          );
        })}
      {offset > 0 && (
        <a className={btn} href={"?offset=" + (offset - 20)}>
          Précédent
        </a>
      )}
      {data?.more && (
        <a className={btn} href={"?offset=" + (offset + 20)}>
          Suivant
        </a>
      )}
    </main>
  );
}
