"use client";

/**
 * IBXpress – IBX AI : ASSISTANT DE BOUTIQUE (côté vendeur).
 *
 * CE QU'IL FAIT
 *   Il répond à partir des chiffres RÉELS de la boutique connectée : produits, vues,
 *   commandes, unités vendues, ruptures, note moyenne. Le serveur renvoie AUSSI ces
 *   chiffres avec la réponse — le vendeur peut donc les vérifier ligne par ligne.
 *
 * CE QU'IL NE FAIT PAS
 *   Il n'estime aucun indicateur absent : ceux que la plateforme ne sait pas encore
 *   fournir sont annoncés « non disponible » (liste renvoyée par le serveur). Et la
 *   boutique interrogée vient de la SESSION, jamais d'un choix de l'écran.
 */

import { useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import AiStatusPill, { useAiStatus } from "./AiStatusPill";

/** Questions de départ : elles portent sur des chiffres que la plateforme connaît. */
const SUGGESTED = [
  "Comment va ma boutique ?",
  "Pourquoi mes ventes diminuent ?",
  "Quels produits marchent le mieux ?",
  "Que dois-je réapprovisionner ?",
];

function Fact({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11px]">
      <span className="text-gray-500">{label}</span>
      <span className="font-semibold text-gray-800">{value}</span>
    </div>
  );
}

export default function AiSellerAssistantPanel() {
  const { status } = useAiStatus();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState("");

  const aiReady = status?.enabled === true && (status?.providers?.length ?? 0) > 0;

  async function ask(text) {
    const value = String(text ?? "").trim();
    if (value.length === 0) {
      setError("Écrivez votre question, ou choisissez une suggestion.");
      return;
    }

    setBusy(true);
    setError("");
    setAnswer(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/ai/seller-assistant", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: value, surface: "web" }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        setError(payload?.error || "L'assistant n'a pas pu répondre.");
        return;
      }

      const data = payload.data ?? null;
      setAnswer(data);
      if (data?.status !== "ok" || !data?.text) {
        setError(data?.reason || "Aucune réponse n'a pu être produite.");
      }
    } catch {
      setError("Serveur injoignable.");
    } finally {
      setBusy(false);
    }
  }

  const facts = answer?.facts ?? null;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-bold text-gray-900">
            <span className="ai-star material-icons text-orange-500" style={{ fontSize: "18px" }} aria-hidden="true">
              auto_awesome
            </span>
            Assistant de boutique
          </h2>
          <p className="mt-0.5 text-[11px] text-gray-500">
            Réponses fondées sur VOS chiffres réels. Un indicateur que la plateforme ne fournit pas
            encore est annoncé comme indisponible — jamais inventé.
          </p>
        </div>
        <AiStatusPill status={status} task="seller_assistant" />
      </div>

      <div className="flex flex-wrap gap-2">
        {SUGGESTED.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setQuestion(item);
              void ask(item);
            }}
            disabled={busy}
            className="px-3 py-1.5 rounded-full border border-orange-200 bg-orange-50 text-[11px] font-bold text-orange-700 hover:bg-orange-100 transition-colors disabled:opacity-50"
          >
            {item}
          </button>
        ))}
      </div>

      <textarea
        rows={2}
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        disabled={busy}
        placeholder="Ex. : comment va ma boutique cette semaine ?"
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
      />

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => void ask(question)}
          disabled={busy}
          className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold disabled:opacity-50"
        >
          {busy ? "IBX AI analyse…" : "Demander"}
        </button>
        {!aiReady && (
          <span className="text-[11px] text-gray-500">
            L&apos;IA est coupée : activez-la dans /admin &gt; Centre de contrôle IA.
          </span>
        )}
      </div>

      {error && <p className="text-[11px] text-red-600">{error}</p>}

      {answer?.text && (
        <div className="rounded-xl border border-gray-200 bg-white p-3">
          <p className="text-[12px] text-gray-800 leading-relaxed whitespace-pre-line">{answer.text}</p>
        </div>
      )}

      {facts && (
        <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 flex flex-col gap-1">
          <p className="text-[11px] font-bold text-gray-700 mb-1">Vos chiffres (vérifiables)</p>

          <Fact label="Produits publiés" value={`${facts.activeProducts} / ${facts.totalProducts}`} />
          <Fact label="En rupture" value={String(facts.outOfStock)} />
          <Fact label="Vues cumulées" value={facts.views === null ? "non disponible" : String(facts.views)} />
          <Fact
            label="Commandes"
            value={`${facts.ordersCount} (dont ${facts.pendingOrders} en attente)`}
          />
          <Fact label="Unités vendues" value={String(facts.unitsSold)} />
          <Fact
            label="Chiffre d'affaires"
            value={facts.revenue === null ? "non disponible" : `${facts.revenue} FCFA`}
          />
          <Fact
            label="Note moyenne"
            value={facts.rating === null ? "aucun avis" : facts.rating.toFixed(1)}
          />

          {facts.topProducts.length > 0 && (
            <>
              <p className="text-[11px] font-bold text-gray-700 mt-2">Produits les plus vendus</p>
              {facts.topProducts.map((product) => (
                <p key={product.name} className="text-[11px] text-gray-700">
                  • {product.name} — {product.sold} vendu(s)
                  {product.views === null ? "" : `, ${product.views} vue(s)`}
                  {product.stock <= 0 ? " · rupture" : ""}
                </p>
              ))}
            </>
          )}

          {facts.unavailable.length > 0 && (
            <p className="text-[10px] text-amber-700 mt-2">
              Non disponible sur la plateforme : {facts.unavailable.join(", ")}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
