"use client";

import {notifyAdminResult} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration IBX AI : ÉTAT, COUPURE D'URGENCE ET CONSOMMATION.
 *
 * La coupure est EN BASE (`ibx_ai_settings`, migration 121) : elle s'applique
 * côté serveur en 30 secondes maximum, sans redéploiement. Masquer un bouton ne
 * protège rien : c'est `assertIbxAiOperational` qui refuse les requêtes.
 *
 * Permissions : `ai.view` (lecture), `ai.manage` (couper).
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

function Toggle({ label, description, value, onChange, danger }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition-colors ${
        value
          ? "border-green-200 bg-green-50/60"
          : danger
            ? "border-red-200 bg-red-50"
            : "border-gray-200 bg-gray-50"
      }`}
    >
      <span
        className={`material-icons text-[16px] ${value ? "text-green-600" : "text-gray-400"}`}
        aria-hidden="true"
      >
        {value ? "toggle_on" : "toggle_off"}
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-bold text-gray-800">{label}</span>
        <span className="block text-[10px] leading-4 text-gray-500">{description}</span>
        <span
          className={`mt-0.5 inline-block rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
            value ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
          }`}
        >
          {value ? "Actif" : "Coupé"}
        </span>
      </span>
    </button>
  );
}

export default function AdminIbxAiStatusPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [budget, setBudget] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/ibx-ai/settings", {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "État illisible.");
      }
      setData(payload.data);
      setBudget(
        payload.data?.settings?.dailyBudgetUsd === null ||
          payload.data?.settings?.dailyBudgetUsd === undefined
          ? ""
          : String(payload.data.settings.dailyBudgetUsd),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "État illisible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function patch(values, successMessage) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/ibx-ai/settings", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify(values),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Modification refusée.");
      }
      setNotice(payload.data?.message ?? successMessage);notifyAdminResult(payload.data?.message ?? successMessage);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modification refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function cutEverything() {
    const confirmed = window.confirm(
      "COUPER IBX AI pour tous les comptes ?\n\n" +
        "Les nouvelles demandes seront refusées côté serveur (délai maximum 30 secondes). " +
        "Aucune donnée n'est supprimée.",
    );
    if (!confirmed) return;
    await patch({ isEnabled: false, note: "Coupure d'urgence depuis l'administration" }, "IBX AI est coupé.");
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-6 text-sm text-gray-400">
        Chargement de l&apos;état IBX AI…
      </div>
    );
  }

  const settings = data?.settings ?? null;
  const usage = data?.usage ?? null;
  const actions = data?.actions ?? null;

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

      {data&&<section className="rounded-2xl bg-slate-950 p-4 text-white"><h3 className="font-bold">IBX AI · Activité et mémoire</h3><p className="mt-2 text-xs text-slate-300">Conversations · {data.conversationCount??"—"} | Sur 24 h · {data.tokens??"—"} tokens · {data.latency??"—"} ms en moyenne par appel fournisseur</p>
      <p className="mt-2 text-xs text-slate-300">Dernières {data.sample??0} réponses sur 24 h · {data.charged??"—"} crédits enregistrés · Premier fragment fournisseur {data.firstMs??"—"} ms · Traitement serveur {data.totalMs??"—"} ms en moyenne sur les tours mesurés</p>
      {data.memory?<><div className="my-3 grid grid-cols-2 gap-2 text-sm">{[["Messages",data.memory.messages],["À archiver",data.memory.pending],["Souvenirs",data.memory.memories],["Dimensions prévues",data.memory.dimensions],["Suppressions",data.memory.cleanup]].map(([k,n])=><div className="rounded-xl bg-slate-800 p-3" key={k}>{k} · {n}</div>)}</div><p className="mb-2 text-xs text-slate-300">Compteurs applicatifs · Les octets écrits incluent les reprises et ne mesurent pas le stockage net.</p>
      {data.memory.usage.map(x=>{
        const max=data.memory.limits?.[x.metric],pct=max?x.n*100/max:0
        const threshold=[100,95,85,70].find(n=>pct>=n)
        const label=({cron_ok:"Dernière reprise réussie",cron_error:"Dernière erreur de reprise",r2_bytes_written:"Octets écrits R2",r2_deleted:"Suppressions R2",r2write:"Tentatives d’écriture R2",r2read:"Tentatives de lecture R2",queries:"Recherches vectorielles",embeddings:"Encodages",requests:"Requêtes comptées",vectorWrites:"Écritures vectorielles",d1_reads:"Lignes lues D1",d1_writes:"Lignes écrites D1",d1_size:"Taille D1 en octets"})[x.metric]||x.metric
        return <div key={x.period+x.metric} className="border-t border-slate-800 py-2 text-xs"><span className="text-slate-400">{x.period}</span> · {label} · {x.metric.startsWith("cron_")?new Date(x.n).toLocaleString("fr-FR"):x.n.toLocaleString("fr-FR")}{max>0&&<> / {max.toLocaleString("fr-FR")} {threshold&&<strong className={threshold>=95?"text-red-300":"text-amber-300"}>Seuil de {threshold} % atteint</strong>}<progress aria-label={label} className="block w-full accent-indigo-400" max={max} value={x.n}/></>}</div>
      })}</>:<p className="mt-2 text-xs text-orange-300">Mesures Cloudflare indisponibles</p>}</section>}
      {settings && settings.installed === false ? (
        <p className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800">
          La table de réglages (migration 121) n&apos;est pas installée : la coupure d&apos;urgence
          en base est indisponible.
        </p>
      ) : null}

      {/* ── INTERRUPTEURS ───────────────────────────────────────────────── */}
      {settings ? (
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <div className="mb-1 flex items-center gap-2">
            <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
              power_settings_new
            </span>
            <h3 className="text-sm font-bold text-gray-900">État et coupure d&apos;urgence</h3>
          </div>
          <p className="mb-3 text-[11px] leading-4 text-gray-400">
            Effet immédiat côté serveur (30 s maximum), sans redéploiement. Un interrupteur coupé
            refuse les requêtes : il ne se contente pas de masquer un bouton.
          </p>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Toggle
              label="IBX AI"
              description="Coupe générale des nouvelles demandes."
              value={settings.isEnabled}
              onChange={(value) => void patch({ isEnabled: value }, "Réglage enregistré.")}
              danger
            />
            <Toggle
              label="Analyse d'images"
              description="Fiches produit à partir d'une photo."
              value={settings.visionEnabled}
              onChange={(value) => void patch({ visionEnabled: value }, "Réglage enregistré.")}
            />
            <Toggle
              label="Actions approuvées"
              description="Publication, messages, factures."
              value={settings.writeEnabled}
              onChange={(value) => void patch({ writeEnabled: value }, "Réglage enregistré.")}
            />
            <Toggle
              label="Atelier image"
              description="Retouche et génération (non branché)."
              value={settings.imageEnabled}
              onChange={(value) => void patch({ imageEnabled: value }, "Réglage enregistré.")}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                Budget indicatif / jour (USD)
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                placeholder="vide = non défini"
                className="w-36 rounded-lg border border-gray-200 px-2 py-1.5 text-[11px]"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                void patch(
                  { dailyBudgetUsd: budget.trim() === "" ? null : Number(budget) },
                  "Budget enregistré.",
                )
              }
              disabled={busy}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-[11px] font-bold text-gray-700 disabled:opacity-40"
            >
              Enregistrer le budget
            </button>

            <button
              type="button"
              onClick={() => void cutEverything()}
              disabled={busy || settings.isEnabled === false}
              className="ml-auto rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
            >
              Couper IBX AI maintenant
            </button>
          </div>

          {settings.updatedAt ? (
            <p className="mt-2 text-[10px] text-gray-400">
              Dernière modification : {new Date(settings.updatedAt).toLocaleString("fr-FR")}
              {settings.note ? ` · ${settings.note}` : ""}
            </p>
          ) : null}
        </div>
      ) : null}


      {/* ── CONSOMMATION 24 H ───────────────────────────────────────────── */}
      {usage ? (
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <div className="mb-2 flex items-center gap-2">
            <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
              monitoring
            </span>
            <h3 className="text-sm font-bold text-gray-900">Consommation (24 heures)</h3>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-2.5 text-center">
              <p className="text-[9.5px] uppercase tracking-wide text-gray-400">Appels</p>
              <p className="text-[15px] font-extrabold text-gray-800">{usage.calls}</p>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-2.5 text-center">
              <p className="text-[9.5px] uppercase tracking-wide text-gray-400">Erreurs</p>
              <p className="text-[15px] font-extrabold text-red-600">{usage.errors}</p>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-2.5 text-center">
              <p className="text-[9.5px] uppercase tracking-wide text-gray-400">Coût estimé</p>
              <p className="text-[15px] font-extrabold text-gray-800">{usage.costEstimateUsd} $</p>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-2.5 text-center">
              <p className="text-[9.5px] uppercase tracking-wide text-gray-400">Actions</p>
              <p className="text-[15px] font-extrabold text-gray-800">
                {actions?.executed ?? 0}/{actions?.total ?? 0}
              </p>
            </div>
          </div>

          {usage.byProvider?.length > 0 ? (
            <div className="mt-3">
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-gray-400">
                Par fournisseur
              </p>
              <ul className="flex flex-col gap-1">
                {usage.byProvider.map((row) => (
                  <li key={row.provider} className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-gray-700">{row.provider}</span>
                    <span className="text-gray-500">
                      {row.calls} appel(s) · {row.errors} erreur(s) · {Number(row.cost).toFixed(4)} $
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-gray-400">
              Aucun appel IA enregistré sur les dernières 24 heures.
            </p>
          )}

          {usage.byTask?.length > 0 ? (
            <div className="mt-3">
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-gray-400">
                Par fonctionnalité
              </p>
              <ul className="flex flex-col gap-1">
                {usage.byTask.slice(0, 6).map((row) => (
                  <li key={row.task} className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-gray-700">{row.task}</span>
                    <span className="text-gray-500">
                      {row.calls} appel(s) · {Number(row.cost).toFixed(4)} $
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="mt-2 text-[10px] text-gray-400">
            Coûts ESTIMÉS à partir des prix saisis dans le Centre de contrôle IA. Un coût inconnu
            reste inconnu.
          </p>
        </div>
      ) : null}

      {/* ── ACTIONS RÉCENTES ────────────────────────────────────────────── */}
      {actions ? (
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <h3 className="mb-1 text-sm font-bold text-gray-900">Dernières actions IBX AI</h3>
          <p className="mb-2 text-[11px] text-gray-400">
            {actions.pending} en attente · {actions.executed} exécutée(s) · {actions.failed} échec(s)
          </p>

          {actions.recent?.length === 0 ? (
            <p className="text-[11px] text-gray-400">Aucune action enregistrée.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {actions.recent.map((action) => (
                <li
                  key={action.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="font-mono text-[10px] text-gray-500">{action.tool}</span>
                  <span className="text-gray-500">
                    {action.status} · {action.credits} crédit(s)
                    {action.executedAt
                      ? ` · ${new Date(action.executedAt).toLocaleString("fr-FR")}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

