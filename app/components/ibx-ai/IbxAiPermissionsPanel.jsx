"use client";

/**
 * IBXpress – IBX AI : autorisations accordées par l'utilisateur (web).
 *
 * L'interface ne décide RIEN : elle affiche les groupes renvoyés par le serveur
 * (`GET /api/ibx-ai/permissions`, déjà filtrés par rôle) et enregistre les
 * choix (`PATCH`). Les mêmes droits sont revérifiés côté serveur avant chaque
 * outil : un interrupteur n'est jamais une simple décoration.
 */

import { useCallback, useEffect, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

async function callApi(method, body) {
  const token = await getAccessToken();
  const response = await fetch("/api/ibx-ai/permissions", {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || "Autorisations indisponibles pour le moment.");
  }
  return payload.data;
}

function Toggle({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-orange-500" : "bg-gray-300"
      }`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
          checked ? "left-[18px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

export default function IbxAiPermissionsPanel({ open, onClose }) {
  const [state, setState] = useState({ loading: false, data: null, error: "" });
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      setState({ loading: false, data: await callApi("GET"), error: "" });
    } catch (error) {
      setState({
        loading: false,
        data: null,
        error: error instanceof Error ? error.message : "Autorisations indisponibles.",
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  const save = useCallback(
    async (patch, key) => {
      setBusy(key);
      try {
        const data = await callApi("PATCH", patch);
        setState({ loading: false, data, error: "" });
      } catch (error) {
        setState((current) => ({
          ...current,
          error: error instanceof Error ? error.message : "Enregistrement impossible.",
        }));
        await load();
      } finally {
        setBusy("");
      }
    },
    [load],
  );

  if (!open) return null;

  const data = state.data;
  const groups = data?.groups ?? [];

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2.5">
          <p className="text-[12.5px] font-extrabold text-gray-900">
            Autorisations de l&apos;assistant
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
            aria-label="Fermer"
          >
            <span className="material-icons text-[18px]">close</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <p className="text-[10.5px] leading-4 text-gray-500">
            Vous pouvez autoriser IBX AI à utiliser certaines fonctionnalités de votre compte.
            Vous gardez le contrôle : les actions sensibles demandent toujours votre
            confirmation.
          </p>

          {state.error ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10.5px] text-amber-900">
              {state.error}
            </p>
          ) : null}

          {state.loading && !data ? (
            <p className="py-6 text-center text-[11px] text-gray-400">Chargement…</p>
          ) : null}

          {data ? (
            <>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-orange-100 bg-orange-50/60 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold text-orange-900">
                    Autoriser IBX AI à utiliser les fonctionnalités de mon compte
                  </p>
                  <p className="text-[9.5px] text-orange-700/80">
                    Désactivé : l&apos;assistant ne peut plus utiliser vos outils.
                  </p>
                </div>
                <Toggle
                  label="Autorisation générale"
                  checked={data.assistantEnabled === true}
                  disabled={busy === "assistant"}
                  onChange={(value) => void save({ assistantEnabled: value }, "assistant")}
                />
              </div>

              {groups.map((group) => (
                <div key={group.id} className="mt-2.5">
                  <p className="text-[10.5px] font-extrabold text-gray-800">{group.label}</p>
                  <p className="text-[9.5px] leading-3 text-gray-400">{group.description}</p>
                  <ul className="mt-1 flex flex-col gap-1">
                    {group.items.map((item) => (
                      <li
                        key={item.key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-2 py-1.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10.5px] font-semibold text-gray-700">
                            {item.label}
                          </p>
                          <p className="truncate text-[9px] text-gray-400">{item.hint}</p>
                        </div>
                        <Toggle
                          label={item.label}
                          checked={data.grants?.[item.key] === true}
                          disabled={busy === item.key || data.assistantEnabled !== true}
                          onChange={(value) =>
                            void save({ grants: { [item.key]: value } }, item.key)
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <p className="mt-3 text-[9.5px] leading-4 text-gray-400">
                Ces autorisations sont enregistrées sur le serveur et vérifiées à chaque
                opération. Les actions qui modifient vos données restent soumises à votre
                confirmation.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
