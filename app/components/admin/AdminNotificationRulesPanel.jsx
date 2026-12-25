/**
 * IBXpress – Admin : RÈGLES DE NOTIFICATION (P5).
 *
 * Une ligne par événement métier :
 *  - événements CRITIQUES (paiement, sécurité) : verrouillés, non modifiables ;
 *  - les autres : push / cloche / e-mail, conservation en jours, activation.
 *
 * Une seule requête au chargement, une requête par enregistrement.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {notifyAdminResult} from "./AdminSaveFeedback";

import {
  loadAdminNotificationRules,
  updateAdminNotificationRule,
} from "../../lib/notifications/client";

const CATEGORY_LABELS = {
  commerce: "Commandes",
  delivery: "Livraison",
  payment: "Paiements",
  communication: "Messages",
  followed_sellers: "Vendeurs suivis",
  product_alerts: "Alertes produit",
  recommendations: "Recommandations",
  promotions: "Promotions",
  security: "Sécurité",
  account_kyc: "Compte et KYC",
  system: "Système",
  support: "Support",
};

const LEVEL_STYLES = {
  critical: "bg-red-100 text-red-700",
  transactional: "bg-amber-100 text-amber-700",
  marketing: "bg-emerald-100 text-emerald-700",
};

function ChannelBox({ label, checked, disabled, onChange }) {
  return (
    <label
      className={`flex items-center gap-1 text-[11px] ${disabled ? "text-gray-400" : "text-gray-600"}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3.5 w-3.5 rounded border-gray-300"
      />
      {label}
    </label>
  );
}

export default function AdminNotificationRulesPanel() {
  const [rules, setRules] = useState([]);
  const [available, setAvailable] = useState(true);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadAdminNotificationRules();
    setLoading(false);

    if (!result.ok) {
      setError(result.reason ?? "Chargement impossible.");
      return;
    }
    setError("");
    setRules(result.data?.rules ?? []);
    setAvailable(result.data?.available !== false);
    setNote(result.data?.message ?? "");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const rule of rules) {
      const list = map.get(rule.category) ?? [];
      list.push(rule);
      map.set(rule.category, list);
    }
    return [...map.entries()];
  }, [rules]);

  const patch = useCallback(async (rule, changes) => {
    setSaving(rule.eventKey);
    const result = await updateAdminNotificationRule({ eventKey: rule.eventKey, ...changes });
    setSaving("");

    if (!result.ok) {
      setError(result.reason ?? "Modification refusée.");
      return;
    }
    setError("");
    notifyAdminResult("Règle de notification enregistrée.");
    setRules((current) =>
      current.map((item) =>
        item.eventKey === rule.eventKey ? result.data.rule : item,
      ),
    );
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Règles de notification</h2>
          <p className="text-xs text-gray-500">
            {rules.length} événements · les événements critiques (paiement, sécurité) ne peuvent pas
            être désactivés.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
        >
          Actualiser
        </button>
      </div>

      {!available && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {note || "Table des règles absente : exécutez la migration 99."}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Chargement des règles…</p>
      ) : (
        grouped.map(([category, items]) => (
          <section key={category} className="rounded-2xl border border-gray-100 bg-white">
            <header className="flex items-center justify-between border-b border-gray-50 px-4 py-2">
              <h3 className="text-sm font-semibold text-gray-900">
                {CATEGORY_LABELS[category] ?? category}
              </h3>
              <span className="text-[11px] text-gray-400">{items.length}</span>
            </header>

            <ul className="divide-y divide-gray-50">
              {items.map((rule) => (
                <li key={rule.eventKey} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[11px] text-gray-800">{rule.eventKey}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          LEVEL_STYLES[rule.level] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {rule.level}
                      </span>
                      {rule.locked && (
                        <span className="rounded bg-gray-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          protégé
                        </span>
                      )}
                      {rule.overridden && (
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                          modifié
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {["in_app", "push", "email"].map((channel) => (
                      <ChannelBox
                        key={channel}
                        label={channel === "in_app" ? "Cloche" : channel === "push" ? "Push" : "E-mail"}
                        checked={rule.channels.includes(channel)}
                        disabled={rule.locked || saving === rule.eventKey}
                        onChange={(checked) =>
                          void patch(rule, {
                            channels: checked
                              ? [...new Set([...rule.channels, channel])]
                              : rule.channels.filter((item) => item !== channel),
                          })
                        }
                      />
                    ))}
                  </div>

                  <label className="flex items-center gap-1 text-[11px] text-gray-600">
                    Conservation
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      defaultValue={rule.retentionDays}
                      disabled={rule.locked || saving === rule.eventKey}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value) && value !== rule.retentionDays) {
                          void patch(rule, { retentionDays: value });
                        }
                      }}
                      className="w-16 rounded border border-gray-200 px-1 py-0.5 text-[11px] disabled:bg-gray-50"
                    />
                    jours
                  </label>

                  <button
                    type="button"
                    disabled={rule.locked || saving === rule.eventKey}
                    onClick={() => void patch(rule, { isEnabled: !rule.isEnabled })}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                      rule.locked
                        ? "cursor-not-allowed bg-gray-100 text-gray-400"
                        : rule.isEnabled
                          ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {rule.isEnabled ? "Active" : "Désactivée"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

