"use client";
import { useEffect, useState } from "react";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
type Parcel = {
  id: string;
  goods?: string;
  order: string;
  items: {
    id: string;
    product_name: string;
    quantity: number;
    packed: number;
  }[];
};
async function send(offset: number, body?: unknown) {
  const token = await getFreshAccessToken();
  if (!token) throw Error("Connexion requise.");
  const r = await fetch("/api/trust/packing?offset=" + offset, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const j = await r.json();
  if (!j.ok) throw Error(j.error);
  return j.data;
}
export default function Packing() {
  const [offset, page] = useState(0),
    [data, set] = useState<{ parcels: Parcel[]; more: boolean }>(),
    [notice, say] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    let active = true;
    set(undefined);
    say("");
    send(offset)
      .then((r) => {
        if (active) set(r);
      })
      .catch(() => {
        if (active)
          say(
            "Chargement impossible. Vérifiez votre connexion et votre compte vendeur.",
          );
      });
    return () => {
      active = false;
    };
  }, [offset]);
  return (
    <main className="mx-auto max-w-xl p-5 space-y-4 text-sm">
      <a href="/trust/protection" className="text-orange-800 underline">
        Mon relevé
      </a>
      <h1 className="font-bold text-xl">Préparer mes colis</h1>
      <p>
        Avant le paiement, répartissez chaque article entre les colis de sa
        commande. Indiquez zéro pour les articles absents du colis.
      </p>
      <p role="status">
        {notice ||
          (!data
            ? "Chargement…"
            : !data.parcels.length
              ? "Aucun colis à préparer."
              : "")}
      </p>
      {data?.parcels.map((p) => (
        <form
          className="rounded-xl p-4 space-y-3 border"
          key={p.id}
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const items = p.items
              .map((i) => ({ id: i.id, qty: Number(f.get(i.id)) }))
              .filter((i) => i.qty > 0);
            lock(true);
            try {
              await send(offset, {
                mission: p.id,
                items,
                goods: f.get("goods"),
              });
              say("Colis " + p.id.slice(0, 8) + " enregistré.");
            } catch (err) {
              say(
                err instanceof Error
                  ? err.message
                  : "Enregistrement impossible.",
              );
            } finally {
              lock(false);
            }
          }}
        >
          <h2 className="font-bold">
            Commande {p.order.slice(0, 8)} · Colis {p.id.slice(0, 8)}
          </h2>
          <label className="block">
            Nature de la marchandise
            <select
              className="block border rounded-lg p-2 w-full mt-1"
              name="goods"
              required
              defaultValue={p.goods ?? ""}
            >
              <option value="">Choisir la catégorie du colis</option>
              <option value="standard">Ordinaire</option>
              <option value="fragile">Fragile</option>
              <option value="perishable">Périssable</option>
              <option value="regulated">Réglementée</option>
            </select>
          </label>
          {p.items.map((i) => (
            <label
              key={i.id}
              className="flex justify-between items-center gap-2"
            >
              {i.product_name} · {i.quantity} commandé(s)
              <input
                className="w-16 border p-2 rounded"
                name={i.id}
                type="number"
                min={0}
                max={i.quantity}
                defaultValue={i.packed}
                required
              />
            </label>
          ))}
          <button
            className="bg-orange-700 text-white px-3 py-2 rounded-lg"
            disabled={busy}
          >
            Enregistrer le colis
          </button>
        </form>
      ))}
      {offset > 0 && (
        <button disabled={busy} onClick={() => page(offset - 10)}>
          Précédent
        </button>
      )}{" "}
      {data?.more && (
        <button disabled={busy} onClick={() => page(offset + 10)}>
          Suivant
        </button>
      )}
    </main>
  );
}
