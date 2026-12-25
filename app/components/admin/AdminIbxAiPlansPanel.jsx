"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration IBX AI : plans et abonnements (phase 1).
 *
 * Ce panneau n'écrit QUE du catalogue et des droits : aucun paiement, aucun
 * crédit, aucun appel IA. Toutes les opérations passent par
 * `/api/admin/ibx-ai/**`, qui vérifie la session ET la permission
 * (`ai.view` en lecture, `ai.settings` pour les plans, `ai.manage` pour les
 * abonnements). Masquer un bouton ici ne protège rien : la décision est serveur.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

const STATUS_LABELS = {
  active: "Actif",
  past_due: "Échéance dépassée",
  cancelled: "Résilié",
  expired: "Expiré",
  paused: "Suspendu",
};

function formatXof(value) {
  if (value === null || value === undefined) return "—";
  if (value === 0) return "Gratuit";
  return `${Number(value).toLocaleString("fr-FR")} FCFA`;
}

function formatDate(value) {
  if (!value) return "sans échéance";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

async function authHeaders() {
  const token = await getAccessToken();
  return { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` };
}

export default function AdminIbxAiPlansPanel() {
  const [plans, setPlans] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState("");

  /* Attribution de plan */
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState([]);
  const [target, setTarget] = useState(null);
  const [planCode, setPlanCode] = useState("");
  const [periodDays, setPeriodDays] = useState("30");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const headers = await authHeaders();
      const [plansRes, subsRes] = await Promise.all([
        fetch("/api/admin/ibx-ai/plans", { headers, cache: "no-store" }),
        fetch("/api/admin/ibx-ai/subscriptions?limit=100", { headers, cache: "no-store" }),
      ]);

      const plansPayload = await plansRes.json().catch(() => null);
      const subsPayload = await subsRes.json().catch(() => null);

      if (!plansRes.ok || !plansPayload?.ok) {
        throw new Error(plansPayload?.error || "Lecture des plans impossible.");
      }
      if (!subsRes.ok || !subsPayload?.ok) {
        throw new Error(subsPayload?.error || "Lecture des abonnements impossible.");
      }

      setPlans(plansPayload.data?.plans ?? []);
      setSubscriptions(subsPayload.data?.subscriptions ?? []);
      setDrafts({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lecture impossible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(url, body) {
    setError("");
    setNotice("");
    try {
      const headers = await authHeaders();
      const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Opération refusée.");
      }
      setNotice(payload.data?.message || "Enregistré.");notifyAdminResult(payload.data?.message || "Enregistré.");
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Opération refusée.");
      return false;
    }
  }

  function editPlan(planId, field, value) {
    setDrafts((current) => ({
      ...current,
      [planId]: { ...(current[planId] ?? {}), [field]: value },
    }));
  }

  /** Valeur affichée : la saisie en cours prime sur la valeur en base. */

  async function savePlan(plan) {
    setBusy(`plan:${plan.id}`);
    await post("/api/admin/ibx-ai/plans", { action: "save", plan: { ...plan, ...(drafts[plan.id] ?? {}) } });
    setBusy("");
  }

  async function togglePlan(plan) {
    setBusy(`plan:${plan.id}`);
    await post("/api/admin/ibx-ai/plans", {
      action: "set_active",
      planId: plan.id,
      isActive: !plan.isActive,
    });
    setBusy("");
  }

  async function searchUsers() {
    setError("");
    try {
      const headers = await authHeaders();
      const response = await fetch(
        `/api/admin/ibx-ai/subscriptions?search=${encodeURIComponent(search.trim())}`,
        { headers, cache: "no-store" },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Recherche impossible.");
      const found = payload.data?.accountMatches ?? [];
      setMatches(found);
      if (found.length === 0) setNotice("Aucun compte ne correspond à cette recherche.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Recherche impossible.");
    }
  }

  async function assign() {
    if (!target) {
      setError("Choisissez d'abord le compte à abonner.");
      return;
    }
    if (!planCode) {
      setError("Choisissez un plan.");
      return;
    }

    const days = periodDays.trim() === "" ? null : Number(periodDays);
    setBusy("assign");
    const done = await post("/api/admin/ibx-ai/subscriptions", {
      action: "assign",
      userId: target.id,
      planCode,
      periodDays: days,
      reason: reason.trim() || null,
    });
    if (done) {
      setTarget(null);
      setSearch("");
      setMatches([]);
      setReason("");
    }
    setBusy("");
  }

  async function setStatus(userId, status) {
    setBusy(`status:${userId}:${status}`);
    await post("/api/admin/ibx-ai/subscriptions", { action: "status", userId, status });
    setBusy("");
  }


  if (loading) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-6 text-sm text-gray-400">
        Chargement des plans IBX AI…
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

      {/* ── PLANS ──────────────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="mb-1 flex items-center gap-2">
          <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
            workspace_premium
          </span>
          <h3 className="text-sm font-bold text-gray-900">Plans IBX AI</h3>
        </div>
        <p className="mb-4 text-[11px] leading-4 text-gray-400">
          Prix et quotas sont <strong>provisoires</strong> et modifiables ici. Aucun paiement et
          aucun crédit ne sont débités à ce stade. Un seul plan peut être « gratuit par défaut ».
        </p>

        <div className="grid gap-3 lg:grid-cols-2">
          {plans.map((plan) => (
            <PlanEditor
              key={plan.id}
              plan={plan}
              busy={busy === `plan:${plan.id}`}
              dirty={Boolean(drafts[plan.id])}
              onChange={(field, value) => editPlan(plan.id, field, value)}
              onSave={() => savePlan(plan)}
              onToggle={() => togglePlan(plan)}
              read={(field, fallback) => {
                const draft = drafts[plan.id];
                return draft && field in draft ? draft[field] : fallback(plan);
              }}
            />
          ))}
        </div>

        <p className="mt-3 text-[10px] text-gray-400">
          Tarifs actifs :{" "}
          {plans
            .filter((plan) => plan.isActive)
            .map((plan) => `${plan.name} — ${formatXof(plan.priceXofMonth)}`)
            .join(" · ") || "aucun plan actif"}
        </p>
      </div>


      {/* ── ATTRIBUTION D'UN PLAN ──────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="mb-1 flex items-center gap-2">
          <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
            person_add
          </span>
          <h3 className="text-sm font-bold text-gray-900">Attribuer un plan</h3>
        </div>
        <p className="mb-3 text-[11px] leading-4 text-gray-400">
          Recherchez un compte (e-mail ou nom), choisissez un plan puis la durée. Aucun
          prélèvement : l&apos;activation est <strong>administrative</strong> et tracée.
        </p>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Compte
            </span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="e-mail ou nom"
              className="w-56 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            />
          </label>
          <button
            type="button"
            onClick={searchUsers}
            disabled={search.trim().length < 2}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-[11px] font-bold text-gray-700 disabled:opacity-40"
          >
            Rechercher
          </button>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Plan</span>
            <select
              value={planCode}
              onChange={(event) => setPlanCode(event.target.value)}
              className="w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            >
              <option value="">— choisir —</option>
              {plans
                .filter((plan) => plan.isActive)
                .map((plan) => (
                  <option key={plan.id} value={plan.code}>
                    {plan.name} ({formatXof(plan.priceXofMonth)})
                  </option>
                ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Durée (jours)
            </span>
            <input
              type="number"
              min="1"
              max="3660"
              value={periodDays}
              onChange={(event) => setPeriodDays(event.target.value)}
              placeholder="vide = sans échéance"
              className="w-28 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
              aria-label="Durée en jours"
            />
          </label>

          <label className="flex flex-1 flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Motif (facultatif)
            </span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="ex. offre de lancement"
              className="w-full min-w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
            />
          </label>

          <button
            type="button"
            onClick={assign}
            disabled={!target || !planCode || busy === "assign"}
            className="rounded-lg bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
          >
            {busy === "assign" ? "…" : "Attribuer"}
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


      {/* ── ABONNEMENTS RÉCENTS ────────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-5">
        <div className="mb-1 flex items-center gap-2">
          <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
            groups
          </span>
          <h3 className="text-sm font-bold text-gray-900">Abonnements récents</h3>
        </div>
        <p className="mb-3 text-[11px] leading-4 text-gray-400">
          {subscriptions.length} abonnement(s). Une résiliation ne supprime rien : l&apos;historique
          reste consultable par le compte concerné.
        </p>

        {subscriptions.length === 0 ? (
          <p className="text-[11px] text-gray-400">Aucun abonnement IBX AI enregistré.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-gray-100 text-left text-gray-400">
                  <th className="py-2 pr-2 font-bold">Compte</th>
                  <th className="py-2 pr-2 font-bold">Plan</th>
                  <th className="py-2 pr-2 font-bold">Statut</th>
                  <th className="py-2 pr-2 font-bold">Échéance</th>
                  <th className="py-2 pr-2 font-bold">Origine</th>
                  <th className="py-2 font-bold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((row) => (
                  <tr key={row.subscription.id} className="border-b border-gray-50">
                    <td className="py-2 pr-2">
                      <span className="font-semibold text-gray-700">
                        {row.userEmail ?? row.subscription.userId}
                      </span>
                    </td>
                    <td className="py-2 pr-2 text-gray-600">{row.planName ?? "—"}</td>
                    <td className="py-2 pr-2">
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[9px] font-extrabold uppercase text-gray-600">
                        {STATUS_LABELS[row.subscription.status] ?? row.subscription.status}
                      </span>
                    </td>
                    <td className="py-2 pr-2 text-gray-600">
                      {formatDate(row.subscription.currentPeriodEnd)}
                    </td>
                    <td className="py-2 pr-2 text-[10px] text-gray-400">
                      {row.subscription.source}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusButton
                          label="Suspendre"
                          status="paused"
                          row={row}
                          busy={busy}
                          onSetStatus={setStatus}
                        />
                        <StatusButton
                          label="Réactiver"
                          status="active"
                          row={row}
                          busy={busy}
                          onSetStatus={setStatus}
                        />
                        <StatusButton
                          label="Résilier"
                          status="cancelled"
                          row={row}
                          busy={busy}
                          onSetStatus={setStatus}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}


/** Éditeur d'un plan : seuls le nom, les prix et les quotas sont modifiables. */
function PlanEditor({ plan, busy, dirty, onChange, onSave, onToggle, read }) {
  const fields = [
    { key: "priceXofMonth", label: "Prix / mois", fallback: (p) => p.priceXofMonth ?? 0, max: 10000000 },
    { key: "monthlyCredits", label: "Crédits", fallback: (p) => p.monthlyCredits, max: 1000000 },
    { key: "dailyRequestLimit", label: "Limite / j", fallback: (p) => p.dailyRequestLimit, max: 10000 },
    { key: "graceDays", label: "Grâce (j)", fallback: (p) => p.graceDays, max: 90 },
  ];

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="font-mono text-[10px] text-gray-400">{plan.code}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
            plan.isActive ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-500"
          }`}
        >
          {plan.isActive ? "Actif" : "Inactif"}
        </span>
        {plan.isDefaultFree ? (
          <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[9px] font-extrabold uppercase text-orange-700">
            Gratuit par défaut
          </span>
        ) : null}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Nom</span>
        <input
          value={read("name", (p) => p.name)}
          onChange={(event) => onChange("name", event.target.value)}
          className="rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
          aria-label={`Nom du plan ${plan.code}`}
        />
      </label>

      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {fields.map((field) => (
          <label key={field.key} className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              {field.label}
            </span>
            <input
              type="number"
              min="0"
              max={field.max}
              value={read(field.key, field.fallback)}
              onChange={(event) => onChange(field.key, event.target.value)}
              className="rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
              aria-label={`${field.label} — ${plan.code}`}
            />
          </label>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-gray-600">
          <input
            type="checkbox"
            checked={read("isDefaultFree", (p) => p.isDefaultFree)}
            onChange={(event) => onChange("isDefaultFree", event.target.checked)}
            aria-label={`Plan gratuit par défaut ${plan.code}`}
          />
          Gratuit par défaut
        </label>

        <div className="ml-auto flex gap-1.5">
          <button
            type="button"
            onClick={onSave}
            disabled={busy || !dirty}
            className="rounded-lg bg-orange-500 px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-40"
          >
            {busy ? "…" : "Enregistrer"}
          </button>
          <button
            type="button"
            onClick={onToggle}
            disabled={busy}
            className="rounded-lg border border-gray-200 px-2.5 py-1 text-[10px] font-bold text-gray-600 disabled:opacity-40"
          >
            {plan.isActive ? "Désactiver" : "Activer"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Bouton de changement de statut d'un abonnement. */
function StatusButton({ label, status, row, busy, onSetStatus }) {
  const key = `status:${row.subscription.userId}:${status}`;
  return (
    <button
      type="button"
      onClick={() => onSetStatus(row.subscription.userId, status)}
      disabled={busy === key || row.subscription.status === status}
      className="rounded-lg border border-gray-200 px-2 py-1 text-[10px] font-bold text-gray-600 disabled:opacity-40"
    >
      {busy === key ? "…" : label}
    </button>
  );
}

