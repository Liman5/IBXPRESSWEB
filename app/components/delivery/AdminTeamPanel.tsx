"use client";

import {notifyAdminResult} from "../admin/AdminSaveFeedback";
/**
 * IBXpress – Administration : équipe d'administration (§30, §33).
 *
 * Nomme, modifie et révoque les administrateurs. Les garde-fous sont appliqués
 * côté serveur (jamais soi-même, jamais le dernier propriétaire, niveau
 * supérieur interdit) ; l'interface ne fait que les annoncer.
 */

import { useCallback, useEffect, useState } from "react";
import { TRUST_PERMISSIONS } from "../../lib/delivery/adminPolicy";

import { deliveryApiFetch, formatApiDetails } from "../../lib/delivery/clientApi";
import type { AdminTeamResponse, AdminRecordPayload } from "../../lib/delivery/apiTypes";

const LEVEL_LABELS: Record<string, string> = {
  owner: "Propriétaire",
  admin: "Administrateur",
  operations: "Opérations",
  support: "Support",
  finance: "Finance",
};

const ACTION_LABELS: Record<string, string> = {
  admin_granted: "Nomination",
  admin_updated: "Modification",
  admin_revoked: "Révocation",
};

export default function AdminTeamPanel() {
  const [data, setData] = useState<AdminTeamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [email, setEmail] = useState("");
  const [level, setLevel] = useState("support");
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<AdminTeamResponse>("/api/admin/team");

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
      const result = await deliveryApiFetch<{ admin: AdminRecordPayload }>("/api/admin/team", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!result.ok) {
        setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
        return;
      }
      setInfo("Décision enregistrée et journalisée.");notifyAdminResult("Décision enregistrée et journalisée.");
      setEmail("");
      await load();
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
        Chargement de l&apos;équipe d&apos;administration…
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
        <h2 className="text-sm font-bold text-gray-900 mb-1">Nommer un administrateur</h2>
        <p className="text-xs text-gray-500 mb-3">
          La personne doit déjà avoir un compte IBXpress (sinon, demandez-lui de s&apos;inscrire
          d&apos;abord). Les règles sont strictes : impossible de nommer au-dessus de son propre
          niveau, et le dernier propriétaire ne peut jamais être révoqué.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="E-mail du compte à nommer"
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <select
            value={level}
            onChange={(event) => setLevel(event.target.value)}
            className="border border-gray-200 rounded-lg px-2 py-2 text-xs"
          >
            {(data?.levels ?? []).map((entry) => (
              <option key={entry.value} value={entry.value}>
                {LEVEL_LABELS[entry.value] ?? entry.value}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy === "grant" || email.trim().length < 5}
            onClick={() => act("grant", { action: "grant", email, level })}
            className="shrink-0 text-xs font-bold px-4 py-2 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy === "grant" ? "Nomination…" : "Nommer"}
          </button>
        </div>

        <p className="text-[11px] text-gray-400 mt-2">
          Votre accès : <strong>{data?.me.level}</strong> (
          {(data?.me.permissions ?? []).join(", ") || "aucune permission"}).
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-3">
          Administrateurs ({data?.admins.length ?? 0}) · propriétaires actifs :{" "}
          {data?.activeOwners ?? 0}
        </h2>

        <div className="flex flex-col gap-3">
          {(data?.admins ?? []).map((admin) => (
            <div key={admin.id} className="border border-gray-100 rounded-xl px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900">
                    {admin.fullName ?? admin.email}
                    <span
                      className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        admin.isActive
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-200 text-gray-600"
                      }`}
                    >
                      {admin.isActive ? "actif" : "révoqué"}
                    </span>
                    <span className="ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                      {LEVEL_LABELS[admin.level] ?? admin.level}
                    </span>
                  </p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {admin.email} · {admin.effectivePermissions.length} permission(s)
                    {admin.notes ? ` · ${admin.notes}` : ""}
                  </p>
                  {data?.me.level === "owner" && data.me.userId !== admin.userId && admin.isActive && admin.level !== "owner" && (
                    <details className="mt-2 text-xs text-gray-800">
                      <summary className="cursor-pointer font-semibold text-orange-800">Habilitations du centre de confiance</summary>
                      <form key={admin.permissions.join(",")} className="mt-3 grid gap-2" onSubmit={event=>{
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        const permissions = [...admin.permissions.filter(p => !p.startsWith("trust.")), ...form.getAll("permission")];
                        void act(admin.userId, {action:"update", userId:admin.userId, permissions, notes:form.get("reason")});
                      }}>
                        {Object.entries(TRUST_PERMISSIONS).map(([value,label])=>(
                          <label key={value} className="flex items-center gap-2">
                            <input name="permission" type="checkbox" value={value} defaultChecked={admin.permissions.includes(value)}/>
                            {label}
                          </label>
                        ))}
                        <label>Motif de la modification
                          <input className="block mt-1 w-full rounded border px-2 py-2" name="reason" required minLength={5} maxLength={500}/>
                        </label>
                        <button className="rounded bg-orange-700 px-3 py-2 text-white disabled:opacity-50" disabled={!!busy}>Enregistrer les habilitations</button>
                      </form>
                    </details>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={admin.level}
                    disabled={busy === admin.userId || !admin.isActive}
                    onChange={(event) =>
                      act(admin.userId, {
                        action: "update",
                        userId: admin.userId,
                        level: event.target.value,
                        notes: notes[admin.userId],
                      })
                    }
                    className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] disabled:opacity-50"
                  >
                    {(data?.levels ?? []).map((entry) => (
                      <option key={entry.value} value={entry.value}>
                        {LEVEL_LABELS[entry.value] ?? entry.value}
                      </option>
                    ))}
                  </select>

                  <input
                    value={notes[admin.userId] ?? ""}
                    onChange={(event) =>
                      setNotes((current) => ({ ...current, [admin.userId]: event.target.value }))
                    }
                    placeholder="Motif"
                    className="w-40 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]"
                  />

                  <button
                    type="button"
                    disabled={busy === admin.userId || !admin.isActive}
                    onClick={() =>
                      act(admin.userId, {
                        action: "revoke",
                        userId: admin.userId,
                        reason: notes[admin.userId] ?? "Accès retiré",
                      })
                    }
                    className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    Révoquer
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-1">Journal d&apos;audit</h2>
        <p className="text-xs text-gray-500 mb-3">
          Toute nomination, modification ou révocation est enregistrée et ne peut pas être
          modifiée (journal immuable).
        </p>

        {(data?.audit ?? []).length === 0 && (
          <p className="text-sm text-gray-500">Aucune décision enregistrée pour le moment.</p>
        )}

        <div className="flex flex-col gap-1">
          {(data?.audit ?? []).map((entry) => (
            <p key={entry.id} className="text-[11px] text-gray-600">
              {new Date(entry.createdAt).toLocaleString("fr-FR")} ·{" "}
              {ACTION_LABELS[entry.action] ?? entry.action} · {entry.actorEmail ?? "—"} →{" "}
              {entry.targetEmail ?? "—"}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
