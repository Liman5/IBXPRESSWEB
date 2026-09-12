"use client";

/**
 * IBXpress – Livraison : incidents et litiges (administration, §23 à §26).
 * Aucune responsabilité automatique : l'attribution exige une décision écrite.
 */

import { useCallback, useEffect, useState } from "react";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { AdminCasesResponse } from "../../lib/delivery/apiTypes";

const PARTIES = ["unknown", "seller", "buyer", "driver", "platform"];

export default function AdminCasesPanel() {
  const [data, setData] = useState<AdminCasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [parties, setParties] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<AdminCasesResponse>("/api/delivery/admin/cases");
    if (result.ok) setData(result.data);
    else setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(key: string, payload: Record<string, unknown>) {
    setBusy(key);
    setError("");
    setInfo("");
    try {
      const result = await deliveryApiFetch<Record<string, unknown>>(
        "/api/delivery/admin/cases",
        { method: "POST", body: JSON.stringify(payload) },
      );

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo("Décision enregistrée.");
      await load();
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
        Chargement des dossiers…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
      {info && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
          {info}
        </p>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-3">
          Incidents ({data?.incidents.length ?? 0})
        </h2>
        {data && data.incidents.length === 0 && (
          <p className="text-sm text-gray-500">Aucun incident enregistré.</p>
        )}
        <div className="flex flex-col gap-3">
          {data?.incidents.map((incident) => (
            <div key={incident.id} className="border border-gray-100 rounded-xl px-4 py-3">
              <p className="text-xs font-bold text-gray-900">
                {incident.incidentTypeLabel} · {incident.status} · responsable :{" "}
                {incident.responsibleParty}
              </p>
              <p className="text-[11px] text-gray-600 mt-1">{incident.description ?? ""}</p>
              {incident.status !== "resolved" && (
                <div className="mt-2 flex flex-col sm:flex-row gap-2">
                  <input
                    value={notes[incident.id] ?? ""}
                    onChange={(event) =>
                      setNotes((current) => ({ ...current, [incident.id]: event.target.value }))
                    }
                    placeholder="Décision écrite (obligatoire si responsabilité désignée)"
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
                  />
                  <select
                    value={parties[incident.id] ?? "unknown"}
                    onChange={(event) =>
                      setParties((current) => ({ ...current, [incident.id]: event.target.value }))
                    }
                    className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
                  >
                    {PARTIES.map((party) => (
                      <option key={party} value={party}>
                        {party}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy === incident.id}
                    onClick={() =>
                      act(incident.id, {
                        action: "resolve_incident",
                        incidentId: incident.id,
                        resolution: notes[incident.id] ?? "",
                        responsibleParty: parties[incident.id] ?? "unknown",
                        evidence:
                          Object.keys(incident.evidence ?? {}).length > 0
                            ? incident.evidence
                            : undefined,
                      })
                    }
                    className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50"
                  >
                    Résoudre
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
