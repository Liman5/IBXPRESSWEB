"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration IBX AI : CRÉDITS ET OUTILS.
 *
 * Deux sections dans un seul panneau :
 *   1. Crédits : soldes par personne, attribution manuelle, historique ;
 *   2. Outils : coût en crédits, activation, approbation obligatoire.
 *
 * Toutes les opérations passent par `/api/admin/ibx-ai/**` (session + permission
 * vérifiées côté serveur). Masquer un bouton ici ne protège rien.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

async function authHeaders(json = false) {
  const token = await getAccessToken();
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${token ?? ""}`,
  };
}

const KIND_LABELS = { read: "Lecture", draft: "Brouillon", write: "Écriture" };

export default function AdminIbxAiEnginePanel() {
  const [users, setUsers] = useState([]);
  const [matches, setMatches] = useState([]);
  const [tools, setTools] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const [search, setSearch] = useState("");
  const [target, setTarget] = useState(null);
  const [credits, setCredits] = useState("100");
  const [origin, setOrigin] = useState("admin");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [creditsRes, toolsRes] = await Promise.all([
        fetch("/api/admin/ibx-ai/credits", { headers: await authHeaders(), cache: "no-store" }),
        fetch("/api/admin/ibx-ai/tools", { headers: await authHeaders(), cache: "no-store" }),
      ]);

      const creditsPayload = await creditsRes.json().catch(() => null);
      const toolsPayload = await toolsRes.json().catch(() => null);

      if (!creditsRes.ok || !creditsPayload?.ok) {
        throw new Error(creditsPayload?.error || "Crédits illisibles.");
      }
      if (!toolsRes.ok || !toolsPayload?.ok) {
        throw new Error(toolsPayload?.error || "Outils illisibles.");
      }

      setUsers(creditsPayload.data?.users ?? []);
      setTools(toolsPayload.data?.tools ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lecture impossible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function searchAccounts() {
    setError("");
    try {
      const response = await fetch(
        `/api/admin/ibx-ai/credits?search=${encodeURIComponent(search.trim())}`,
        { headers: await authHeaders(), cache: "no-store" },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Recherche impossible.");
      setMatches(payload.data?.accountMatches ?? []);
      if ((payload.data?.accountMatches ?? []).length === 0) {
        setNotice("Aucun compte ne correspond à cette recherche.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Recherche impossible.");
    }
  }

  async function grant() {
    if (!target) {
      setError("Choisissez d'abord un compte.");
      return;
    }
    setBusy("grant");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/ibx-ai/credits", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({
          action: "grant",
          userId: target.id,
          credits: Number(credits),
          origin,
          note: note.trim() || null,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Attribution refusée.");
      setNotice(payload.data?.message ?? "Crédits attribués.");notifyAdminResult(payload.data?.message ?? "Crédits attribués.");
      setTarget(null);
      setMatches([]);
      setSearch("");
      setNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Attribution refusée.");
    } finally {
      setBusy("");
    }
  }

  async function updateTool(tool, patch) {
    setBusy(`tool:${tool.name}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/ibx-ai/tools", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({ name: tool.name, ...patch }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Mise à jour refusée.");
      setNotice(`${tool.label} mis à jour.`);notifyAdminResult(`${tool.label} mis à jour.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mise à jour refusée.");
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-6 text-sm text-gray-400">
        Chargement des crédits IBX AI…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {error ? (
        <p className="rounded-xl border border-red-100 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-xl border border-green-100 bg-green-50 px-4 py-2 text-xs font-semibold text-green-700">
          {notice}
        </p>
      ) : null}

      {/* ── CRÉDITS : attribution ───────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="mb-1 flex items-center gap-2">
          <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
            toll
          </span>
          <h3 className="text-sm font-bold text-gray-900">Crédits IBX AI</h3>
        </div>
        <p className="mb-3 text-[11px] leading-4 text-gray-400">
          Les crédits sont une unité de consommation, <strong>jamais de l&apos;argent</strong> :
          aucune écriture n&apos;est faite dans le portefeuille IBXpress.
        </p>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Compte</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="e-mail ou nom"
              className="w-52 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            />
          </label>
          <button
            type="button"
            onClick={searchAccounts}
            disabled={search.trim().length < 2}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-[11px] font-bold text-gray-700 disabled:opacity-40"
          >
            Rechercher
          </button>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Crédits</span>
            <input
              type="number"
              min="1"
              max="100000"
              value={credits}
              onChange={(event) => setCredits(event.target.value)}
              className="w-24 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
              aria-label="Nombre de crédits"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Origine</span>
            <select
              value={origin}
              onChange={(event) => setOrigin(event.target.value)}
              className="w-32 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            >
              <option value="admin">Administration</option>
              <option value="bonus">Bonus</option>
              <option value="promo">Promotion</option>
              <option value="purchase">Achat</option>
            </select>
          </label>

          <label className="flex flex-1 flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Motif (facultatif)
            </span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="ex. geste commercial"
              className="w-full min-w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            />
          </label>

          <button
            type="button"
            onClick={grant}
            disabled={!target || busy === "grant"}
            className="rounded-lg bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
          >
            {busy === "grant" ? "…" : "Créditer"}
          </button>
        </div>

        {matches.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1">
            {matches.map((account) => (
              <li key={account.id}>
                <button
                  type="button"
                  onClick={() => setTarget(account)}
                  className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11px] ${
                    target?.id === account.id
                      ? "border-orange-300 bg-orange-50 text-orange-800"
                      : "border-gray-100 text-gray-600"
                  }`}
                >
                  <span className="font-semibold">{account.email ?? account.id}</span>
                  <span className="text-[10px] text-gray-400">{account.fullName ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="mt-2 text-[10px] text-gray-400">
          Compte sélectionné : {target ? (target.email ?? target.id) : "aucun"}
        </p>
      </div>


      {/* ── CRÉDITS : soldes par personne ───────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <h3 className="mb-2 text-sm font-bold text-gray-900">Soldes par personne</h3>
        {users.length === 0 ? (
          <p className="text-[11px] text-gray-400">Aucun crédit attribué pour le moment.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-gray-100 text-left text-gray-400">
                  <th className="py-2 pr-2 font-bold">Compte</th>
                  <th className="py-2 pr-2 font-bold">Attribués</th>
                  <th className="py-2 pr-2 font-bold">Consommés</th>
                  <th className="py-2 pr-2 font-bold">Disponibles</th>
                  <th className="py-2 font-bold">Lots actifs</th>
                </tr>
              </thead>
              <tbody>
                {users.map((row) => (
                  <tr key={row.userId} className="border-b border-gray-50">
                    <td className="py-2 pr-2 font-semibold text-gray-700">
                      {row.email ?? row.userId}
                    </td>
                    <td className="py-2 pr-2 text-gray-600">{row.grantedTotal}</td>
                    <td className="py-2 pr-2 text-gray-600">{row.consumedTotal}</td>
                    <td className="py-2 pr-2 font-extrabold text-orange-600">{row.availableTotal}</td>
                    <td className="py-2 text-gray-500">{row.activeGrants}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>


      {/* ── OUTILS ET COÛTS ─────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="mb-1 flex items-center gap-2">
          <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
            construction
          </span>
          <h3 className="text-sm font-bold text-gray-900">Outils et coûts en crédits</h3>
        </div>
        <p className="mb-3 text-[11px] leading-4 text-gray-400">
          Le coût est facturé en crédits IBX AI. « Approbation » signifie que l&apos;action ne
          s&apos;exécute jamais sans confirmation humaine.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-gray-100 text-left text-gray-400">
                <th className="py-2 pr-2 font-bold">Outil</th>
                <th className="py-2 pr-2 font-bold">Type</th>
                <th className="py-2 pr-2 font-bold">Coût</th>
                <th className="py-2 pr-2 font-bold">Approbation</th>
                <th className="py-2 pr-2 font-bold">État</th>
                <th className="py-2 font-bold">Plan min.</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.name} className="border-b border-gray-50 align-middle">
                  <td className="py-2 pr-2">
                    <p className="font-semibold text-gray-700">{tool.label}</p>
                    <p className="font-mono text-[9.5px] text-gray-400">{tool.name}</p>
                  </td>
                  <td className="py-2 pr-2 text-gray-500">{KIND_LABELS[tool.kind] ?? tool.kind}</td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      defaultValue={tool.credits}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value) && value !== tool.credits) {
                          void updateTool(tool, { credits: value });
                        }
                      }}
                      className="w-16 rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
                      aria-label={`Coût de ${tool.label}`}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <button
                      type="button"
                      onClick={() => void updateTool(tool, { requiresApproval: !tool.requiresApproval })}
                      disabled={busy === `tool:${tool.name}`}
                      className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                        tool.requiresApproval
                          ? "bg-orange-100 text-orange-700"
                          : "bg-gray-100 text-gray-500"
                      }`}
                    >
                      {tool.requiresApproval ? "Obligatoire" : "Aucune"}
                    </button>
                  </td>
                  <td className="py-2 pr-2">
                    <button
                      type="button"
                      onClick={() => void updateTool(tool, { isEnabled: !tool.isEnabled })}
                      disabled={busy === `tool:${tool.name}`}
                      className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                        tool.isEnabled ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"
                      }`}
                    >
                      {tool.isEnabled ? "Actif" : "Coupé"}
                    </button>
                  </td>
                  <td className="py-2 text-[10px] text-gray-500">{tool.minPlanCode ?? "tous"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-3 text-[10px] text-gray-400">
          {tools.length} outil(s). Un outil coupé n&apos;est plus proposé au modèle ni exécutable.
        </p>
      </div>
    </div>
  );
}

