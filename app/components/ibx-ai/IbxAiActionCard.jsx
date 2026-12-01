"use client";

/**
 * IBXpress – IBX AI : carte d'action à approuver.
 *
 * Affiche le CONTENU EXACT qui sera exécuté (produit, message, facture) et le
 * coût en crédits. Rien n'est envoyé au serveur avant un clic explicite sur
 * « Confirmer » : l'empreinte (`payloadHash`) garantit que ce qui est approuvé
 * est exactement ce qui a été affiché.
 */

const TOOL_TITLES = {
  "products.publish": "Publier la fiche produit",
  "chat.send": "Envoyer la réponse au client",
  "invoices.create": "Créer la facture",
};

function formatXof(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${Math.trunc(amount).toLocaleString("fr-FR")} FCFA` : "—";
}

/** Aperçu du contenu selon le type d'action. */
function ActionPreview({ action }) {
  const payload = action.payload ?? {};

  if (action.tool === "products.publish") {
    return (
      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
        <div className="sm:col-span-2">
          <dt className="text-gray-400">Titre</dt>
          <dd className="font-bold text-gray-800">{String(payload.name ?? "—")}</dd>
        </div>
        <div>
          <dt className="text-gray-400">Prix</dt>
          <dd className="font-bold text-gray-800">{formatXof(payload.price)}</dd>
        </div>
        <div>
          <dt className="text-gray-400">Stock</dt>
          <dd className="font-bold text-gray-800">{String(payload.stock ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-gray-400">Catégorie</dt>
          <dd className="font-bold text-gray-800">{String(payload.category ?? "—")}</dd>
        </div>
        {payload.description ? (
          <div className="sm:col-span-2">
            <dt className="text-gray-400">Description</dt>
            <dd className="text-gray-700">{String(payload.description).slice(0, 300)}</dd>
          </div>
        ) : null}
      </dl>
    );
  }

  if (action.tool === "chat.send") {
    return (
      <div className="mt-2 rounded-xl border border-gray-100 bg-white p-2.5">
        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
          Destinataire : client du fil {String(payload.conversationId ?? "").slice(0, 8)}
        </p>
        <p className="mt-1 whitespace-pre-line text-[11.5px] leading-5 text-gray-800">
          {String(payload.body ?? "")}
        </p>
      </div>
    );
  }

  if (action.tool === "invoices.create") {
    return (
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
        <div>
          <dt className="text-gray-400">Commande</dt>
          <dd className="font-bold text-gray-800">
            #{String(payload.orderId ?? "").slice(0, 8).toUpperCase()}
          </dd>
        </div>
        <div>
          <dt className="text-gray-400">Conversation</dt>
          <dd className="font-bold text-gray-800">
            {String(payload.conversationId ?? "").slice(0, 8)}
          </dd>
        </div>
        <p className="col-span-2 text-[10px] text-gray-400">
          Les montants seront lus dans la commande réelle : aucun montant n&apos;est saisi ici.
        </p>
      </dl>
    );
  }

  return null;
}

export default function IbxAiActionCard({ action, busy, onApprove, onReject }) {
  const title = TOOL_TITLES[action.tool] ?? "Action à confirmer";
  const credits = Number(action.creditEstimate ?? 0);

  return (
    <div className="mt-2 rounded-2xl border border-orange-200 bg-orange-50/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="material-icons text-[16px] text-orange-600" aria-hidden="true">
          task_alt
        </span>
        <p className="text-[12px] font-extrabold text-orange-800">{title}</p>
        <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-orange-700">
          {credits} crédit{credits > 1 ? "s" : ""}
        </span>
      </div>

      <ActionPreview action={action} />

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onApprove(action)}
          disabled={busy}
          className="rounded-xl bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
        >
          {busy ? "Exécution…" : "Confirmer"}
        </button>
        <button
          type="button"
          onClick={() => onReject(action)}
          disabled={busy}
          className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-600 disabled:opacity-50"
        >
          Refuser
        </button>
        <span className="self-center text-[10px] text-gray-400">
          Rien n&apos;est exécuté avant votre confirmation.
        </span>
      </div>
    </div>
  );
}
