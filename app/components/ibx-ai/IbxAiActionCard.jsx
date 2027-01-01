"use client";
import {useState} from "react";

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

/**
 * FICHE PRODUIT récapitulative (création ou modification) :
 * images réelles, prix, prix barré, stock, description et liste des changements.
 */
function ProductSheet({ action }) {
  const preview = action.preview;
  if (!preview || preview.kind !== "product") return null;

  const images = Array.isArray(preview.images) ? preview.images.filter(Boolean) : [];
  const main = preview.image || images[0] || "";
  const thumbs = images.filter((url) => url !== main).slice(0, 4);
  const changes = Array.isArray(action.changes) ? action.changes : [];
  const oldPrice = Number(preview.oldPrice ?? 0);

  return (
    <div className="mt-2 rounded-xl border border-gray-100 bg-white p-2.5">
      <div className="flex gap-2.5">
        {main ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={main}
            alt=""
            loading="lazy"
            className="h-16 w-16 shrink-0 rounded-lg border border-gray-100 object-cover"
          />
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300">
            <span className="material-icons text-[18px]">image</span>
          </span>
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-extrabold text-gray-900">
            {preview.name || "Sans titre"}
          </p>
          <p className="flex items-baseline gap-1.5">
            <span className="text-[11.5px] font-extrabold text-gray-900">
              {formatXof(preview.price)}
            </span>
            {oldPrice > Number(preview.price ?? 0) ? (
              <span className="text-[9.5px] text-gray-400 line-through">{formatXof(oldPrice)}</span>
            ) : null}
          </p>
          <p className="truncate text-[10px] text-gray-500">
            stock {Number(preview.stock ?? 0)}
            {preview.category ? ` · ${preview.category}` : ""}
          </p>
        </div>
      </div>

      {thumbs.length > 0 ? (
        <div className="mt-1.5 flex gap-1">
          {thumbs.map((url) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={url}
              src={url}
              alt=""
              loading="lazy"
              className="h-8 w-8 rounded border border-gray-100 object-cover"
            />
          ))}
        </div>
      ) : null}

      {preview.description ? (
        <p className="mt-1.5 line-clamp-3 text-[10.5px] leading-4 text-gray-600">
          {preview.description}
        </p>
      ) : null}

      {changes.length > 0 ? (
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {changes.map((change) => (
            <li key={change} className="text-[10px] font-semibold text-orange-800">
              • {change}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function IbxAiActionCard({ action, busy, onApprove, onReject }) {
  const field=action.payload?.productId?(typeof action.payload.price==="number"?"price":typeof action.payload.stock_add==="number"?"stock_add":null):null;
  const [amount,setAmount]=useState(String(field?action.payload[field]:""));
  const [body,setBody]=useState(action.tool==="chat.send"?String(action.payload.body||""):null);
  const valid=body!==null?!!body.trim():!field||(Number.isSafeInteger(Number(amount))&&Number(amount)>0&&Number(amount)<=1_000_000_000);
  const priceBefore=Number(action.payload?.expected_price);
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

      <ProductSheet action={action} />
      <ActionPreview action={action} />
      {body!==null&&<label className="block py-2 text-xs font-bold">Message à envoyer<textarea className="mt-1 w-full rounded-xl border p-3 text-sm font-normal" rows={4} value={body} maxLength={2000} onChange={e=>setBody(e.target.value)}/><button type="button" onClick={()=>navigator.clipboard.writeText(body)}>Copier</button></label>}
      {field&&<label className="my-2 block text-xs font-bold text-slate-700">{field==="price"?"Nouveau prix (FCFA)":"Quantité à ajouter"}
        <input type="number" min={1} max={1000000000} value={amount} onChange={event=>setAmount(event.target.value)}
          className="mt-1 w-full rounded-xl border bg-white p-2 text-sm" disabled={busy}/>
        {field==="price"&&priceBefore>0&&valid&&<span className="block pt-1">Prix actuel {formatXof(priceBefore)} · variation {((Number(amount)/priceBefore-1)*100).toFixed(1)} %</span>}
        {field==="stock_add"&&valid&&Number.isFinite(Number(action.payload.expected_stock))&&<span className="block pt-1">Stock prévisionnel · {Number(action.payload.expected_stock)+Number(amount)}</span>}
      </label>}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onApprove(body!==null?{...action,edit:{body}}:field?{...action,edit:{[field]:Number(amount)}}:action)}
          disabled={busy||!valid}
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
