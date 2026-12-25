"use client";

import {useAdminNotice} from "./AdminSaveFeedback";
/**
 * IBXpress – Administration : portefeuilles et registre.
 *
 * L'écran sert à TRAITER (retraits, ajustements, litiges) et à VÉRIFIER
 * (journal d'audit, événements de risque, webhooks reçus) — jamais à modifier un
 * solde. Il n'existe d'ailleurs aucune interface pour cela, et aucune colonne de
 * solde en base : c'est le principe du moteur.
 *
 * Un ajustement suit toujours deux étapes : une demande motivée (ici) puis
 * l'approbation par une AUTRE personne (ici aussi, mais avec un autre compte).
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import { formatAmount } from "../../lib/wallet/rules";

const RISK_STYLES = {
  low: "bg-green-100 text-green-800",
  medium: "bg-amber-100 text-amber-800",
  high: "bg-red-100 text-red-700",
};

export default function AdminWalletPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useAdminNotice(null);
  /**
   * RÉGLAGES DU PORTEFEUILLE (migration 69) : mode simulation + commission.
   * `settings` est la valeur enregistrée (source de vérité) ; `settingsForm` est
   * la saisie en cours, pour ne rien modifier tant que l'administrateur n'a pas
   * cliqué sur « Enregistrer ».
   */
  const [settings, setSettings] = useState(null);
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    walletId: "",
    direction: "credit",
    amount: "",
    reason: "",
    justification: "",
  });

  /** Sortie de secours : lever le code PIN d'un utilisateur, avec un motif écrit. */
  const [pinForm, setPinForm] = useState({ userId: "", reason: "" });

  const call = useCallback(async (path, options = {}) => {
    const token = await getAccessToken();
    if (!token) return { ok: false, error: "Connectez-vous avec un compte administrateur." };

    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(options.headers ?? {}),
      },
      cache: "no-store",
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, error: payload?.error || "Opération impossible." };
    }
    return { ok: true, data: payload.data };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await call("/api/admin/wallet");

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      setLoading(false);
      return;
    }

    setData(result.data);

    // Réglages du portefeuille : chargés en même temps (interrupteur du mode
    // simulation, plafonds, commission). Un échec ici n'empêche pas la supervision
    // de s'afficher : il est signalé, un point c'est tout.
    const settingsResult = await call("/api/admin/wallet/settings");
    if (settingsResult.ok) {
      setSettings(settingsResult.data);
      setSettingsForm({
        sandboxEnabled: settingsResult.data.settings.sandboxEnabled === true,
        maxDeposit: String(settingsResult.data.settings.maxDeposit ?? ""),
        maxWithdrawal: String(settingsResult.data.settings.maxWithdrawal ?? ""),
        maxDailyTotal: String(settingsResult.data.settings.maxDailyTotal ?? ""),
        platformFeePercent: String(settingsResult.data.settings.platformFeePercent ?? ""),
      });
    } else {
      setNotice({ type: "error", text: settingsResult.error });
    }

    setLoading(false);
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Enregistre les réglages du portefeuille (mode simulation, plafonds, commission).
   *
   * C'est CE bouton qui active la simulation : dès qu'il est validé, l'écran
   * Portefeuille du client affiche le bandeau « Mode simulation actif » et le
   * bouton de crédit de test, sans redémarrage du serveur.
   */
  async function saveSettings() {
    if (!settingsForm) return;
    setSettingsBusy(true);
    setNotice(null);

    const result = await call("/api/admin/wallet/settings", {
      method: "PUT",
      body: JSON.stringify({
        sandboxEnabled: settingsForm.sandboxEnabled,
        maxDeposit: Number(settingsForm.maxDeposit),
        maxWithdrawal: Number(settingsForm.maxWithdrawal),
        maxDailyTotal: Number(settingsForm.maxDailyTotal),
        platformFeePercent: Number(settingsForm.platformFeePercent),
      }),
    });

    setSettingsBusy(false);

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      return;
    }

    setSettings(result.data);
    setNotice({ type: "success", text: result.data.message });
    void load();
  }

  async function settle(withdrawalId, succeeded) {
    setBusy(true);
    setNotice(null);

    const result = await call(`/api/admin/wallet/withdrawals/${withdrawalId}`, {
      method: "POST",
      body: JSON.stringify({
        succeeded,
        failureReason: succeeded ? null : "Échec constaté par l'administration",
      }),
    });

    setBusy(false);

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      return;
    }

    setNotice({ type: "success", text: result.data.message });
    await load();
  }

  async function decideAdjustment(adjustmentId, decision) {
    setBusy(true);
    setNotice(null);

    const rejectionReason =
      decision === "reject"
        ? window.prompt("Motif du refus (obligatoire, 5 caractères minimum)") ?? ""
        : undefined;

    const result = await call(`/api/admin/wallet/adjustments/${adjustmentId}`, {
      method: "POST",
      body: JSON.stringify({ decision, rejectionReason }),
    });

    setBusy(false);

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      return;
    }

    setNotice({ type: "success", text: result.data.message });
    await load();
  }

  async function submitAdjustment() {
    setBusy(true);
    setNotice(null);

    const result = await call("/api/admin/wallet/adjustments", {
      method: "POST",
      body: JSON.stringify({
        walletId: adjustForm.walletId.trim(),
        accountKind: "available",
        direction: adjustForm.direction,
        amount: Number(adjustForm.amount),
        reason: adjustForm.reason,
        justification: adjustForm.justification,
      }),
    });

    setBusy(false);

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      return;
    }

    setAdjustForm({ walletId: "", direction: "credit", amount: "", reason: "", justification: "" });
    setNotice({ type: "success", text: result.data.message });
    await load();
  }

  /**
   * DÉSACTIVE le code PIN d'un utilisateur (sortie de secours).
   *
   * Changer un code PIN exige un code reçu par e-mail : sans accès à sa boîte, un
   * utilisateur ne peut plus rien changer. Cette action lève la protection, avec
   * un MOTIF ÉCRIT obligatoire, conservé dans le journal.
   */
  async function disableUserPin() {
    setBusy(true);
    setNotice(null);

    const result = await call("/api/admin/wallet/pin", {
      method: "POST",
      body: JSON.stringify({ userId: pinForm.userId.trim(), reason: pinForm.reason.trim() }),
    });

    setBusy(false);

    if (!result.ok) {
      setNotice({ type: "error", text: result.error });
      return;
    }

    setPinForm({ userId: "", reason: "" });
    setNotice({ type: "success", text: result.data.message });
    await load();
  }

  if (loading) return <p className="text-sm text-gray-500">Chargement du portefeuille…</p>;

  const pendingWithdrawals = data?.pendingWithdrawals ?? [];
  const pendingAdjustments = data?.pendingAdjustments ?? [];
  const openDisputes = data?.openDisputes ?? [];
  const riskEvents = data?.riskEvents ?? [];
  const auditTrail = data?.auditTrail ?? [];
  const webhooks = data?.recentWebhooks ?? [];

  return (
    <div className="flex flex-col gap-5">
      {notice && (
        <p
          className={`flex items-start gap-2 text-sm rounded-xl px-4 py-3 border ${
            notice.type === "success"
              ? "bg-green-50 border-green-200 text-green-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          <span className="material-icons text-base" aria-hidden="true">
            {notice.type === "success" ? "check_circle" : "error_outline"}
          </span>
          <span className="flex-1">{notice.text}</span>
        </p>
      )}

      <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4 text-xs text-orange-900">
        {data?.notice}
      </div>

      {/*
        MODE SIMULATION — l'interrupteur que l'administration cherchait.
        Sans agrégateur branché, c'est le SEUL moyen de recharger un solde et de
        tester le cycle complet (recharge → achat → retrait). Les opérations de test
        passent par le MÊME registre que les vrais paiements, avec des plafonds.
      */}
      {settingsForm && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-bold text-gray-900 mb-1 flex items-center gap-2">
            <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
              science
            </span>
            Mode simulation du portefeuille
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Aucun agrégateur de paiement n&apos;est encore branché : ce mode permet de créditer un
            solde de test et d&apos;enchaîner une commande, puis un retrait. Les montants simulés
            passent par le même registre que les vrais paiements et sont identifiables
            (références <span className="font-mono">SIM-…</span>) pour être purgés avant la mise en
            service.
          </p>

          {settings?.migrationRequired && (
            <p className="mb-4 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3">
              La table des réglages n&apos;existe pas encore : exécutez{" "}
              <span className="font-mono">prisma/sql/69_wallet_settings.sql</span>, puis rechargez
              cette page.
            </p>
          )}

          <label className="flex items-start gap-3 border rounded-xl px-4 py-3 cursor-pointer transition-colors mb-4 border-gray-200 hover:bg-gray-50">
            <input
              type="checkbox"
              checked={settingsForm.sandboxEnabled}
              disabled={settingsBusy || settings?.migrationRequired === true}
              onChange={(event) =>
                setSettingsForm((current) => ({ ...current, sandboxEnabled: event.target.checked }))
              }
              className="w-4 h-4 accent-orange-500 mt-0.5"
            />
            <span>
              <span className="block text-sm font-semibold text-gray-800">
                Activer le mode simulation
              </span>
              <span className="block text-xs text-gray-500">
                {settingsForm.sandboxEnabled
                  ? "ACTIF : les utilisateurs voient le bandeau et le bouton « Créditer (test) » sur leur portefeuille."
                  : "Inactif : aucune opération simulée n'est possible. Les vrais paiements ne sont pas concernés."}
              </span>
            </span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: "maxDeposit", label: "Plafond par dépôt simulé (FCFA)" },
              { key: "maxWithdrawal", label: "Plafond par retrait simulé (FCFA)" },
              { key: "maxDailyTotal", label: "Plafond quotidien par personne (FCFA)" },
              { key: "platformFeePercent", label: "Commission IBXpress sur une vente (%)" },
            ].map((field) => (
              <label key={field.key} className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-600">{field.label}</span>
                <input
                  type="number"
                  min="0"
                  value={settingsForm[field.key]}
                  disabled={settingsBusy}
                  onChange={(event) =>
                    setSettingsForm((current) => ({ ...current, [field.key]: event.target.value }))
                  }
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void saveSettings()}
              disabled={settingsBusy}
              className="px-4 py-2 bg-orange-500 text-white font-bold rounded-xl text-xs hover:bg-orange-600 disabled:opacity-50"
            >
              {settingsBusy ? "Enregistrement…" : "Enregistrer les réglages"}
            </button>
            {settings?.updatedAt && (
              <span className="text-[11px] text-gray-500">
                Dernière modification : {new Date(settings.updatedAt).toLocaleString("fr-FR")}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Désactivation du code PIN d'un utilisateur : sortie de secours TRACÉE */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="text-sm font-bold text-gray-900 mb-1">Code PIN du portefeuille d&apos;un utilisateur</h2>
        <p className="text-xs text-gray-500 mb-4">
          Le changement d&apos;un code PIN exige un code reçu par e-mail. Si un utilisateur n&apos;a
          plus accès à sa boîte, vous pouvez lever la protection ici — le motif est consigné dans le
          journal. Aucun code PIN n&apos;est lisible : cette action <strong>désactive</strong>, elle ne
          révèle rien.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={pinForm.userId}
            onChange={(event) => setPinForm({ ...pinForm, userId: event.target.value })}
            placeholder="Identifiant du compte (UUID)"
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono"
          />
          <input
            value={pinForm.reason}
            onChange={(event) => setPinForm({ ...pinForm, reason: event.target.value })}
            placeholder="Motif écrit (obligatoire, 10 caractères min.)"
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void disableUserPin()}
            disabled={busy || pinForm.userId.trim().length < 32 || pinForm.reason.trim().length < 10}
            className="px-4 py-2 bg-red-50 text-red-700 font-bold rounded-xl text-xs hover:bg-red-100 disabled:opacity-50"
          >
            {busy ? "Traitement…" : "Désactiver le code PIN"}
          </button>
        </div>
      </div>

      {/* Demande d'ajustement : jamais un mouvement direct */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Déposer une demande d&apos;ajustement</h2>
        <p className="text-xs text-gray-500 mb-4">
          Le motif est obligatoire. La demande reste en attente jusqu&apos;à l&apos;approbation
          d&apos;un AUTRE administrateur : c&apos;est ce qui rend impossible une correction
          silencieuse.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">
            Identifiant du portefeuille
            <input
              value={adjustForm.walletId}
              onChange={(event) => setAdjustForm({ ...adjustForm, walletId: event.target.value })}
              placeholder="uuid du portefeuille"
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </label>

          <label className="text-xs font-semibold text-gray-600">
            Sens
            <select
              value={adjustForm.direction}
              onChange={(event) => setAdjustForm({ ...adjustForm, direction: event.target.value })}
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-normal bg-white"
            >
              <option value="credit">Créditer le portefeuille</option>
              <option value="debit">Débiter le portefeuille</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-gray-600">
            Montant (FCFA)
            <input
              type="number"
              min="0"
              step="1"
              value={adjustForm.amount}
              onChange={(event) => setAdjustForm({ ...adjustForm, amount: event.target.value })}
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </label>

          <label className="text-xs font-semibold text-gray-600">
            Motif (obligatoire)
            <input
              value={adjustForm.reason}
              onChange={(event) => setAdjustForm({ ...adjustForm, reason: event.target.value })}
              placeholder="ex : remboursement litige ORD-1234"
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </label>
        </div>

        <label className="block text-xs font-semibold text-gray-600 mt-3">
          Justification détaillée (facultative)
          <textarea
            value={adjustForm.justification}
            onChange={(event) => setAdjustForm({ ...adjustForm, justification: event.target.value })}
            rows={2}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </label>

        <button
          type="button"
          onClick={submitAdjustment}
          disabled={busy || !adjustForm.walletId || !adjustForm.amount || !adjustForm.reason}
          className="mt-4 px-4 py-2.5 bg-orange-500 text-white font-bold rounded-xl text-sm disabled:opacity-50"
        >
          Déposer la demande (n&apos;applique rien)
        </button>
      </div>

      {/* Retraits en attente */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">
          Retraits en attente ({pendingWithdrawals.length})
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          « Payé » fait sortir les fonds de la plateforme ; « Échec » les rend au disponible du
          portefeuille. Dans les deux cas, le mouvement est inscrit au registre.
        </p>

        {pendingWithdrawals.length === 0 ? (
          <p className="text-sm text-gray-500">Aucune demande en attente.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {pendingWithdrawals.map((withdrawal) => (
              <div
                key={withdrawal.id}
                className="flex flex-wrap items-center gap-3 border border-gray-100 rounded-xl px-4 py-3"
              >
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-bold text-gray-900">
                    {formatAmount(Number(withdrawal.amount), String(withdrawal.currency ?? "XOF"))}
                    <span className="font-normal text-gray-500"> · {withdrawal.reference}</span>
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {withdrawal.method} · {withdrawal.destination_hint}
                  </p>
                </div>

                <span
                  className={`text-[11px] font-bold px-2 py-1 rounded-full ${
                    RISK_STYLES[withdrawal.risk_level] ?? "bg-gray-100 text-gray-700"
                  }`}
                >
                  risque {withdrawal.risk_level} ({withdrawal.risk_score})
                </span>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => settle(withdrawal.id, true)}
                    disabled={busy}
                    className="px-3 py-2 bg-green-600 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    Marquer payé
                  </button>
                  <button
                    type="button"
                    onClick={() => settle(withdrawal.id, false)}
                    disabled={busy}
                    className="px-3 py-2 border border-red-200 text-red-600 text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    Marquer en échec
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ajustements en attente de seconde approbation */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">
          Ajustements à approuver ({pendingAdjustments.length})
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          Approuver applique l&apos;écriture au registre. Si vous êtes le demandeur, l&apos;approbation
          vous sera refusée : elle exige une autre personne.
        </p>

        {pendingAdjustments.length === 0 ? (
          <p className="text-sm text-gray-500">Aucune demande en attente.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {pendingAdjustments.map((adjustment) => (
              <div key={adjustment.id} className="border border-gray-100 rounded-xl px-4 py-3">
                <p className="text-sm font-bold text-gray-900">
                  {adjustment.direction === "credit" ? "+" : "−"}
                  {formatAmount(adjustment.amount, adjustment.currency)}
                  <span className="font-normal text-gray-500"> · {adjustment.reference}</span>
                </p>
                <p className="text-[11px] text-gray-500">
                  Motif : {adjustment.reason}
                  {adjustment.justification ? ` — ${adjustment.justification}` : ""}
                </p>
                <p className="text-[11px] text-gray-400">
                  Portefeuille {adjustment.walletId.slice(0, 8)}… · demandé par{" "}
                  {adjustment.requestedBy ? adjustment.requestedBy.slice(0, 8) : "—"}
                  {adjustment.requestedIp ? ` · IP ${adjustment.requestedIp}` : ""}
                </p>

                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => decideAdjustment(adjustment.id, "approve")}
                    disabled={busy}
                    className="px-3 py-2 bg-green-600 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    Approuver et appliquer
                  </button>
                  <button
                    type="button"
                    onClick={() => decideAdjustment(adjustment.id, "reject")}
                    disabled={busy}
                    className="px-3 py-2 border border-gray-200 text-gray-600 text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    Refuser
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Litiges financiers ouverts */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-1">Litiges ouverts ({openDisputes.length})</h2>
        <p className="text-xs text-gray-500 mb-4">
          Les fonds concernés sont gelés (ni au vendeur, ni au client) jusqu&apos;à la décision.
          Aucun montant n&apos;est détruit : il est seulement immobilisé.
        </p>

        {openDisputes.length === 0 ? (
          <p className="text-sm text-gray-500">Aucun litige ouvert.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {openDisputes.map((dispute) => (
              <div key={dispute.id} className="border border-gray-100 rounded-xl px-4 py-3 text-sm">
                <p className="font-bold text-gray-900">
                  {formatAmount(Number(dispute.amount), String(dispute.currency ?? "XOF"))} ·{" "}
                  {dispute.reference}
                </p>
                <p className="text-[11px] text-gray-500">{dispute.reason}</p>
                <p className="text-[11px] text-gray-400">
                  Ouvert le{" "}
                  {dispute.created_at
                    ? new Date(String(dispute.created_at)).toLocaleString("fr-FR")
                    : "—"}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Risque + audit + webhooks : ce qui permet d'enquêter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-bold text-gray-900 mb-3">
            Alertes de risque ({riskEvents.length})
          </h2>
          {riskEvents.length === 0 ? (
            <p className="text-sm text-gray-500">Aucune alerte non résolue.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-[11px]">
              {riskEvents.map((event) => (
                <li key={event.id} className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      RISK_STYLES[event.severity] ?? "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {event.severity} ({event.score})
                  </span>
                  <span className="text-gray-600">
                    {event.kind} · {event.created_at ? new Date(String(event.created_at)).toLocaleString("fr-FR") : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 p-6">
          <h2 className="font-bold text-gray-900 mb-3">Webhooks reçus ({webhooks.length})</h2>
          {webhooks.length === 0 ? (
            <p className="text-sm text-gray-500">Aucun webhook reçu.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-[11px]">
              {webhooks.map((webhook) => (
                <li key={webhook.id} className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      webhook.signature_valid ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
                    }`}
                  >
                    {webhook.signature_valid ? "signé" : "signature invalide"}
                  </span>
                  <span className="text-gray-600">
                    {webhook.provider} · {webhook.process_result ?? "en attente"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <h2 className="font-bold text-gray-900 mb-3">
          Journal du portefeuille ({auditTrail.length})
        </h2>
        {auditTrail.length === 0 ? (
          <p className="text-sm text-gray-500">Aucune opération enregistrée.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-[11px]">
            {auditTrail.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-2 text-gray-600">
                <span className="font-bold text-gray-800">{entry.action}</span>
                <span className="text-gray-400">
                  {entry.created_at ? new Date(String(entry.created_at)).toLocaleString("fr-FR") : ""}
                </span>
                {entry.ip && <span className="text-gray-400">IP {entry.ip}</span>}
                <span className="text-gray-400">
                  {entry.actor_id ? `par ${String(entry.actor_id).slice(0, 8)}…` : "système"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
