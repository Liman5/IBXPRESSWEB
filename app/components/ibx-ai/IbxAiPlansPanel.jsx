"use client";

/**
 * IBXpress – IBX AI : achat d'un forfait avec le Wallet IBX (web).
 *
 * Ce panneau est un simple AFFICHAGE : le prix, les crédits, la durée et le
 * solde viennent du serveur (`GET /api/ibx-ai/subscription/purchase`). L'achat
 * lui-même (`POST`) est idempotent grâce à `requestKey`, conservée entre les
 * tentatives pour empêcher tout double débit.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";

function formatXof(value) {
  if (value === null || value === undefined) return "—";
  return `${Number(value).toLocaleString("fr-FR")} FCFA`;
}

/** Clé stable par INTENTION d'achat (pas par tentative). */
function newRequestKey(code) {
  return `web-${code}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Avantages RÉELS affichables (clés = `IBX_AI_FEATURES` du serveur). */
const FEATURE_CARDS = [
  { key: "chat", label: "Assistant illimité", icon: "forum" },
  { key: "search", label: "Recherche produits", icon: "search" },
  { key: "product_draft", label: "Fiches produit", icon: "edit_note" },
  { key: "product_publish", label: "Publication", icon: "publish" },
  { key: "chat_send", label: "Réponse client", icon: "send" },
  { key: "invoices", label: "Factures", icon: "receipt_long" },
  { key: "image_edit", label: "Retouche photo", icon: "auto_fix_high" },
  { key: "image_generate", label: "Visuels IA", icon: "image" },
  { key: "advanced_model", label: "Analyse avancée", icon: "psychology" },
];

export default function IbxAiPlansPanel({ open, onClose, onPurchased }) {
  const [state, setState] = useState({ loading: false, data: null, error: "" });
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  /** Popup de confirmation : rempli UNIQUEMENT par la réponse du serveur. */
  const [success, setSuccess] = useState(null);
  const pendingKey = useRef(null);

  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/ibx-ai/subscription/purchase", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Forfaits indisponibles pour le moment.");
      }
      setState({ loading: false, data: payload.data, error: "" });
    } catch (error) {
      setState({
        loading: false,
        data: null,
        error: error instanceof Error ? error.message : "Forfaits indisponibles.",
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  const buy = useCallback(
    async (code) => {
      setBusy(code);
      setMessage("");
      /* La clé ne change qu'après un succès : un retry ne peut pas re-débiter. */
      const requestKey =
        pendingKey.current && pendingKey.current.code === code
          ? pendingKey.current.key
          : newRequestKey(code);
      pendingKey.current = { code, key: requestKey };

      try {
        const token = await getAccessToken();
        const response = await fetch("/api/ibx-ai/subscription/purchase", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ planCode: code, requestKey }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.ok) {
          throw new Error(payload?.error || "Achat impossible pour le moment.");
        }
        pendingKey.current = null;
        setMessage(payload.data?.message ?? "Forfait activé.");
        /*
         * POPUP : on n'affiche la confirmation qu'APRÈS la réponse du serveur,
         * avec les chiffres EXACTS renvoyés par celui-ci (aucun succès optimiste).
         */
        const purchase = payload.data?.purchase;
        if (purchase) {
          const plan = payload.data?.access?.plan ?? null;
          setSuccess({
            planName: plan?.name ?? "Forfait IBX AI",
            amountXof: Number(purchase.amountXof ?? 0),
            creditsGranted: Number(purchase.creditsGranted ?? 0),
            durationDays: Number(purchase.durationDays ?? 0),
            availableAfter: Number(purchase.availableAfter ?? 0),
            dailyRequestLimit: Number(plan?.dailyRequestLimit ?? 0),
            features: plan?.features ?? {},
            replayed: purchase.replayed === true,
          });
        }
        await load();
        if (typeof onPurchased === "function") await onPurchased();
      } catch (error) {
        setMessage(
          error instanceof Error ? error.message : "Achat impossible pour le moment.",
        );
      } finally {
        setBusy("");
      }
    },
    [load, onPurchased],
  );

  const plans = state.data?.plans ?? [];
  const walletAvailable = state.data?.quote?.wallet?.available ?? null;
  const currentCode = useMemo(() => state.data?.access?.plan?.code ?? "", [state.data]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2.5">
          <div>
            <p className="text-[12.5px] font-extrabold text-gray-900">Forfaits IBX AI</p>
            <p className="text-[10px] text-gray-400">
              Paiement uniquement avec votre Wallet IBX.
            </p>
          </div>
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
          {walletAvailable !== null ? (
            <div className="mb-2 flex items-center justify-between rounded-xl border border-orange-100 bg-orange-50/70 px-2.5 py-2">
              <span className="flex items-center gap-1.5 text-[10.5px] font-semibold text-orange-900">
                <span className="material-icons text-[15px]" aria-hidden="true">
                  account_balance_wallet
                </span>
                Solde Wallet IBX
              </span>
              <span className="text-[11.5px] font-extrabold text-orange-900">
                {formatXof(walletAvailable)}
              </span>
            </div>
          ) : null}

          {state.loading && plans.length === 0 ? (
            <p className="py-6 text-center text-[11px] text-gray-400">Chargement des forfaits…</p>
          ) : null}

          {state.error ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2">
              <p className="text-[10.5px] text-amber-900">{state.error}</p>
              <button
                type="button"
                onClick={() => void load()}
                className="mt-1 text-[10.5px] font-bold text-amber-900 underline"
              >
                Réessayer
              </button>
            </div>
          ) : null}

          {message ? (
            <p className="mb-2 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[10.5px] text-emerald-800">
              {message}
            </p>
          ) : null}

          <ul className="flex flex-col gap-2">
            {plans.map((plan) => {
              const isCurrent = plan.code === currentCode;
              const price = Number(plan.priceXofMonth ?? 0);
              const affordable = walletAvailable === null || walletAvailable >= price;

              return (
                <li
                  key={plan.code}
                  className={`rounded-xl border px-2.5 py-2 ${
                    isCurrent ? "border-orange-200 bg-orange-50/50" : "border-gray-100 bg-white"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <p className="text-[12px] font-extrabold text-gray-900">{plan.name}</p>
                    {isCurrent ? (
                      <span className="rounded-full bg-orange-500 px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase text-white">
                        Actuel
                      </span>
                    ) : null}
                    <span className="ml-auto text-[11.5px] font-extrabold text-orange-600">
                      {price > 0 ? formatXof(price) : "Gratuit"}
                    </span>
                  </div>

                  <p className="mt-0.5 text-[10.5px] text-gray-500">
                    {plan.monthlyCredits} crédits/mois · {plan.dailyRequestLimit || "—"}{" "}
                    demande(s)/jour · {plan.durationDays || 30} jours
                  </p>
                  {plan.description ? (
                    <p className="mt-0.5 line-clamp-2 text-[10px] text-gray-400">
                      {plan.description}
                    </p>
                  ) : null}

                  {!isCurrent && price > 0 ? (
                    affordable ? (
                      <button
                        type="button"
                        onClick={() => void buy(plan.code)}
                        disabled={busy.length > 0}
                        className="mt-1.5 w-full rounded-full bg-orange-500 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-orange-600 disabled:opacity-60"
                      >
                        {busy === plan.code ? "Achat en cours…" : "Choisir ce forfait"}
                      </button>
                    ) : (
                      <a
                        href="/wallet"
                        className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 py-1.5 text-[10.5px] font-bold text-orange-800"
                      >
                        <span className="material-icons text-[14px]" aria-hidden="true">
                          add_card
                        </span>
                        Solde insuffisant — recharger le Wallet
                      </a>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>

          <p className="mt-3 text-[9.5px] leading-4 text-gray-400">
            Le montant est débité de votre Wallet IBX disponible. Aucun prélèvement
            automatique : vous choisissez chaque forfait. Les prix et quotas sont définis par
            IBXpress.
          </p>
        </div>
      </div>

      {/* POPUP premium : n'apparaît qu'après la réponse du serveur. */}
      {success ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex flex-col items-center gap-1 bg-gradient-to-br from-blue-400 via-indigo-400 to-pink-400 px-4 pb-4 pt-4 text-center">
              <span className="mb-0.5 flex items-center gap-1 rounded-full bg-white px-2 py-0.5">
                <span className="material-icons text-[12px] text-orange-700" aria-hidden="true">
                  workspace_premium
                </span>
                <span className="text-[8px] font-extrabold uppercase tracking-wide text-orange-800">
                  {success.replayed ? "Déjà actif" : "Premium actif"}
                </span>
              </span>
              <span className="material-icons text-[34px] text-white" aria-hidden="true">
                check_circle
              </span>
              <p className="text-[17px] font-extrabold text-white">{success.planName}</p>
              <p className="text-[10px] text-white/90">
                {success.replayed
                  ? "Aucun nouveau débit n'a été effectué."
                  : `${formatXof(success.amountXof)} débités de votre Wallet IBX.`}
              </p>
            </div>

            <div className="max-h-[46vh] overflow-y-auto px-3.5 py-3">
              {/* Solde Wallet : débité + restant (valeurs serveur). */}
              <div className="flex items-center rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2">
                <div className="flex-1">
                  <p className="text-[9px] font-bold text-gray-500">Débité</p>
                  <p className="text-[12px] font-extrabold text-gray-800">
                    {success.replayed ? "0 FCFA" : formatXof(success.amountXof)}
                  </p>
                </div>
                <span className="mx-2 h-7 w-px self-stretch bg-orange-200" />
                <div className="flex-1">
                  <p className="text-[9px] font-bold text-gray-500">Solde Wallet</p>
                  <p className="text-[13px] font-extrabold text-orange-800">
                    {formatXof(success.availableAfter)}
                  </p>
                </div>
              </div>

              <p className="mb-1.5 mt-3 text-[11px] font-extrabold text-gray-900">
                Vos avantages
              </p>
              {/* Carrousel horizontal des avantages réellement débloqués. */}
              <div className="flex snap-x gap-2 overflow-x-auto pb-1">
                <div className="min-w-[92px] snap-start rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-2">
                  <span className="material-icons text-[16px] text-orange-700" aria-hidden="true">
                    bolt
                  </span>
                  <p className="text-[15px] font-extrabold text-gray-900">
                    {success.creditsGranted.toLocaleString("fr-FR")}
                  </p>
                  <p className="text-[9px] font-semibold text-gray-500">crédits ajoutés</p>
                </div>
                <div className="min-w-[92px] snap-start rounded-xl border border-gray-100 bg-gray-50 px-2.5 py-2">
                  <span className="material-icons text-[16px] text-blue-600" aria-hidden="true">
                    event_repeat
                  </span>
                  <p className="text-[15px] font-extrabold text-gray-900">
                    {success.durationDays}
                  </p>
                  <p className="text-[9px] font-semibold text-gray-500">jours de validité</p>
                </div>
                <div className="min-w-[92px] snap-start rounded-xl border border-gray-100 bg-gray-50 px-2.5 py-2">
                  <span className="material-icons text-[16px] text-blue-600" aria-hidden="true">
                    speed
                  </span>
                  <p className="text-[15px] font-extrabold text-gray-900">
                    {success.dailyRequestLimit || "∞"}
                  </p>
                  <p className="text-[9px] font-semibold text-gray-500">demandes / jour</p>
                </div>
                {FEATURE_CARDS.filter((card) => success.features?.[card.key] === true).map(
                  (card) => (
                    <div
                      key={card.key}
                      className="min-w-[92px] snap-start rounded-xl border border-gray-100 bg-gray-50 px-2.5 py-2"
                    >
                      <span
                        className="material-icons text-[16px] text-blue-600"
                        aria-hidden="true"
                      >
                        {card.icon}
                      </span>
                      <p className="text-[10px] font-extrabold text-emerald-600">Inclus</p>
                      <p className="text-[9px] font-semibold text-gray-500">{card.label}</p>
                    </div>
                  ),
                )}
              </div>

              <p className="mt-2.5 text-[9px] leading-4 text-gray-400">
                Votre forfait est actif immédiatement. IBX AI reste soumis à vos autorisations et
                vous confirmez toujours les actions sensibles.
              </p>
            </div>

            <div className="px-3 pb-3 pt-1">
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="w-full rounded-full bg-orange-500 py-2.5 text-[12px] font-extrabold text-white transition hover:bg-orange-600"
              >
                Continuer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
