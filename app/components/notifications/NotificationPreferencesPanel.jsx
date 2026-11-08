"use client";

/**
 * IBXpress – Profil : PREFERES DE NOTIFICATION (web).
 *
 * Liste les catégories que l'utilisateur peut régler lui-même :
 *   - « Cloche » = notification dans l'application ;
 *   - « Push »   = notification sur le téléphone.
 *
 * Ajoute la plage de silence « Ne pas déranger » (P8, 21 h → 8 h par défaut) :
 * la push attend la fin de la plage, la cloche continue de tout conserver et
 * les paiements / sécurité passent TOUJOURS.
 *
 * Paiements et sécurité sont affichés VERROUILLÉS (toujours actifs) : c'est une
 * règle serveur, l'interface ne fait que l'expliquer.
 */

import { useCallback, useEffect, useState } from "react";

import {
  loadNotificationPreferences,
  saveNotificationPreference,
  saveQuietHours,
} from "../../lib/notifications/client";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Décalage local du navigateur en minutes (UTC+1 → 60). */
function browserOffsetMinutes() {
  const offset = new Date().getTimezoneOffset();
  return Number.isFinite(offset) ? -offset : 0;
}

function Toggle({ checked, disabled, onChange, label }) {
  return (
    <label
      className={`relative inline-flex items-center ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
      title={disabled ? "Toujours activé" : label}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only peer"
        aria-label={label}
      />
      <span className="w-11 h-6 bg-gray-200 peer-checked:bg-orange-500 rounded-full transition-colors relative after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:w-5 after:h-5 after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

export default function NotificationPreferencesPanel() {
  const [categories, setCategories] = useState([]);
  const [quietHours, setQuietHours] = useState(null);
  const [quietAvailable, setQuietAvailable] = useState(true);
  const [available, setAvailable] = useState(true);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadNotificationPreferences();
    setLoading(false);

    if (!result.ok) {
      setError(result.reason ?? "Chargement impossible.");
      return;
    }
    setError("");
    setCategories(result.data?.categories ?? []);
    setQuietHours(result.data?.quietHours ?? null);
    setQuietAvailable(result.data?.quietHoursAvailable !== false);
    setAvailable(result.data?.available !== false);
    setNote(result.data?.message ?? "");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (row, channel, enabled) => {
    setBusy(`${row.category}:${channel}`);

    /* Mise à jour optimiste : l'interrupteur répond immédiatement. */
    setCategories((current) =>
      current.map((item) =>
        item.category === row.category
          ? channel === "push"
            ? { ...item, pushEnabled: enabled }
            : { ...item, inAppEnabled: enabled }
          : item,
      ),
    );

    const result = await saveNotificationPreference({
      category: row.category,
      channel,
      enabled,
    });
    setBusy("");

    if (!result.ok) {
      setError(result.reason ?? "Préférence refusée.");
      void load(); // on revient à l'état réel du serveur
      return;
    }

    setError("");
    setSavedAt(new Date().toLocaleTimeString("fr-FR"));
    setCategories(result.data?.categories ?? []);
  }, [load]);

  /* « Ne pas déranger » : enregistrement immédiat, retour arrière si refusé. */
  const saveQuiet = useCallback(
    async (patch) => {
      if (!quietHours) return;

      const next = { ...quietHours, ...patch };
      setQuietHours(next);
      setBusy("quiet");

      const result = await saveQuietHours({
        enabled: next.enabled,
        startHour: next.startHour,
        endHour: next.endHour,
        offsetMinutes: browserOffsetMinutes(),
      });
      setBusy("");

      if (!result.ok) {
        setError(result.reason ?? "Réglage refusé.");
        void load(); // on revient à l'état réel du serveur
        return;
      }

      setError("");
      setSavedAt(new Date().toLocaleTimeString("fr-FR"));
      if (result.data?.quietHours) setQuietHours(result.data.quietHours);
    },
    [quietHours, load],
  );

  if (loading) {
    return <p className="text-sm text-gray-500">Chargement de vos préférences…</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm text-gray-800">Notifications que je reçois</h3>
        {savedAt && <span className="text-[11px] text-emerald-600">Enregistré à {savedAt}</span>}
      </div>

      {!available && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {note || "Vos préférences ne peuvent pas encore être enregistrées."}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}

      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
        <span>Catégorie</span>
        <span>Cloche</span>
        <span>Push</span>
      </div>

      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100 bg-white">
        {categories.map((row) => (
          <li key={row.category} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-gray-800">{row.label}</span>
                {row.locked && (
                  <span className="rounded bg-gray-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    toujours actif
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">{row.description}</p>
            </div>

            <Toggle
              label={`Cloche — ${row.label}`}
              checked={row.inAppEnabled}
              disabled={row.locked || busy === `${row.category}:in_app`}
              onChange={(value) => void save(row, "in_app", value)}
            />
            <Toggle
              label={`Push — ${row.label}`}
              checked={row.pushEnabled}
              disabled={row.locked || busy === `${row.category}:push`}
              onChange={(value) => void save(row, "push", value)}
            />
          </li>
        ))}
      </ul>

      <p className="px-1 text-[11px] leading-relaxed text-gray-500">
        Les promotions sont limitées à 2 push par jour. Un événement de paiement ou de sécurité
        reste toujours notifié, même si tous les autres sont coupés.
      </p>
    </div>
  );
}

