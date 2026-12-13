"use client";

import { useEffect, useState } from "react";
import { fetchChatPairHistory } from "../../lib/chat/client";

const date = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const amount = (value, currency) => new Intl.NumberFormat("fr-FR").format(value) + " " + (currency === "XOF" ? "FCFA" : currency);

export default function ChatHistoryBanner({ conversationId, canOpenOrder }) {
  const [history, setHistory] = useState(null);

  useEffect(() => {
    let active = true;
    void fetchChatPairHistory(conversationId).then((result) => {
      if (active && result.ok) setHistory(result.data?.history ?? null);
    }).catch(() => {});
    return () => { active = false; };
  }, [conversationId]);

  if (!history?.orders) return null;
  return (
    <details className="relative mx-3 mb-1 rounded-xl border border-orange-100 bg-orange-50/90 px-3 py-2 text-xs text-slate-800">
      <summary className="cursor-pointer font-semibold">
        {history.orders} {history.orders === 1 ? "commande" : "commandes"} · {amount(history.totalSpent, history.currency)}
        {history.lastOrderAt && <span className="ml-2 inline-block whitespace-nowrap text-slate-600">{date.format(new Date(history.lastOrderAt))}</span>}
      </summary>
      <ul className="mt-2 divide-y divide-orange-100">
        {history.items.map((item, index) => (
          <li key={item.orderId + "-" + index} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 py-1.5">
            <time className="whitespace-nowrap text-slate-600" dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time>
            {canOpenOrder ? <a className="underline" href={"/orders/" + encodeURIComponent(item.orderId)}>
              {item.quantity} × {item.productName}{item.variantLabel && " · " + item.variantLabel}
            </a> : <span>{item.quantity} × {item.productName}{item.variantLabel && " · " + item.variantLabel}</span>}
            <span className="whitespace-nowrap font-semibold">{amount(item.totalPrice, history.currency)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
