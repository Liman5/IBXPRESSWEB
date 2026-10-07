"use client";

import { useEffect, useState } from "react";

import { describeIncompleteAddress, formatDeliveryAddress } from "../../lib/addresses/deliveryAddress";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/AuthContext";

/**
 * Choix de l'adresse de livraison, AVANT paiement.
 *
 * Deux possibilités, jamais zéro : une adresse déjà enregistrée, ou une adresse
 * saisie à l'instant (elle est alors enregistrée pour les commandes suivantes).
 *
 * Les adresses viennent de `public.addresses` via la session du client (RLS
 * `addresses_own`) : personne ne voit l'adresse d'un autre. Une adresse
 * enregistrée mais INCOMPLÈTE est signalée et ne peut pas être choisie — c'est
 * exactement ce qui bloquait les expéditions.
 */

const EMPTY_NEW = { street: "", city: "", country: "TG", contactName: "", contactPhone: "" };

export default function DeliveryAddressPicker({ value, onChange, disabled = false }) {
  const { user } = useAuth() || {};
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState("saved");

  useEffect(() => {
    const userId = user?.uid ?? user?.id ?? null;
    if (!userId || !supabase) {
      setLoading(false);
      return undefined;
    }

    let active = true;

    void (async () => {
      const { data } = await supabase
        .from("addresses")
        .select("id, label, street, city, country, contact_name, contact_phone, is_default")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false });

      if (!active) return;

      const rows = data ?? [];
      setAddresses(rows);
      setLoading(false);

      // La première adresse COMPLÈTE est proposée d'office : le client n'a
      // qu'à confirmer, et le paiement ne peut pas partir sans adresse.
      const usable = rows.find((row) => describeIncompleteAddress(row) === null);
      if (!value?.addressId && usable) onChange({ addressId: usable.id });
      else if (rows.length === 0) setMode("new");
    })();

    return () => {
      active = false;
    };
    // `value` et `onChange` ne doivent pas relancer la lecture des adresses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, user?.id]);

  const usable = addresses.filter((row) => describeIncompleteAddress(row) === null);
  const incomplete = addresses.filter((row) => describeIncompleteAddress(row) !== null);
  const draft = value?.address ?? EMPTY_NEW;

  function updateDraft(patch) {
    onChange({ address: { ...draft, ...patch } });
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] font-bold text-gray-600 uppercase">Adresse de livraison</p>

      {loading && <p className="text-[11px] text-gray-400">Chargement de vos adresses…</p>}

      {!loading && usable.length > 0 && (
        <div className="space-y-1">
          {usable.map((address) => (
            <label
              key={address.id}
              className={`flex items-start gap-2 border rounded-xl px-2.5 py-2 cursor-pointer text-[11px] ${
                value?.addressId === address.id ? "border-orange-400 bg-orange-50" : "border-gray-200"
              }`}
            >
              <input
                type="radio"
                name="delivery-address"
                checked={value?.addressId === address.id}
                onChange={() => onChange({ addressId: address.id })}
                disabled={disabled}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block font-bold text-gray-800">{address.label ?? "Adresse"}</span>
                <span className="block text-gray-600">{formatDeliveryAddress(address)}</span>
                <span className="block text-gray-500">
                  {address.contact_name ?? "—"} · {address.contact_phone ?? "numéro manquant"}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}

      {incomplete.length > 0 && (
        <div className="text-[10px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-2.5 py-2 space-y-0.5">
          {incomplete.map((address) => (
            <p key={address.id}>
              « {address.label ?? "Adresse"} » inutilisable : {describeIncompleteAddress(address)}
            </p>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setMode("new");
            onChange({ address: draft });
          }}
          disabled={disabled}
          className={`text-[11px] font-bold px-3 py-1.5 rounded-lg ${
            mode === "new" ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
          }`}
        >
          Nouvelle adresse
        </button>
        {usable.length > 0 && mode === "new" && (
          <button
            type="button"
            onClick={() => {
              setMode("saved");
              onChange({ addressId: usable[0].id });
            }}
            disabled={disabled}
            className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200"
          >
            Choisir une adresse enregistrée
          </button>
        )}
      </div>

      {mode === "new" && (
        <div className="space-y-2 border border-gray-200 rounded-xl p-2.5">
          <input
            value={draft.street}
            onChange={(event) => updateDraft({ street: event.target.value })}
            placeholder="Adresse (rue, quartier)"
            disabled={disabled}
            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <div className="flex gap-2">
            <input
              value={draft.city}
              onChange={(event) => updateDraft({ city: event.target.value })}
              placeholder="Ville"
              disabled={disabled}
              className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              value={draft.country}
              onChange={(event) =>
                updateDraft({ country: event.target.value.toUpperCase().slice(0, 2) })
              }
              placeholder="Pays"
              disabled={disabled}
              className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-xs uppercase focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <input
            value={draft.contactName}
            onChange={(event) => updateDraft({ contactName: event.target.value })}
            placeholder="Nom du destinataire"
            disabled={disabled}
            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <input
            value={draft.contactPhone}
            onChange={(event) => updateDraft({ contactPhone: event.target.value })}
            placeholder="Téléphone du destinataire"
            disabled={disabled}
            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
          <p className="text-[10px] text-gray-400">
            Le livreur appellera ce numéro : il est obligatoire pour livrer.
          </p>
        </div>
      )}
    </div>
  );
}
