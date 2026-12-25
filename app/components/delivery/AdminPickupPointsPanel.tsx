"use client";

import {notifyAdminResult} from "../admin/AdminSaveFeedback";
/**
 * IBXpress – Livraison : points relais (administration, §32).
 *
 * Les points relais sont publics en lecture (adresse de retrait). Seul
 * l'administration les crée et les modifie ; aucun point n'est inventé par
 * défaut — c'est à IBXpress de renseigner son réseau réel.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { PickupPointsResponse, PickupPointRecord } from "../../lib/delivery/apiTypes";

const EMPTY = {
  code: "",
  name: "",
  address: "",
  city: "",
  lat: "",
  lng: "",
  phone: "",
  capacity: "",
  status: "active",
  hours: "",
};

/** "lundi=08:00-18:00; samedi=09:00-13:00" → { lundi: "08:00-18:00", … } */
function parseHours(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  raw
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .forEach((part) => {
      const [day, value] = part.split("=");
      if (day && value) result[day.trim()] = value.trim();
    });
  return result;
}

export default function AdminPickupPointsPanel() {
  const [points, setPoints] = useState<PickupPointRecord[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<PickupPointsResponse>(
      "/api/delivery/admin/pickup-points",
    );
    if (result.ok) setPoints(result.data.points);
    else setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<{ point: PickupPointRecord }>(
        "/api/delivery/admin/pickup-points",
        {
          method: "POST",
          body: JSON.stringify({
            code: form.code,
            name: form.name,
            address: form.address,
            city: form.city,
            lat: form.lat === "" ? null : Number(form.lat),
            lng: form.lng === "" ? null : Number(form.lng),
            phone: form.phone,
            capacity: form.capacity === "" ? null : Number(form.capacity),
            status: form.status,
            openingHours: parseHours(form.hours),
          }),
        },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo("Point relais enregistré.");notifyAdminResult("Point relais enregistré.");
      setForm({ ...EMPTY });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <h2 className="text-sm font-bold text-gray-900 mb-1">Points relais</h2>
      <p className="text-xs text-gray-500 mb-4">
        IBXpress doit renseigner son réseau réel : un point relais n&apos;est jamais créé
        automatiquement. Un point « fermé » ou « suspendu » ne peut plus recevoir d&apos;expédition.
      </p>

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
          {error}
        </p>
      )}
      {info && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2 mb-3">
          {info}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
        {[
          ["code", "Code (ex : lome-be)"],
          ["name", "Nom du point"],
          ["address", "Adresse"],
          ["city", "Ville"],
          ["lat", "Latitude"],
          ["lng", "Longitude"],
          ["phone", "Téléphone"],
          ["capacity", "Capacité (colis)"],
        ].map(([field, placeholder]) => (
          <input
            key={field}
            value={form[field as keyof typeof form]}
            onChange={(event) => setForm({ ...form, [field]: event.target.value })}
            placeholder={placeholder}
            className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
        ))}
        <input
          value={form.hours}
          onChange={(event) => setForm({ ...form, hours: event.target.value })}
          placeholder="Horaires : lundi=08:00-18:00; samedi=09:00-13:00"
          className="border border-gray-200 rounded-lg px-3 py-2 text-xs sm:col-span-2"
        />
        <select
          value={form.status}
          onChange={(event) => setForm({ ...form, status: event.target.value })}
          className="border border-gray-200 rounded-lg px-3 py-2 text-xs"
        >
          <option value="active">Ouvert</option>
          <option value="suspended">Suspendu</option>
          <option value="closed">Fermé</option>
        </select>
        <button
          type="button"
          disabled={busy || form.code.length < 3 || form.name.length < 3 || form.address.length < 5}
          onClick={save}
          className="text-xs font-bold px-4 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : "Enregistrer ce point"}
        </button>
      </div>

      {loading && <p className="text-sm text-gray-500">Chargement…</p>}

      {!loading && points.length === 0 && (
        <p className="text-sm text-gray-500">Aucun point relais enregistré.</p>
      )}

      <div className="flex flex-col gap-2">
        {points.map((point) => (
          <div
            key={point.code}
            className="border border-gray-100 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-900">
                {point.name}
                <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                  {point.status}
                </span>
                <span className="ml-2 text-[10px] text-gray-500">{point.code}</span>
              </p>
              <p className="text-[11px] text-gray-500">
                {point.address}
                {point.city ? `, ${point.city}` : ""}
                {point.capacity !== null ? ` · capacité ${point.capacity}` : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setForm({
                  code: point.code,
                  name: point.name,
                  address: point.address,
                  city: point.city ?? "",
                  lat: point.lat === null ? "" : String(point.lat),
                  lng: point.lng === null ? "" : String(point.lng),
                  phone: point.phone ?? "",
                  capacity: point.capacity === null ? "" : String(point.capacity),
                  status: point.status,
                  hours: Object.entries(point.openingHours ?? {})
                    .map(([day, value]) => `${day}=${String(value)}`)
                    .join("; "),
                })
              }
              className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Modifier
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
