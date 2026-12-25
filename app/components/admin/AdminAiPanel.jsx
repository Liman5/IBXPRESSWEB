"use client";

import {useAdminNotice} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : CENTRE DE CONTRÔLE IA (migration 77).
 *
 * CE QUE CET ÉCRAN MONTRE
 *   L'état réel de l'IA : activée ou non, quelles fonctions sont coupées, quels
 *   fournisseurs sont configurés, ce qui a été consommé, et COMBIEN CELA COÛTE.
 *
 * CE QU'IL NE FERA JAMAIS
 *   Afficher un coût inventé. Tant qu'aucun prix n'est renseigné, les montants
 *   apparaissent « coût inconnu » — c'est volontaire : un « 0 $ » ferait croire
 *   que l'IA est gratuite alors que le fournisseur facture.
 *
 * Les montants sont des ESTIMATIONS (calculées à partir des prix saisis et des
 * jetons réellement rapportés par les fournisseurs) : ils ne remplacent pas les
 * factures des fournisseurs.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import AiCapabilityCarousel from "../ai/AiCapabilityCarousel";
import AdminAiEmbeddingsCard from "./AdminAiEmbeddingsCard";

/** Coût ESTIMÉ en dollars (jamais présenté comme un montant facturé). */
function formatUsd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${Number(value).toLocaleString("fr-FR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  })} $`;
}

function formatXof(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${Math.round(Number(value)).toLocaleString("fr-FR")} FCFA`;
}

function formatInt(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number).toLocaleString("fr-FR") : "0";
}

const CAPABILITY_LABELS = {
  text: "Texte",
  vision: "Lecture d'image",
  image: "Génération d'image",
};

export default function AdminAiPanel() {
  const [monitor, setMonitor] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [draft, setDraft] = useState({});
  const [priceDrafts, setPriceDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useAdminNotice(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous avec un compte administrateur." });
        return;
      }
      const headers = { Authorization: `Bearer ${token}` };

      const [monitorResponse, settingsResponse] = await Promise.all([
        fetch("/api/admin/ai", { headers, cache: "no-store" }),
        fetch("/api/admin/ai/settings", { headers, cache: "no-store" }),
      ]);

      const monitorPayload = await monitorResponse.json().catch(() => null);
      if (!monitorResponse.ok || !monitorPayload?.ok) {
        const message = monitorPayload?.error || "Chargement du Centre de contrôle IA impossible.";
        setNotice({
          type: "error",
          text: /ai_settings|ai_usage|does not exist/i.test(message)
            ? "Les tables IA n'existent pas encore : exécutez prisma/sql/77_ai_core.sql."
            : message,
        });
        return;
      }

      setMonitor(monitorPayload.data);
      setDraft({});
      setPriceDrafts({});
      // La permission de modification est décidée par le SERVEUR : un refus ici
      // signifie que la consultation est autorisée, mais pas l'enregistrement.
      setCanManage(settingsResponse.ok);
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const settings = monitor?.settings?.settings ?? null;

  /** Valeur affichée d'un champ : le brouillon s'il existe, sinon le réglage. */
  function current(key, fallback = undefined) {
    if (Object.prototype.hasOwnProperty.call(draft, key)) return draft[key];
    if (settings && Object.prototype.hasOwnProperty.call(settings, key)) return settings[key];
    return fallback;
  }

  function edit(key, value) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setNotice(null);
  }

  function editRouting(task, patch) {
    const base = current("routing", {}) ?? {};
    edit("routing", { ...base, [task]: { ...(base[task] ?? {}), ...patch } });
  }

  function toggleTask(task) {
    const disabled = current("disabledTasks", []) ?? [];
    edit(
      "disabledTasks",
      disabled.includes(task) ? disabled.filter((value) => value !== task) : [...disabled, task],
    );
  }

  function toggleProvider(provider) {
    const enabled = current("enabledProviders", []) ?? [];
    edit(
      "enabledProviders",
      enabled.includes(provider)
        ? enabled.filter((value) => value !== provider)
        : [...enabled, provider],
    );
  }

  function editPrice(key, field, value) {
    setPriceDrafts((previous) => ({ ...previous, [key]: { ...(previous[key] ?? {}), [field]: value } }));
    setNotice(null);
  }

  const changedKeys = Object.keys(draft);

  /**
   * Enregistre les réglages. `patch` permet d'enregistrer UN SEUL champ tout de
   * suite (c'est ce que fait l'interrupteur général). Renvoie `true` seulement si
   * la base a CONFIRMÉ l'écriture.
   */
  async function saveSettings(patch) {
    // Garde-fou : un événement de clic ne doit jamais être pris pour un réglage.
    const body = patch && typeof patch === "object" && !("nativeEvent" in patch) ? patch : draft;

    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/admin/ai/settings", {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ settings: body }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Enregistrement impossible." });
        return false;
      }
      setNotice({ type: "success", text: payload.data?.message || "Réglages enregistrés." });
      await load();
      return true;
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /**
   * L'INTERRUPTEUR GÉNÉRAL ENREGISTRE TOUT DE SUITE.
   *
   * Avant, il ne modifiait qu'un brouillon : le réglage ne partait qu'en cliquant
   * « Enregistrer les réglages », situé bien plus bas dans la page — l'interrupteur
   * semblait donc ne rien faire. En cas d'échec, l'affichage revient à l'état
   * RÉELLEMENT enregistré en base (jamais un mensonge rassurant).
   */
  async function toggleEnabled(next) {
    edit("enabled", next);
    const saved = await saveSettings({ enabled: next });
    if (saved) return;

    setDraft((previous) => {
      const copy = { ...previous };
      delete copy.enabled;
      return copy;
    });
  }

  async function savePrices() {
    const entries = Object.entries(priceDrafts)
      .filter(([, value]) => value && Object.keys(value).length > 0)
      .map(([key, value]) => {
        const [provider, ...rest] = key.split("|");
        const model = rest.join("|");
        const previous = (monitor?.prices?.prices ?? []).find(
          (price) => price.provider === provider && price.model === model,
        );
        return {
          provider,
          model,
          inputPer1kUsd:
            value.inputPer1kUsd !== undefined ? value.inputPer1kUsd : previous?.inputPer1kUsd ?? null,
          outputPer1kUsd:
            value.outputPer1kUsd !== undefined
              ? value.outputPer1kUsd
              : previous?.outputPer1kUsd ?? null,
          perImageUsd:
            value.perImageUsd !== undefined ? value.perImageUsd : previous?.perImageUsd ?? null,
          isActive: value.isActive !== undefined ? value.isActive : previous?.isActive !== false,
        };
      });

    if (entries.length === 0) {
      setNotice({ type: "info", text: "Aucun prix modifié." });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/admin/ai/settings", {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prices: entries }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Enregistrement des prix impossible." });
        return;
      }
      setNotice({ type: "success", text: payload.data?.message || "Prix enregistrés." });
      await load();
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !monitor) {
    return <div className="text-sm text-gray-400">Chargement du Centre de contrôle IA…</div>;
  }

  if (!monitor) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-600">
        {notice?.text || "Centre de contrôle IA indisponible."}
      </div>
    );
  }

  const usage = monitor.usage;
  const providers = monitor.providers ?? [];
  const tasks = monitor.tasks ?? [];
  const models = monitor.models ?? [];
  const prices = monitor.prices?.prices ?? [];
  const enabled = current("enabled", false) === true;

  /*
   * Trace de la dernière écriture : elle PROUVE que l'interrupteur a bien été
   * enregistré, et par quel compte. Sans cela, impossible de distinguer « ça n'a
   * pas fonctionné » de « ça a fonctionné mais l'affichage n'a pas suivi ».
   */
  const settingsState = monitor?.settings ?? null;
  const lastUpdateLabel = settingsState?.updatedAt
    ? ` Dernière modification enregistrée : ${new Date(settingsState.updatedAt).toLocaleString("fr-FR")}.`
    : " Aucune modification enregistrée pour l'instant.";

  /*
   * État transmis au bandeau des capacités : construit à partir de la MÊME réponse
   * que le panneau. Le bandeau se met donc à jour DÈS l'enregistrement de
   * l'interrupteur — sans requête supplémentaire ni rechargement de page.
   */
  const capableProviders = providers.filter((entry) => entry.configured);
  const capabilityStatus = {
    enabled: settings?.enabled === true,
    ready: settings?.enabled === true && capableProviders.length > 0,
    providers: capableProviders.map((entry) => entry.provider),
  };

  const disabledTasks = current("disabledTasks", []) ?? [];
  const enabledProviders = current("enabledProviders", []) ?? [];
  const routing = current("routing", {}) ?? {};

  /** Prix enregistré pour un modèle (absent = coût inconnu pour ce modèle). */
  function priceOf(provider, model) {
    return prices.find((price) => price.provider === provider && price.model === model);
  }

  return (
    <div className="flex flex-col gap-5">
      {notice && (
        <div
          className={`rounded-2xl border p-4 text-sm ${
            notice.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : notice.type === "success"
                ? "bg-green-50 border-green-200 text-green-700"
                : "bg-blue-50 border-blue-200 text-blue-700"
          }`}
        >
          {notice.text}
        </div>
      )}

      {monitor.migrationRequired && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800">
          Les tables IA ne sont pas encore installées : exécutez{" "}
          <code>prisma/sql/77_ai_core.sql</code>. En attendant, l&apos;IA reste pilotée par les
          variables d&apos;environnement du serveur.
        </div>
      )}

      {/* ─── Interrupteur général + consommation du mois ─────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="font-bold text-gray-900 mb-1">Interrupteur général de l&apos;IA</h2>
            <p className="text-xs text-gray-500 max-w-xl">
              Coupé, aucun appel ne part — quelle que soit la configuration. Les agents des lots
              suivants (recherche, fiche produit, chat, assistant vendeur, images) passeront tous
              par ce même interrupteur.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <label className="flex items-center gap-3 text-sm font-semibold text-gray-700">
              <input
                type="checkbox"
                checked={enabled}
                disabled={!canManage || busy || monitor.migrationRequired === true}
                onChange={(event) => void toggleEnabled(event.target.checked)}
                className="w-5 h-5 accent-orange-500"
              />
              {busy ? "Enregistrement…" : enabled ? "IA activée" : "IA coupée"}
            </label>
            <p className="text-[11px] text-gray-500 max-w-xs text-right">
              {monitor.migrationRequired
                ? "Enregistrement impossible tant que prisma/sql/77_ai_core.sql n'est pas exécutée."
                : `Enregistré immédiatement.${lastUpdateLabel}`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Appels aujourd&apos;hui</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.today?.requests)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Appels ce mois</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.requests)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Images générées (mois)</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.images)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Coût estimé (mois)</p>
            <p className="text-lg font-bold text-gray-900">{formatUsd(usage?.month?.costUsd)}</p>
            <p className="text-[11px] text-gray-500">≈ {formatXof(usage?.costXof)}</p>
          </div>
        </div>

        <p className="text-[11px] text-gray-500 mt-3">
          Montants ESTIMÉS d&apos;après les prix que vous enregistrez et les jetons réellement
          rapportés par les fournisseurs — ce ne sont pas les montants facturés.{" "}
          {(usage?.month?.unknownCostCalls ?? 0) > 0 &&
            `${formatInt(usage.month.unknownCostCalls)} appel(s) réussi(s) sans prix connu : le total est INCOMPLET.`}
        </p>
      </div>

      {/* ─── Ce que l'IA sait faire (suggestions tournantes) ────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Ce que l&apos;IA sait faire</h2>
        <p className="text-xs text-gray-500 mb-4">
          Ces suggestions tournent automatiquement et décrivent les fonctions RÉELLES de la
          plateforme. Elles s&apos;affichent même si aucune clé API n&apos;est encore posée :
          l&apos;interrupteur activé dit alors précisément ce qui s&apos;activera dès l&apos;ajout
          d&apos;une clé.
        </p>
        <AiCapabilityCarousel context="admin" status={capabilityStatus} />
      </div>

      {/* ─── Fournisseurs ────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Fournisseurs</h2>
        <p className="text-xs text-gray-500 mb-4">
          Les clés d&apos;API restent sur le serveur : cette page ne les affiche ni ne les modifie.
          Un fournisseur sans clé n&apos;est jamais appelé.
        </p>

        <div className="flex flex-col gap-3">
          {providers.map((provider) => (
            <div
              key={provider.provider}
              className="flex items-center justify-between gap-3 flex-wrap border border-gray-100 rounded-xl p-3"
            >
              <div>
                <p className="text-sm font-semibold text-gray-800">
                  {provider.provider}
                  <span
                    className={`ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      provider.configured
                        ? "bg-green-100 text-green-700"
                        : "bg-gray-100 text-gray-500"
                    }`}
                  >
                    {provider.configured ? "configuré" : "clé absente"}
                  </span>
                </p>
                <p className="text-[11px] text-gray-500">
                  {provider.capabilities
                    .map((capability) => CAPABILITY_LABELS[capability] ?? capability)
                    .join(" · ") || "aucune capacité branchée"}
                  {provider.missingKeys.length > 0 &&
                    ` — à renseigner : ${provider.missingKeys.join(", ")}`}
                </p>
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input
                  type="checkbox"
                  checked={
                    enabledProviders.length === 0 || enabledProviders.includes(provider.provider)
                  }
                  disabled={!canManage}
                  onChange={() => toggleProvider(provider.provider)}
                  className="w-4 h-4 accent-orange-500"
                />
                autorisé
              </label>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-gray-500 mt-3">
          Aucune case décochée = tous les fournisseurs configurés sont autorisés.
        </p>
      </div>

      {/* ─── Plafonds & quotas ───────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Plafonds et quotas</h2>
        <p className="text-xs text-gray-500 mb-4">
          Un appel est REFUSÉ avant consommation dès que le plafond du jour ou du mois est atteint.
          Laisser un plafond vide signifie « sans limite » — à vous de décider.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1 text-xs text-gray-600">
            Plafond quotidien (USD)
            <input
              type="number"
              min="0"
              step="0.01"
              value={current("dailyBudgetUsd", "") ?? ""}
              disabled={!canManage}
              onChange={(event) => edit("dailyBudgetUsd", event.target.value)}
              placeholder="sans limite"
              className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-gray-600">
            Plafond mensuel (USD)
            <input
              type="number"
              min="0"
              step="0.01"
              value={current("monthlyBudgetUsd", "") ?? ""}
              disabled={!canManage}
              onChange={(event) => edit("monthlyBudgetUsd", event.target.value)}
              placeholder="sans limite"
              className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-gray-600">
            Appels par personne et par jour
            <input
              type="number"
              min="0"
              step="1"
              value={current("userDailyRequestLimit", 0)}
              disabled={!canManage}
              onChange={(event) => edit("userDailyRequestLimit", Number(event.target.value))}
              className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <span className="text-[11px] text-gray-400">0 = sans limite</span>
          </label>
        </div>

        <p className="text-[11px] text-gray-500 mt-3">
          Dépense ESTIMÉE déjà consommée : {formatUsd(usage?.today?.costUsd)} aujourd&apos;hui ·{" "}
          {formatUsd(usage?.month?.costUsd)} ce mois.
        </p>
      </div>

      {/* ─── Fonctions IA : couper une fonction précise ─────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Fonctions IA</h2>
        <p className="text-xs text-gray-500 mb-4">
          Chaque fonction peut être coupée séparément. Les fonctions marquées « à venir » ne sont pas
          encore branchées : elles sont refusées avec un motif lisible, jamais par un résultat
          approximatif.
        </p>

        <div className="flex flex-col gap-2">
          {tasks.map((task) => {
            const disabled = disabledTasks.includes(task.task);
            return (
              <div
                key={task.task}
                className="flex items-start justify-between gap-3 border border-gray-100 rounded-xl p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-gray-800">
                    {task.label}
                    <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                      {CAPABILITY_LABELS[task.capability] ?? task.capability}
                    </span>
                    {!task.implemented && (
                      <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">
                        à venir
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-gray-500 max-w-2xl">{task.description}</p>
                </div>

                <label className="flex items-center gap-2 text-xs text-gray-600 shrink-0">
                  <input
                    type="checkbox"
                    checked={!disabled}
                    disabled={!canManage}
                    onChange={() => toggleTask(task.task)}
                    className="w-4 h-4 accent-orange-500"
                  />
                  active
                </label>
              </div>
            );
          })}
        </div>
      </div>

      {/* ─── Routage : quel fournisseur pour quelle fonction ────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Routage par fonction</h2>
        <p className="text-xs text-gray-500 mb-4">
          Sans choix explicite, le premier fournisseur configuré et capable est utilisé. Fixer un
          fournisseur ici est PRIORITAIRE : s&apos;il n&apos;est pas configuré, l&apos;appel est
          refusé avec un motif — jamais remplacé en silence par un autre (la facture et la qualité
          changeraient sans que personne ne le sache).
        </p>

        <div className="flex flex-col gap-3">
          {tasks
            .filter((task) => task.implemented)
            .map((task) => {
              const rule = routing[task.task] ?? {};
              const capable = providers.filter((provider) =>
                provider.capabilities.includes(task.capability),
              );
              return (
                <div key={task.task} className="flex items-center gap-3 flex-wrap">
                  <span className="text-sm text-gray-700 w-56">{task.label}</span>

                  <select
                    value={rule.provider ?? ""}
                    disabled={!canManage}
                    onChange={(event) =>
                      editRouting(task.task, {
                        provider: event.target.value === "" ? undefined : event.target.value,
                      })
                    }
                    className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  >
                    <option value="">Automatique</option>
                    {capable.map((provider) => (
                      <option key={provider.provider} value={provider.provider}>
                        {provider.provider}
                        {provider.configured ? "" : " (clé absente)"}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={rule.model ?? ""}
                    disabled={!canManage || !rule.provider}
                    onChange={(event) => editRouting(task.task, { model: event.target.value })}
                    placeholder="modèle (vide = défaut du fournisseur)"
                    className="border border-gray-200 rounded-xl px-3 py-2 text-sm w-72 focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-gray-50"
                  />
                </div>
              );
            })}
        </div>
      </div>

      {/* ─── Prix des modèles : ce qui permet d'ESTIMER les coûts ────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Prix des modèles</h2>
        <p className="text-xs text-gray-500 mb-4">
          Sans prix, le coût d&apos;un appel reste INCONNU (« — ») : IBXpress n&apos;invente aucun
          montant. Renseignez le prix pour 1 000 jetons d&apos;entrée, de sortie, et le prix par
          image générée. Ces valeurs servent uniquement à l&apos;ESTIMATION affichée ici.
        </p>

        {monitor.pricesEmpty && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800 mb-4">
            Aucun prix enregistré : tous les coûts s&apos;afficheront « inconnu » tant que vous
            n&apos;aurez pas renseigné au moins un modèle.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-gray-400">
                <th className="py-2 pr-3">Fournisseur / modèle</th>
                <th className="py-2 pr-3">$ / 1k jetons entrée</th>
                <th className="py-2 pr-3">$ / 1k jetons sortie</th>
                <th className="py-2 pr-3">$ / image</th>
                <th className="py-2 pr-3">Actif</th>
              </tr>
            </thead>
            <tbody>
              {models.map((declared) => {
                // Un même modèle peut servir DEUX capacités (texte + lecture
                // d'image) : la clé de LIGNE doit donc inclure la capacité, sinon
                // React reçoit deux enfants identiques. Le PRIX, lui, reste attaché
                // au couple fournisseur+modèle (une seule ligne de prix par modèle).
                const rowKey = `${declared.provider}|${declared.capability}|${declared.model}`;
                const priceKey = `${declared.provider}|${declared.model}`;
                const stored = priceOf(declared.provider, declared.model);
                const draftValue = priceDrafts[priceKey] ?? {};
                const valueOf = (field) =>
                  draftValue[field] !== undefined
                    ? draftValue[field]
                    : stored?.[field] === null || stored?.[field] === undefined
                      ? ""
                      : String(stored[field]);

                return (
                  <tr key={rowKey} className="border-t border-gray-100">
                    <td className="py-2 pr-3">
                      <span className="font-semibold text-gray-800">{declared.provider}</span>
                      <span className="text-gray-500"> · {declared.model}</span>
                      <span className="block text-[11px] text-gray-400">
                        {CAPABILITY_LABELS[declared.capability] ?? declared.capability}
                        {declared.fromEnv ? " · modèle imposé par l'environnement" : ""}
                        {stored ? "" : " · coût inconnu (aucun prix)"}
                      </span>
                    </td>
                    {["inputPer1kUsd", "outputPer1kUsd", "perImageUsd"].map((field) => (
                      <td key={field} className="py-2 pr-3">
                        <input
                          type="number"
                          min="0"
                          step="0.000001"
                          value={valueOf(field)}
                          disabled={!canManage}
                          onChange={(event) => editPrice(priceKey, field, event.target.value)}
                          placeholder="inconnu"
                          className="w-32 border border-gray-200 rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-gray-50"
                        />
                      </td>
                    ))}
                    <td className="py-2 pr-3">
                      <input
                        type="checkbox"
                        checked={
                          draftValue.isActive !== undefined
                            ? draftValue.isActive === true
                            : stored?.isActive !== false
                        }
                        disabled={!canManage}
                        onChange={(event) => editPrice(priceKey, "isActive", event.target.checked)}
                        className="w-4 h-4 accent-orange-500"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-gray-500 mt-3">
          Laissez toutes les colonnes vides pour un modèle dont vous ne connaissez pas le prix : il
          sera simplement signalé comme « coût inconnu ».
        </p>
      </div>

      {/* ─── Consommation détaillée (mois en cours) ─────────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Consommation détaillée</h2>
        <p className="text-xs text-gray-500 mb-4">
          Jetons, images et requêtes sont comptés SÉPARÉMENT : une image générée ne coûte pas comme
          un jeton, et les mélanger donnerait un coût faux. Les coûts sont des estimations.
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Jetons d&apos;entrée (mois)</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.tokensIn)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Jetons de sortie (mois)</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.tokensOut)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Servis par le cache</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.cacheHits)}</p>
            <p className="text-[11px] text-gray-500">appels payés évités</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Coût moyen / appel payé</p>
            <p className="text-lg font-bold text-gray-900">
              {formatUsd(usage?.avgCostPerRequestUsd)}
            </p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Coût moyen / image</p>
            <p className="text-lg font-bold text-gray-900">{formatUsd(usage?.avgCostPerImageUsd)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Refusés / non configurés</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.month?.otherRequests)}</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Personnes (cumul par jour)</p>
            <p className="text-lg font-bold text-gray-900">{formatInt(usage?.usersMonth)}</p>
            <p className="text-[11px] text-gray-500">
              {formatInt(usage?.usersToday)} aujourd&apos;hui
            </p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-[11px] text-gray-500">Coût estimé / personne</p>
            <p className="text-lg font-bold text-gray-900">{formatUsd(usage?.avgCostPerUserUsd)}</p>
          </div>
        </div>

        <h3 className="text-sm font-bold text-gray-800 mb-2">Par fournisseur</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-gray-400">
                <th className="py-2 pr-3">Fournisseur</th>
                <th className="py-2 pr-3">Appels</th>
                <th className="py-2 pr-3">Images</th>
                <th className="py-2 pr-3">Jetons (in/out)</th>
                <th className="py-2 pr-3">Coût estimé</th>
                <th className="py-2 pr-3">Sans prix</th>
              </tr>
            </thead>
            <tbody>
              {(usage?.byProvider ?? []).map((row) => (
                <tr key={row.key} className="border-t border-gray-100">
                  <td className="py-2 pr-3 font-semibold text-gray-800">{row.label}</td>
                  <td className="py-2 pr-3">{formatInt(row.requests)}</td>
                  <td className="py-2 pr-3">{formatInt(row.images)}</td>
                  <td className="py-2 pr-3">
                    {formatInt(row.tokensIn)} / {formatInt(row.tokensOut)}
                  </td>
                  <td className="py-2 pr-3 font-semibold">{formatUsd(row.costUsd)}</td>
                  <td className="py-2 pr-3">
                    {row.unknownCostCalls > 0 ? (
                      <span className="text-orange-600 font-semibold">
                        {formatInt(row.unknownCostCalls)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
              {(usage?.byProvider ?? []).length === 0 && (
                <tr>
                  <td className="py-3 text-gray-400" colSpan={6}>
                    Aucun appel consigné sur la période.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── Index vectoriel (recherche par similarité, lot 7) ──────────────── */}
      <AdminAiEmbeddingsCard />

      {/* ─── Par fonction + enregistrement ──────────────────────────────────── */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Par fonction</h2>
        <p className="text-xs text-gray-500 mb-4">
          C&apos;est le détail qui dit QUELLE fonction consomme votre argent — celui qu&apos;il faut
          regarder avant de couper quoi que ce soit.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase text-gray-400">
                <th className="py-2 pr-3">Fonction</th>
                <th className="py-2 pr-3">Appels</th>
                <th className="py-2 pr-3">Cache</th>
                <th className="py-2 pr-3">Images</th>
                <th className="py-2 pr-3">Coût estimé</th>
                <th className="py-2 pr-3">Sans prix</th>
              </tr>
            </thead>
            <tbody>
              {(usage?.byTask ?? []).map((row) => (
                <tr key={row.key} className="border-t border-gray-100">
                  <td className="py-2 pr-3 font-semibold text-gray-800">{row.label}</td>
                  <td className="py-2 pr-3">{formatInt(row.requests)}</td>
                  <td className="py-2 pr-3">{formatInt(row.cacheHits)}</td>
                  <td className="py-2 pr-3">{formatInt(row.images)}</td>
                  <td className="py-2 pr-3 font-semibold">{formatUsd(row.costUsd)}</td>
                  <td className="py-2 pr-3">
                    {row.unknownCostCalls > 0 ? formatInt(row.unknownCostCalls) : "—"}
                  </td>
                </tr>
              ))}
              {(usage?.byTask ?? []).length === 0 && (
                <tr>
                  <td className="py-3 text-gray-400" colSpan={6}>
                    Aucun appel consigné sur la période.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 mt-5">
          <button
            type="button"
            onClick={() => void saveSettings()}
            disabled={!canManage || busy || changedKeys.length === 0}
            className="px-4 py-2.5 bg-orange-500 text-white font-bold rounded-xl text-sm disabled:opacity-50"
          >
            {busy
              ? "Enregistrement…"
              : `Enregistrer les réglages${changedKeys.length > 0 ? ` (${changedKeys.length})` : ""}`}
          </button>

          <button
            type="button"
            onClick={savePrices}
            disabled={!canManage || busy || Object.keys(priceDrafts).length === 0}
            className="px-4 py-2.5 border border-gray-200 text-gray-700 font-semibold rounded-xl text-sm disabled:opacity-50"
          >
            Enregistrer les prix
          </button>

          {changedKeys.length > 0 && (
            <button
              type="button"
              onClick={() => setDraft({})}
              disabled={busy}
              className="px-4 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl text-sm"
            >
              Annuler les réglages
            </button>
          )}

          {!canManage && (
            <span className="text-xs text-orange-600">
              Consultation seule : votre niveau d&apos;accès ne permet pas de modifier les réglages
              IA (permission <code>ai.settings</code>).
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

