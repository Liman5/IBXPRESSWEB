"use client";

/**
 * IBXpress – IBX AI : atelier conversationnel (web).
 *
 * Ce composant ne contient AUCUNE logique métier : il affiche ce que le serveur
 * renvoie et transmet les intentions. L'identité, les droits, les crédits et les
 * actions autorisées sont décidés côté serveur (`/api/ibx-ai/**`).
 *
 * Fonctionnalités réellement branchées :
 *   * conversations (liste, création, renommage, suppression) ;
 *   * envoi d'un message et réponse de l'assistant (flux NDJSON) ;
 *   * cartes de données (produits, commandes, stock, ventes) ;
 *   * actions préparées à confirmer ou refuser ;
 *   * solde de crédits et coût des outils.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "../../lib/AuthContext";
import { useCart } from "../../lib/CartContext";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { VOICE_LANGUAGES, useVoiceInput } from "../../lib/ibx-ai/useVoiceInput";
import IbxAiActionCard from "./IbxAiActionCard";
import IbxAiPermissionsPanel from "./IbxAiPermissionsPanel";
import IbxAiPlanCard from "./IbxAiPlanCard";
import IbxAiProductSheet from "./IbxAiProductSheet";
import {Work,Simulator,Sales} from "./Agent"
import LiaMemory from "./LiaMemory";
import LiaWelcome from "./LiaWelcome";
import LiaRichText from "./LiaRichText";
import { activityLabel, conversationLanguages } from "../../lib/ibx-ai/preferences";
import IbxAiPlansPanel from "./IbxAiPlansPanel";

async function authHeaders(json = false) {
  const token = await getAccessToken();
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${token ?? ""}`,
  };
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}

/** Montant FCFA lisible : le montant vient du serveur, rien n'est recalculé ici. */
function xof(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${Math.trunc(amount).toLocaleString("fr-FR")} FCFA` : "—";
}

/** CHOIX STRUCTURÉS fournis par le SERVEUR (aucune heuristique côté client). */
function readOptions(payload) {
  if (!payload || typeof payload !== "object") return [];
  const direct = payload.kind === "options" && Array.isArray(payload.items) ? payload.items : null;
  const nested =
    payload.options && typeof payload.options === "object" ? payload.options.items : null;
  const list = direct ?? (Array.isArray(nested) ? nested : null);
  if (!list) return [];

  return list
    .filter((entry) => entry && typeof entry.label === "string" && typeof entry.value === "string")
    .slice(0, 8)
    .map((entry, index) => ({
      id: String(entry.id ?? index),
      label: String(entry.label),
      value: String(entry.value),
      actionType: typeof entry.actionType === "string" ? entry.actionType : "send_text",
      data: entry.data && typeof entry.data === "object" ? entry.data : null,
    }));
}

/**
 * Boutons de choix. `cart_add` / `checkout` sont traités par l'écran (panier LOCAL
 * puis caisse existante) ; tout le reste — `send_text`, `select_conversation`,
 * actionType inconnu — renvoie `value` comme un message.
 */
function OptionsBar({ payload, onSelect, onAction }) {
  const options = readOptions(payload);
  if (options.length === 0) return null;

  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {options.map((option, index) => (
        <button
          key={option.id}
          type="button"
          onClick={() => {
            if (onAction && onAction(option)) return;
            if (onSelect) onSelect(option.value);
          }}
          className="flex w-full items-center gap-2 rounded-xl border border-orange-200 bg-white px-3 py-2 text-left text-[11.5px] font-semibold text-gray-700 transition hover:border-orange-400 hover:bg-orange-50"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[10px] font-bold text-orange-600">
            {index + 1}
          </span>
          <span className="flex-1">{option.label}</span>
          <span className="material-icons text-[14px] text-gray-400" aria-hidden="true">
            chevron_right
          </span>
        </button>
      ))}
    </div>
  );
}

/** Petit bloc de données renvoyé par un outil (produits, commandes...). */
function DataCard({ payload, onSend, onSuggest, onEditProduct }) {
  if(payload?.kind==="benefit"&&["coupons","coins","affiliation"].includes(payload.section))return <Link className="block rounded-2xl bg-indigo-950 p-4 text-white" href={"/"+payload.section}><small>{payload.label}</small><strong className="block text-xl">{payload.value} →</strong></Link>
  if(payload?.kind==="simulator")return <Simulator/>
  if(payload?.kind==="conversations"&&Array.isArray(payload.items))return <section className="mt-3 grid gap-2"><form className="flex gap-2" onSubmit={e=>{e.preventDefault();const name=e.currentTarget.elements.query.value.trim();if(name)onSend("Rechercher un contact : "+name)}}><input name="query" maxLength={60} aria-label="Nom du client" placeholder="Nom du client" className="min-w-0 flex-1 rounded-xl border bg-white px-3 text-slate-900"/><button type="submit" className="rounded-xl bg-indigo-700 p-2 text-white">Rechercher</button></form>{!payload.items.length&&<p>Aucun résultat sur cette page.</p>}{payload.items.map((x,i)=><button key={x.id} type="button" onClick={()=>onSend("Écrire à "+(x.clientName||"ce client"),{kind:"contact",id:x.id})} className="flex items-center gap-3 rounded-2xl border border-indigo-100 bg-white p-3 text-left text-slate-900 hover:bg-indigo-50"><span className="rounded-full bg-indigo-100 p-3 text-indigo-800">{i+1}</span><span className="min-w-0 flex-1"><strong>{x.clientName||"Client"}</strong> · {x.dateLabel}<span className="block truncate text-xs">{x.preview}</span></span><b className="text-sm text-indigo-700">Écrire</b></button>)}{typeof payload.nextOffset==="number"&&<button type="button" className="rounded-xl bg-indigo-50 p-3 font-semibold text-indigo-800" onClick={()=>onSend("Contacts suivants")}>Contacts suivants →</button>}</section>
  if(payload?.kind==="ads_draft")return <div className="my-2 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm">
    <strong>IBXpress Ads · {payload.productName}</strong>
    {payload.template&&<p className="text-xs">Modèle suggéré · {payload.template}</p>}
    {Array.isArray(payload.offers)&&payload.offers.map(offer=><p key={offer.code} className="text-xs">{offer.label} · {offer.days} j · {xof(offer.price)}</p>)}
    {typeof payload.href==="string"&&payload.href.startsWith("/promotion?")&&<Link href={payload.href} className="mt-2 inline-flex rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white">Ouvrir le studio</Link>}
  </div>;
  if (!payload || !payload.kind) return null;

  /*
   * PRODUITS : cartes réelles (image, prix, boutique, stock) avec lien vers la
   * vraie fiche Marketplace. Les données viennent telles quelles de
   * `search.products` / `products.compare` — rien n'est recalculé ici.
   */
  if (payload.kind === "products" && Array.isArray(payload.items) && payload.items.length > 0) {
    return (
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {payload.items.slice(0, 6).map((item, index) => {
          const href =
            typeof item.url === "string" && item.url
              ? item.url
              : item.id
                ? `/marketplace/product/${item.id}`
                : null;
          const image = typeof item.image === "string" ? item.image : "";
          const extra = Array.isArray(item.images)
            ? item.images.filter((entry) => typeof entry === "string" && entry !== image)
            : [];
          const stock = Number(item.stock ?? 0);
          const available = item.available === undefined ? stock > 0 : item.available === true;
          const discount = Number(item.discountPercent ?? 0);
          const onSale = item.onSale === true || discount > 0;
          const rating = Number(item.rating ?? 0);
          const meta = [item.seller, available ? `stock ${stock}` : "rupture"]
            .filter(Boolean)
            .join(" · ");

          const body = (
            <>
              <span className="relative block shrink-0">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt=""
                    loading="lazy"
                    className="h-14 w-14 rounded-lg border border-gray-100 object-cover"
                  />
                ) : (
                  <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-gray-100 text-gray-300">
                    <span className="material-icons text-[18px]">image</span>
                  </span>
                )}
                {onSale ? (
                  <span className="absolute -left-1 -top-1 rounded-full bg-orange-500 px-1.5 py-0.5 text-[8px] font-extrabold text-white">
                    -{discount}%
                  </span>
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-bold text-gray-800">
                  {item.name ?? "Produit"}
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-[10.5px] font-extrabold text-gray-900">
                    {item.priceLabel ?? ""}
                  </span>
                  {onSale && item.oldPriceLabel ? (
                    <span className="text-[9px] text-gray-400 line-through">
                      {String(item.oldPriceLabel)}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-[9.5px] text-gray-400">
                  {meta}
                  {rating > 0 ? ` · ★ ${rating.toFixed(1)}` : ""}
                </span>
                {extra.length > 0 ? (
                  <span className="mt-1 flex items-center gap-1">
                    {extra.slice(0, 3).map((url) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={url}
                        src={url}
                        alt=""
                        loading="lazy"
                        className="h-5 w-5 rounded border border-gray-100 object-cover"
                      />
                    ))}
                  </span>
                ) : null}
              </span>
              <span className="material-icons shrink-0 text-[16px] text-gray-300">
                chevron_right
              </span>
            </>
          );

          const shell =
            "flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-2 py-1.5";

          return (
            <div key={String(item.id ?? index)} className="flex flex-col gap-1">
              {href ? (
                <Link
                  href={href}
                  className={`${shell} transition hover:border-orange-200 hover:bg-orange-50/40`}
                >
                  {body}
                </Link>
              ) : (
                <div className={shell}>{body}</div>
              )}
              {onEditProduct && payload.mine===true && item.id ? (
                <>
                <button
                  type="button"
                  onClick={() => onEditProduct(String(item.id))}
                  className="flex items-center justify-center gap-1 rounded-lg border border-orange-200 bg-orange-50 py-1 text-[10px] font-extrabold text-orange-800 transition hover:bg-orange-100"
                >
                  <span className="material-icons text-[13px]" aria-hidden="true">
                    edit
                  </span>
                  Modifier la fiche
                </button>
                <div className="flex flex-wrap gap-1 text-xs text-orange-800">
                  <button type="button" className="rounded border p-1" onClick={()=>onSuggest?.("Modifier le prix de « "+item.name+" » ("+item.id+").")}>Modifier le prix</button>
                  <button type="button" className="rounded border p-1" onClick={()=>onSuggest?.("Réapprovisionner « "+item.name+" » ("+item.id+").")}>Gérer le stock</button>
                  <Link className="rounded border p-1" href={"/promotion?product="+encodeURIComponent(item.id)}>Promouvoir</Link>
                </div>
                </>
              ) : null}
            </div>
          );
        })}
        {payload.comparison === true ? (
          <p className="col-span-full text-[9.5px] text-gray-400">
            Comparaison établie à partir des prix et stocks réels du catalogue.
          </p>
        ) : null}
        {payload.hasMore === true && onSend ? (
          <button
            type="button"
            onClick={() => onSend("Affiche plus de produits")}
            className="col-span-full mt-0.5 flex items-center justify-center gap-1 rounded-full border border-orange-200 bg-orange-50 py-1.5 text-[10.5px] font-extrabold text-orange-800 transition hover:bg-orange-100"
          >
            <span className="material-icons text-[15px]" aria-hidden="true">
              expand_more
            </span>
            Afficher plus de produits
          </button>
        ) : null}
      </div>
    );
  }

  /* Identité du compte connecté (`account.me`). */
  if (payload.kind === "account") {
    const rows = [
      ["Type de compte", payload.role],
      ["Nom", payload.displayName],
      ["Boutique", payload.shopName],
      ["Produits actifs", payload.products],
      ["Unités en stock", payload.stockUnits],
      ["Commandes", payload.orders],
      ["Référence", payload.accountRef],
    ].filter(([, value]) => value !== null && value !== undefined && value !== "");

    return (
      <div className="mt-2 grid gap-1 rounded-xl border border-gray-100 bg-white p-2 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={String(label)} className="flex items-baseline justify-between gap-2">
            <span className="text-[9.5px] font-semibold text-gray-400">{String(label)}</span>
            <span
              className={`truncate text-[10.5px] font-extrabold ${
                label === "Type de compte" ? "text-orange-600" : "text-gray-800"
              }`}
            >
              {String(value)}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (payload.kind === "shops" && Array.isArray(payload.items) && payload.items.length > 0) {
    return (
      <ul className="mt-2 flex flex-col gap-1.5">
        {payload.items.slice(0, 5).map((item, index) => {
          const href = typeof item.url === "string" && item.url ? item.url : null;
          const logo = typeof item.logo === "string" ? item.logo : "";
          const content = (
            <>
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logo}
                  alt=""
                  loading="lazy"
                  className="h-9 w-9 shrink-0 rounded-lg border border-gray-100 object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300">
                  <span className="material-icons text-[16px]">storefront</span>
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate text-[11px] font-bold text-gray-800">
                    {item.name ?? "Boutique"}
                  </span>
                  {item.verified === true ? (
                    <span className="material-icons text-[13px] text-orange-500">verified</span>
                  ) : null}
                </span>
                <span className="block truncate text-[9.5px] text-gray-400">
                  {Number(item.products ?? 0)} produit(s)
                  {Number(item.rating ?? 0) > 0
                    ? ` · ★ ${Number(item.rating).toFixed(1)}`
                    : ""}
                </span>
              </span>
            </>
          );

          return (
            <li key={String(item.id ?? index)}>
              {href ? (
                <Link
                  href={href}
                  className="flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-2 py-1.5 transition hover:border-orange-200"
                >
                  {content}
                </Link>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-2 py-1.5">
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  if(payload.kind==="sales"&&Array.isArray(payload.daily)){
    const bars=payload.daily.slice(-31),max=Math.max(1,...bars.map(x=>Number(x.revenue)||0));
    return <section className="mt-2 rounded-xl border border-indigo-100 bg-white p-3">
      <h3 className="text-sm font-bold">Performances de la boutique</h3>
      <p className="text-xs">Sur {payload.days} jours · {payload.orders} commandes · {xof(payload.revenue)}</p>
      {payload.partial&&<p className="text-xs text-amber-800">Résultat partiel. Le volume dépasse la limite de lecture.</p>}
      <Sales bars={bars}/>
    </section>
  }

  if (payload.kind === "categories" && Array.isArray(payload.items) && payload.items.length > 0) {
    return (
      <div className="mt-2 flex flex-wrap gap-1.5">
        {payload.items.slice(0, 12).map((item, index) => (
          <span
            key={String(item.name ?? index)}
            className="rounded-full border border-gray-100 bg-gray-50 px-2 py-0.5 text-[9.5px] font-bold text-gray-600"
          >
            {String(item.name ?? "")} · {Number(item.products ?? 0)}
          </span>
        ))}
      </div>
    );
  }

  if (payload.items && Array.isArray(payload.items) && payload.items.length > 0) {
    return (
      <ul className="mt-2 flex flex-col gap-1.5">
        {payload.items.slice(0, 6).map((item, index) => (
          <li
            key={`${item.id ?? index}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-white px-2.5 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-gray-700">
              {item.name ?? `#${item.reference ?? item.id}`}
            </span>
            <span className="shrink-0 text-[10.5px] font-bold text-orange-600">
              {item.priceLabel ?? item.totalLabel ?? (item.stock !== undefined ? `stock ${item.stock}` : "")}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (payload.kind === "sales") {
    return (
      <div className="mt-2 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-gray-100 bg-white p-2 text-center">
          <p className="text-[9px] uppercase tracking-wide text-gray-400">CA</p>
          <p className="text-[11.5px] font-extrabold text-gray-800">{payload.revenueLabel ?? "—"}</p>
        </div>
        <div className="rounded-xl border border-gray-100 bg-white p-2 text-center">
          <p className="text-[9px] uppercase tracking-wide text-gray-400">Commandes</p>
          <p className="text-[11.5px] font-extrabold text-gray-800">{payload.orders ?? 0}</p>
        </div>
        <div className="rounded-xl border border-gray-100 bg-white p-2 text-center">
          <p className="text-[9px] uppercase tracking-wide text-gray-400">Articles</p>
          <p className="text-[11.5px] font-extrabold text-gray-800">{payload.units ?? 0}</p>
        </div>
      </div>
    );
  }

  if (payload.kind === "orders_summary") {
    return (
      <p className="mt-2 text-[10.5px] font-semibold text-gray-500">
        {payload.totalLabel ?? ""} · {payload.lateCount ?? 0} commande(s) à surveiller
      </p>
    );
  }

  /* PANIER PROPOSÉ : prix et stock RÉELS ; l'ajout se fait par un bouton, jamais seul. */
  if (payload.kind === "cart_proposal" && Array.isArray(payload.items) && payload.items.length > 0) {
    const issues = Array.isArray(payload.issues)
      ? payload.issues.filter((entry) => typeof entry === "string")
      : [];

    return (
      <div className="mt-2 rounded-xl border border-gray-200 bg-white p-3">
        <p className="text-[11px] font-bold text-gray-800">Votre panier proposé</p>
        <div className="mt-2 flex flex-col gap-2">
          {payload.items.slice(0, 5).map((item, index) => (
            <div key={`${item.productId ?? index}-${index}`} className="flex items-center gap-2">
              {item.image ? (
                <img src={item.image} alt="" className="h-9 w-9 rounded-lg object-cover" />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100">
                  <span className="material-icons text-[14px] text-gray-400" aria-hidden="true">
                    image
                  </span>
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold text-gray-800">
                  {String(item.title ?? "Produit")}
                </span>
                <span className="block text-[10px] text-gray-500">
                  × {Number(item.qty ?? 1)} · {xof(item.price)}
                  {item.sellerName ? ` · ${String(item.sellerName)}` : ""}
                </span>
              </span>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2">
          <span className="text-[10.5px] font-bold text-gray-700">Sous-total</span>
          <span className="text-[11.5px] font-extrabold text-gray-900">
            {payload.subtotalLabel ?? xof(payload.subtotal)}
          </span>
        </div>
        {issues.length > 0 ? (
          <p className="mt-1 text-[10px] font-semibold text-amber-700">{issues.join(" · ")}</p>
        ) : null}
        <p className="mt-1 text-[9.5px] text-gray-400">
          Adresse, livraison et paiement se choisissent dans la caisse.
        </p>
      </div>
    );
  }

  /* AVIS CLIENTS : texte brut uniquement (aucun HTML, aucun lien exécuté). */
  if (payload.kind === "reviews") {
    const count = Number(payload.count ?? 0);
    const average = Number(payload.average ?? 0);
    const full = Math.max(0, Math.min(5, Math.round(average)));
    const reviews = Array.isArray(payload.items) ? payload.items : [];

    return (
      <div className="mt-2 rounded-xl border border-gray-200 bg-white p-3">
        <p className="text-[11px] font-bold text-gray-800">
          {payload.name ? String(payload.name) : "Avis clients"}
        </p>
        <p className="mt-1 flex items-center gap-2">
          <span className="text-[12px] font-extrabold text-amber-500">
            {"★".repeat(full)}
            {"☆".repeat(5 - full)}
          </span>
          <span className="text-[10px] text-gray-500">
            {average.toFixed(1)}/5 · {count} avis
          </span>
        </p>
        {reviews.length === 0 ? (
          <p className="mt-1 text-[10px] text-gray-500">Aucun commentaire écrit pour le moment.</p>
        ) : (
          <div className="mt-1.5 flex flex-col gap-1.5">
            {reviews.slice(0, 5).map((entry, index) => (
              <div key={`review-${index}`}>
                <p className="text-[10px] font-semibold text-gray-600">
                  {Number(entry.rating ?? 0)}/5{entry.date ? ` · ${String(entry.date)}` : ""}
                </p>
                <p className="text-[10.5px] text-gray-600">{String(entry.comment ?? "")}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
}

export default function IbxAiWorkspace() {
  const { user, loading } = useAuth() || {};

  const [creditState, setCreditState] = useState({ loading: true, data: null, error: "" });
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const cart = useCart();
  const router = useRouter();
  const [messages, setMessages] = useState([]);
  const [actions, setActions] = useState([]);
  const [temporary,setTemporary]=useState(false);
  const [language,setLanguage]=useState("auto");
  const [showOptions,setShowOptions]=useState(false);
  const [historyQuery,setHistoryQuery]=useState("");
  useEffect(()=>{if(user?.id)setLanguage(localStorage.getItem("lia-language-"+user.id)||"auto")},[user?.id]);
  const [draft, setDraft] = useState("");
  const [phase,setPhase]=useState({});const lastRequest=useRef(null)
  const [activity,setActivity]=useState(activityLabel(undefined));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  /**
   * ACTIONS STRUCTURÉES du parcours d'achat : ajout au panier LOCAL, puis caisse
   * existante. Aucun prix n'est transmis au serveur pour payer — /api/checkout
   * recalcule tout — et l'assistant ne déclenche jamais de paiement.
   */
  const handleOptionAction = useCallback(
    (option) => {
      if (!option || (option.actionType !== "cart_add" && option.actionType !== "checkout")) {
        return false;
      }

      const raw = option.data && Array.isArray(option.data.items) ? option.data.items : [];
      let added = 0;

      for (const entry of raw) {
        if (!entry || typeof entry !== "object") continue;
        const productId = String(entry.productId ?? "");
        if (!productId) continue;

        const stock = Number(entry.stock ?? 0);
        const asked = Number(entry.qty ?? 1);
        const qty = Math.max(1, Math.min(Number.isFinite(asked) ? asked : 1, stock > 0 ? stock : 1));

        cart?.addItem?.(
          {
            id: productId,
            title: String(entry.title ?? "Produit"),
            image: typeof entry.image === "string" ? entry.image : null,
            price: Math.max(0, Math.round(Number(entry.priceSnapshot ?? entry.price ?? 0) || 0)),
            currency: typeof entry.currency === "string" ? entry.currency : "XOF",
            category: typeof entry.category === "string" ? entry.category : "Général",
          },
          qty,
        );
        added += 1;
      }

      if (added === 0) return false;

      setNotice(added > 1 ? `${added} articles ajoutés au panier.` : "Ajouté au panier.");
      if (option.actionType === "checkout") router.push("/cart");
      return true;
    },
    [cart, router],
  );
  const [showHistory, setShowHistory] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  /** Panneau « Forfaits IBX AI » (achat via Wallet IBX). */
  const [showPlans, setShowPlans] = useState(false);
  /** Panneau « Autorisations de l'assistant » (droits accordés par l'utilisateur). */
  const [showPermissions, setShowPermissions] = useState(false);
  /** Fiche produit interactive ouverte depuis une carte du chat (vendeur). */
  const [sheetProductId, setSheetProductId] = useState(null);
  /** Retours « aimer / ne pas aimer » par identifiant de message. */
  const [feedback, setFeedback] = useState({});
  /** Message discret (« Copié », « Merci pour votre retour »…). */
  const [flash, setFlash] = useState("");

  /** Dictée vocale : reconnaissance du NAVIGATEUR (gratuite, aucun crédit IA). */
  const voice = useVoiceInput();
  /** Base du champ + texte reconnu, pour ne jamais dupliquer la transcription. */
  const voiceSessionRef = useRef({ base: "", final: "", interim: "" });

  const abortRef = useRef(null);
  const bottomRef = useRef(null);
  const nearBottom=useRef(true);
  const [jump,setJump]=useState(false);

  const scrollToBottom = useCallback(() => {
    if(!nearBottom.current)return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, []);

  const loadCredits = useCallback(async () => {
    try {
      const response = await fetch("/api/ibx-ai/credits", {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Crédits illisibles.");
      }
      setCreditState({ loading: false, data: payload.data, error: "" });
    } catch (err) {
      setCreditState({
        loading: false,
        data: null,
        error: err instanceof Error ? err.message : "Crédits illisibles.",
      });
    }
  }, []);

  const [archived,setArchived]=useState(false),[page,paginate]=useState(0)
  const lookup=useRef(0)
  const loadConversations = useCallback(async () => {
    const version=++lookup.current
    try {
      const response = await fetch("/api/ibx-ai/conversations?q="+encodeURIComponent(historyQuery)+"&archive="+Number(archived)+"&offset="+page, {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) return;
      if(version===lookup.current)setConversations(payload.data?.conversations ?? []);
    } catch {
      /* Liste indisponible : l'atelier reste utilisable en nouvelle conversation. */
    }
  }, [page,archived,historyQuery]);

  useEffect(()=>{if(user)void loadCredits()},[user,loadCredits])
  useEffect(()=>{if(!user)return;const timer=setTimeout(()=>void loadConversations(),260);return ()=>clearTimeout(timer)},[user,loadConversations,showHistory])
  async function archive(id){
    const r=await fetch("/api/ibx-ai/conversations/"+id,{method:"PATCH",headers:await authHeaders(true),body:JSON.stringify({archived:!archived})})
    if(r.ok)void loadConversations();else setError("Archivage indisponible.")
  }
  async function older(){
    const r=await fetch("/api/ibx-ai/conversations/"+activeId+"?offset="+messages.length,{headers:await authHeaders()})
    if(!r.ok)return setError("Historique indisponible.")
    nearBottom.current=false
    const rows=(await r.json()).data.messages
    if(!rows.length)setNotice("Début de la conversation.")
    setMessages(old=>old.at(-1)?.id===messages.at(-1)?.id?[...rows.filter(x=>!old.some(y=>y.id===x.id)),...old]:old)
  }

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const openConversation = useCallback(async (conversationId) => {
    setError("");
    setNotice("");
    setShowHistory(false);
    try {
      const response = await fetch(`/api/ibx-ai/conversations/${conversationId}`, {
        headers: await authHeaders(),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Conversation illisible.");
      }
      nearBottom.current=true;
      setActiveId(conversationId);
      setMessages(payload.data?.messages ?? []);
      setActions(payload.data?.actions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversation illisible.");
    }
  }, []);

  function startNewConversation() {
    setActiveId(null);
    setMessages([]);
    setActions([]);
    setError("");
    setNotice("");
    setShowHistory(false);
  }

  /** Message discret, effacé après deux secondes. */
  const showFlash = useCallback((text) => {
    setFlash(text);
    window.setTimeout(() => setFlash(""), 2200);
  }, []);

  /** Copie une réponse (aucun envoi au serveur, aucun crédit). */
  async function copyMessage(content) {
    try {
      await navigator.clipboard.writeText(String(content ?? ""));
      showFlash("Copié");
    } catch {
      showFlash("Copie impossible sur ce navigateur");
    }
  }

  /** Partage natif du navigateur ; repli honnête sur la copie. */
  async function shareMessage(content) {
    try {
      if (navigator.share) {
        await navigator.share({ title: "IBX AI", text: String(content ?? "") });
        return;
      }
      await navigator.clipboard.writeText(String(content ?? ""));
      showFlash("Partage indisponible ici — réponse copiée");
    } catch {
      /* partage annulé par la personne : rien à signaler */
    }
  }

  /** Retour aimer / ne pas aimer, persisté côté serveur (un seul vote par message). */
  async function rateMessage(messageId, rating) {
    if (!messageId || String(messageId).startsWith("local-")) return;
    const previous = feedback[messageId] ?? "";
    const next = previous === rating ? "" : rating;
    setFeedback((current) => ({ ...current, [messageId]: next }));
    if (!next) return;

    try {
      const response = await fetch("/api/ibx-ai/feedback", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({ messageId, rating: next }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Retour non enregistré.");
      }
      showFlash("Merci pour votre retour");
    } catch (err) {
      setFeedback((current) => ({ ...current, [messageId]: previous }));
      showFlash(err instanceof Error ? err.message : "Retour non enregistré.");
    }
  }

  /**
   * Relance la dernière demande.
   * Aucune action métier n'est rejouée : les opérations passent par une
   * confirmation explicite, une simple relance ne peut donc rien exécuter.
   */
  function retryLast() {
    if (sending) return;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const item = messages[index];
      if (item.role === "user" && String(item.content ?? "").trim().length > 0) {
        if(lastRequest.current?.message===item.content&&lastRequest.current.thread===activeId)void send(item.content,lastRequest.current.selection,lastRequest.current.requestKey);else void send(item.content);
        return;
      }
    }
  }

  /** Démarre / arrête la dictée vocale et insère le texte dans le champ. */
  function toggleVoice() {
    if (voice.listening) {
      voice.stop();
      return;
    }
    voiceSessionRef.current = { base: draft, final: "", interim: "" };
    voice.start((text, isFinal) => {
      const session = voiceSessionRef.current;
      if (isFinal) {
        session.final = `${session.final}${session.final ? " " : ""}${text}`.trim();
        session.interim = "";
      } else {
        session.interim = text;
      }
      const spoken = `${session.final}${session.interim ? ` ${session.interim}` : ""}`.trim();
      const separator = session.base.length > 0 && spoken.length > 0 ? " " : "";
      setDraft(`${session.base}${separator}${spoken}`);
    });
  }

  /** Envoi d'un message : lecture du flux NDJSON renvoyé par le serveur. */
  async function send(text,selection,requestKey=crypto.randomUUID()) {
    const typed = (text ?? draft).trim();
    const photos = selection?[]:[...localPhotos];
    const documents = selection?[]:[...localFiles];
    const message =
      typed.length > 0
        ? typed
        : photos.length > 0 || documents.length > 0
          ? `Voici ${photos.length > 0 ? `${photos.length} photo(s)` : ""}${
              photos.length > 0 && documents.length > 0 ? " et " : ""
            }${documents.length > 0 ? `le fichier « ${documents[0].name} »` : ""} de mon produit.`
          : "";

    if (!message || sending || abortRef.current) return;
    lastRequest.current={message,selection,requestKey,thread:activeId};setPhase({step:"thinking"});setActivity("Connexion au service…")
    /*
     * Les photos du brouillon restent LOCALES : on n'annonce au serveur que leur
     * NOMBRE. Aucune URL, aucun upload — l'envoi vers R2 aura lieu à la
     * confirmation, avec les seules photos conservées.
     */
    const photoCount = photos.length;

    setError("");
    setNotice("");
    setDraft("");
    setAttachMenu(false);
    setSending(true);

    /* Message optimiste : l'utilisateur voit sa demande ET ses pièces jointes. */
    const localId = `local-${Date.now()}`;
    setMessages((current) => [
      ...current,
      {
        id: localId,
        role: "user",
        content: message,
        payload:
          photos.length > 0 || documents.length > 0
            ? {
                kind: "user_attachments",
                photos: photos.map((photo) => ({ preview: photo.preview, name: photo.file.name })),
                files: documents.map((document) => document.name),
              }
            : null,
        credits: 0,
      },
    ]);

    /* Le composeur se vide : les photos sont désormais dans le fil. */
    sentPhotosRef.current = photos;
    setLocalPhotos([]);
    setLocalFiles([]);

    /* Fichiers : lus seulement maintenant, jamais stockés côté serveur. */
    const uploadedFiles = [];
    for (const document of documents.slice(0, 2)) {
      uploadedFiles.push({
        name: document.name,
        mimeType: document.file.type || "text/plain",
        dataBase64: await fileToBase64(document.file),
      });
    }

    /*
     * IMAGES À ANALYSER : les 2 premières photos sont transmises en contenu réel
     * pour que le modèle VOIE l'image (transfert temporaire, aucun stockage R2).
     */
    const imagePayload = [];
    for (const photo of photos.slice(0, 2)) {
      imagePayload.push({ mimeType: photo.mimeType, dataBase64: await fileToBase64(photo.file) });
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/ibx-ai/chat", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({
          conversationId: activeId ?? undefined,
          message,
          language,
          useMemory:!temporary,
          requestKey,selection,
          localImages: photoCount > 0 ? photoCount : undefined,
          images: imagePayload.length > 0 ? imagePayload : undefined,
          files: uploadedFiles.length > 0 ? uploadedFiles : undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || "IBX AI n'a pas pu répondre.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      /** Identifiant du message assistant en cours de construction. */
      let streamId = null;

      const ensureStreamMessage = () => {
        if (streamId) return streamId;
        streamId = `assistant-${Date.now()}`;
        const id = streamId;
        setMessages((current) => [
          ...current,
          { id, role: "assistant", content: "", payload: null, credits: 0 },
        ]);
        return id;
      };

      const patchStreamMessage = (patch) => {
        const id = ensureStreamMessage();
        setMessages((current) =>
          current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        );
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          let event;
          try {
            event = JSON.parse(trimmed);
          } catch {
            continue;
          }

          if(event.type==="status"){setPhase(event);setActivity(activityLabel(event.step,event.tool));if(lastRequest.current&&event.conversationId)lastRequest.current.thread=event.conversationId;}
          if (event.type === "status" && event.conversationId) {
            setActiveId((current) => current ?? event.conversationId);
          }

          /* DONNÉES d'abord : les cartes s'affichent avant le texte. */
          if (event.type === "data" && event.payload) {
            patchStreamMessage({ payload: event.payload });
          }

          /* TEXTE progressif : chaque fragment s'ajoute au même message. */
          if (event.type === "delta" && typeof event.text === "string") {
            const id = ensureStreamMessage();
            setMessages((current) =>
              current.map((item) =>
                item.id === id ? { ...item, content: item.content + event.text } : item,
              ),
            );
          }

          if (event.type === "done") {
            lastRequest.current=null;
            setActiveId(event.conversationId ?? activeId ?? null);
            {
              /* Patch SANS écraser le texte déjà diffusé par `undefined`. */
              const patch = { credits: Number(event.credits ?? 0) };
              /* Identifiant serveur : rend « aimer / ne pas aimer » disponible. */
              if (typeof event.messageId === "string" && event.messageId.length > 0) {
                patch.id = event.messageId;
              }
              if (typeof event.reply === "string" && event.reply.length > 0) {
                patch.content = event.reply;
              }
              if (event.payload) patch.payload = event.payload;
              patchStreamMessage(patch);
            }
            if (event.action?.id) {
              setActions((current) => [event.action, ...current]);
            }
            /* Import de fichier : plusieurs fiches à confirmer séparément. */
            if (Array.isArray(event.actions)) {
              const extra = event.actions.filter((entry) => entry?.id && entry.id !== event.action?.id);
              if (extra.length > 0) setActions((current) => [...extra, ...current]);
            }
            void loadCredits();
            void loadConversations();
          }

          if (event.type === "error") {
            lastRequest.current=null;
            setError(event.error ?? "IBX AI n'a pas pu répondre.");
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setNotice("Réponse interrompue. Votre message reste enregistré.");
      } else {
        setError(err instanceof Error ? err.message : "IBX AI n'a pas pu répondre.");
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  }

  function stopGeneration() {
    abortRef.current?.abort();
  }

  /**
   * Approbation : le serveur revalide droits, empreinte et crédits.
   *
   * C'EST ICI — ET NULLE PART AVANT — QUE LES PHOTOS PARTENT VERS R2.
   * On envoie uniquement les photos conservées dans le brouillon (jamais celles
   * retirées), on récupère leurs URLs réelles et on les transmet au serveur, qui
   * n'enregistre que ces références. Si l'envoi échoue, RIEN n'est créé/modifié :
   * le brouillon reste intact et le vendeur peut réessayer.
   */
  async function approve(action) {
    setBusyAction(action.id);
    setError("");
    setNotice("");
    try {
      /* Nombre de photos attendues par le brouillon serveur. */
      const needed = Math.max(0, Math.trunc(Number(action?.payload?.localImageCount ?? 0)));
      /* Photos disponibles : celles déjà envoyées dans le fil, sinon celles du composeur. */
      const available = sentPhotosRef.current.length > 0 ? sentPhotosRef.current : localPhotos;
      let images = [];

      if (needed > 0) {
        if (available.length < needed) {
          throw new Error(
            `${needed} photo(s) sont attendues : il en reste ${available.length} sur l'appareil. ` +
              `Ajoutez les photos manquantes, puis confirmez de nouveau.`,
          );
        }

        setUploadingPhotos(true);
        try {
          const payloadFiles = [];
          for (const photo of available.slice(0, needed)) {
            payloadFiles.push({
              mimeType: photo.mimeType,
              dataBase64: await fileToBase64(photo.file),
            });
          }

          const upload = await fetch("/api/ibx-ai/attachments", {
            method: "POST",
            headers: await authHeaders(true),
            body: JSON.stringify({ files: payloadFiles }),
          });
          const uploadPayload = await upload.json().catch(() => null);
          if (!upload.ok || !uploadPayload?.ok) {
            throw new Error(
              uploadPayload?.error ||
                "L'envoi des photos a échoué : aucune modification n'a été appliquée.",
            );
          }

          images = Array.isArray(uploadPayload.data?.urls) ? uploadPayload.data.urls : [];
          if (images.length !== needed) {
            throw new Error(
              "Toutes les photos n'ont pas pu être enregistrées : aucune modification n'a été appliquée.",
            );
          }
        } finally {
          setUploadingPhotos(false);
        }
      }

      const response = await fetch("/api/ibx-ai/actions", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({
          action: "approve",
          actionId: action.id,
          hash: action.payloadHash,
          edit:action.edit,
          images: images.length > 0 ? images : undefined,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Action non exécutée.");
      }

      /* Succès confirmé par le serveur : les photos locales ne servent plus. */
      clearLocalPhotos();
      sentPhotosRef.current = [];
      setActions((current) => current.filter((entry) => entry.id !== action.id));
      const message = payload.data?.message ?? "Action exécutée.";
      setNotice(message);
      /*
       * PRODUIT PUBLIÉ : la carte réelle renvoyée par le serveur s'affiche
       * IMMÉDIATEMENT dans le fil (image, prix, stock) — pas besoin de quitter
       * l'application ni de recharger l'écran.
       */
      const card = payload.data?.result?.card ?? null;
      setMessages((current) => [
        ...current,
        {
          id: `result-${Date.now()}`,
          role: "assistant",
          content: message,
          payload: card
            ? { kind: "products", items: [card] }
            : { kind: "action_result", tool: action.tool },
          credits: 0,
        },
      ]);
      void loadCredits();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action non exécutée.");
    } finally {
      setBusyAction("");
    }
  }

  async function reject(action) {
    setBusyAction(action.id);
    setError("");
    try {
      const response = await fetch("/api/ibx-ai/actions", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({ action: "reject", actionId: action.id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Refus impossible.");
      /* Refus : rien n'a été uploadé, on abandonne les références locales. */
      clearLocalPhotos();
      sentPhotosRef.current = [];
      setActions((current) => current.filter((entry) => entry.id !== action.id));
      setNotice("Action refusée : rien n'a été modifié.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refus impossible.");
    } finally {
      setBusyAction("");
    }
  }

  /* ── Analyse de photo (vision) ─────────────────────────────────────────── */
  const [vision, setVision] = useState({
    loading: false,
    draft: null,
    notice: "",
    error: "",
  });
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const fileInputRef = useRef(null);
  /*
   * PHOTOS DU BROUILLON — 100 % LOCALES.
   *
   * Les fichiers choisis par le vendeur restent sur son appareil (objet `File`
   * + aperçu `blob:`). AUCUN envoi vers R2 tant qu'il n'a pas confirmé :
   * ajouter, retirer ou remplacer une photo ne génère aucun stockage distant.
   * L'upload réel n'a lieu qu'à l'approbation (voir `approve`).
   */
  const photosInputRef = useRef(null);
  const [localPhotos, setLocalPhotos] = useState([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  /*
   * UN SEUL point d'ajout (📎) : photos, caméra, fichier. Les documents restent
   * eux aussi LOCAUX jusqu'à l'envoi ; rien n'est stocké sur R2.
   */
  const cameraInputRef = useRef(null);
  const filesInputRef = useRef(null);
  const [localFiles, setLocalFiles] = useState([]);
  const [attachMenu, setAttachMenu] = useState(false);
  /**
   * Photos DÉJÀ ENVOYÉES dans le tour en cours : elles quittent le composeur
   * (l'utilisateur ne les voit plus en double) mais restent sur l'appareil pour
   * l'upload à la confirmation.
   */
  const sentPhotosRef = useRef([]);

  /** Vide les photos locales (et libère les aperçus `blob:`). */
  function clearLocalPhotos() {
    setLocalPhotos((current) => {
      for (const photo of current) {
        try {
          URL.revokeObjectURL(photo.preview);
        } catch {
          /* aperçu déjà libéré : sans conséquence */
        }
      }
      return [];
    });
  }

  /** Retire UNE photo du brouillon (aucune requête réseau). */
  function removeLocalPhoto(id) {
    setLocalPhotos((current) => {
      const target = current.find((photo) => photo.id === id);
      if (target) {
        try {
          URL.revokeObjectURL(target.preview);
        } catch {
          /* aperçu déjà libéré */
        }
      }
      return current.filter((photo) => photo.id !== id);
    });
  }

  /** Lit un fichier en base64 (sans le préfixe data:). */
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
      reader.readAsDataURL(file);
    });
  }

  /**
   * JOINDRE DES PHOTOS AU PRODUIT — SANS AUCUN ENVOI.
   *
   * Les fichiers sont seulement mémorisés localement avec un aperçu. Si le
   * vendeur annule ou refuse, rien n'a été stocké. L'upload vers R2 se produit
   * exclusivement à la confirmation (`approve`), pour les photos conservées.
   */
  function attachPhotos(fileList) {
    if (uploadingPhotos) return;

    const files = Array.from(fileList ?? []).slice(0, 8);
    if (files.length === 0) return;

    const accepted = [];
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setError("Format non accepté : JPEG, PNG ou WebP uniquement.");
        continue;
      }
      if (file.size > 4 * 1024 * 1024) {
        setError("Photo trop lourde (4 Mo maximum par photo).");
        continue;
      }
      accepted.push({
        id: `${Date.now()}-${accepted.length}-${file.name}`,
        file,
        mimeType: file.type,
        preview: URL.createObjectURL(file),
      });
    }

    if (accepted.length === 0) return;

    setError("");
    /* 8 photos au maximum pour une fiche : on complète sans écraser. */
    setLocalPhotos((current) => [...current, ...accepted].slice(0, 8));
  }

  /**
   * FICHIER (CSV/TXT/JSON) : gardé LOCAL, lu seulement à l'envoi.
   * Lia peut alors préparer plusieurs fiches (5 maximum).
   */
  function attachDocument(fileList) {
    const files = Array.from(fileList ?? []).slice(0, 2);
    if (files.length === 0) return;

    const accepted = files
      .filter((file) => file.size <= 2 * 1024 * 1024)
      .map((file) => ({ id: `${Date.now()}-${file.name}`, file, name: file.name }));

    if (accepted.length === 0) {
      setError("Fichier trop lourd (2 Mo maximum).");
      return;
    }
    setError("");
    setLocalFiles((current) => [...current, ...accepted].slice(0, 2));
  }

  async function handlePhoto(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setVision({ loading: false, draft: null, notice: "", error: "Format non accepté (JPEG, PNG ou WebP)." });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setVision({ loading: false, draft: null, notice: "", error: "Photo trop lourde (4 Mo maximum)." });
      return;
    }

    setVision({ loading: true, draft: null, notice: "", error: "" });

    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? "");
          resolve(result.includes(",") ? result.split(",")[1] : result);
        };
        reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
        reader.readAsDataURL(file);
      });

      const response = await fetch("/api/ibx-ai/vision", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({
          mimeType: file.type,
          dataBase64,
          conversationId: activeId ?? undefined,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Analyse impossible.");
      }

      setVision({
        loading: false,
        draft: payload.data?.draft ?? null,
        notice: payload.data?.notice ?? "",
        error: "",
      });

      if (payload.data?.action?.id) {
        setActions((current) => [payload.data.action, ...current]);
        void loadCredits();
      }
    } catch (err) {
      setVision({
        loading: false,
        draft: null,
        notice: "",
        error: err instanceof Error ? err.message : "Analyse impossible.",
      });
    }
  }

  async function preparePublication() {
    if (!vision.draft) return;

    setVision((current) => ({ ...current, error: "", notice: "" }));

    try {
      const response = await fetch("/api/ibx-ai/vision/publish", {
        method: "POST",
        headers: await authHeaders(true),
        body: JSON.stringify({
          draft: {
            title: vision.draft.title,
            description: vision.draft.description,
            category: vision.draft.category,
          },
          price: Number(price),
          stock: Number(stock),
          conversationId: activeId ?? undefined,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const details = Array.isArray(payload?.details) ? ` ${payload.details.join(" ")}` : "";
        throw new Error((payload?.error || "Préparation impossible.") + details);
      }

      setActions((current) => [payload.data.action, ...current]);
      setVision({ loading: false, draft: null, notice: payload.data.message ?? "Publication préparée.", error: "" });
      setPrice("");
      setStock("");
    } catch (err) {
      setVision((current) => ({
        ...current,
        error: err instanceof Error ? err.message : "Préparation impossible.",
      }));
    }
  }

  async function renameChat(conversation) {
    const title=window.prompt("Renommer la conversation",conversation.title)?.trim();
    if(!title||title===conversation.title)return;
    try{
      const response=await fetch("/api/ibx-ai/conversations/"+encodeURIComponent(conversation.id),{
        method:"PATCH",headers:await authHeaders(true),body:JSON.stringify({title:title.slice(0,80)}),
      });
      if(!response.ok)throw new Error("Renommage indisponible.");
      await loadConversations();
    }catch{setError("Impossible de renommer la conversation.");}
  }

  async function removeConversation(conversationId) {
    setError("");
    try {
      const response = await fetch(`/api/ibx-ai/conversations/${conversationId}`, {
        method: "DELETE",
        headers: await authHeaders(),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Suppression impossible.");
      setConversations((current) => current.filter((entry) => entry.id !== conversationId));
      if (activeId === conversationId) startNewConversation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suppression impossible.");
    }
  }


  const credits = creditState.data?.balance?.available ?? 0;
  const planName = creditState.data?.plan?.name ?? null;
  const hasAccess = creditState.data?.access?.hasAccess !== false;
  const needsSignIn = !loading && !user;
  const pendingActions = actions.filter((action) => action.status === "prepared");

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-5 sm:px-4">
      <div className="animate-fade-in-up motion-reduce:animate-none overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-sm">
        {/* ── En-tête ─────────────────────────────────────────────────────── */}
        <header className="flex items-center gap-3 border-b border-gray-100 bg-gradient-to-r from-orange-50 via-white to-white px-3 py-3 sm:px-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-orange-500 shadow-sm">
            <span className="material-icons text-[20px] text-white" aria-hidden="true">
              {process.env.NEXT_PUBLIC_IBX_AI_LOGO?.startsWith("https://")?<img alt="IBX AI" width="28" height="28" src={process.env.NEXT_PUBLIC_IBX_AI_LOGO}/>:"graphic_eq"}
            </span>
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[14px] font-extrabold leading-5 text-gray-900">IBX AI</h1>
              {planName ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-200 bg-white px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-orange-700">
                  <span className="material-icons text-[11px]" aria-hidden="true">
                    workspace_premium
                  </span>
                  {planName}
                </span>
              ) : null}
            </div>
            <p className="truncate text-[10.5px] leading-4 text-gray-500">
              {user
                ? `${credits} crédit${credits > 1 ? "s" : ""} disponible${credits > 1 ? "s" : ""}`
                : "Assistant intelligent IBX"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={()=>setShowOptions(!showOptions)} aria-label="Paramètres Lia" className="rounded-lg border p-1.5 text-xs font-bold">Paramètres</button>
            <button
              type="button"
              onClick={() => setShowHistory((current) => !current)}
              className="flex h-8 items-center gap-1 rounded-xl border border-gray-200 bg-white px-2 text-[10.5px] font-bold text-gray-600 hover:border-orange-200"
              aria-label="Historique des conversations"
            >
              <span className="material-icons text-[16px]" aria-hidden="true">
                history
              </span>
              <span className="hidden sm:inline">Historique</span>
            </button>
            <button
              type="button"
              onClick={startNewConversation}
              className="flex h-8 items-center gap-1 rounded-xl bg-orange-500 px-2 text-[10.5px] font-bold text-white hover:bg-orange-600"
            >
              <span className="material-icons text-[16px]" aria-hidden="true">
                add_comment
              </span>
              <span className="hidden sm:inline">Nouveau</span>
            </button>
          </div>
        </header>


        {showOptions&&<section className="flex flex-wrap items-center gap-3 rounded-xl bg-indigo-50 p-3 text-sm">
          <label>Langue de conversation <select className="rounded-lg border bg-white p-1" value={language} onChange={event=>{setLanguage(event.target.value);if(user?.id)localStorage.setItem("lia-language-"+user.id,event.target.value)}}>
            {conversationLanguages.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          {voice.supported&&<label>Dictée <select value={voice.language} onChange={e=>voice.setLanguage(e.target.value)} className="rounded-lg border bg-white p-1">{VOICE_LANGUAGES.map(entry=><option value={entry.code} key={entry.code}>{entry.label}</option>)}</select></label>}
          <button type="button" className="text-indigo-700" onClick={()=>setShowHistory(true)}>Historique</button>
          <Link className="text-indigo-700" href="/wallet">Portefeuille</Link>
          <LiaMemory temporary={temporary} onTemporary={setTemporary}/>
        </section>}

        {jump&&messages.length>0&&<button type="button" className="self-end px-3 text-xs font-bold text-indigo-700" onClick={()=>{nearBottom.current=true;setJump(false);scrollToBottom()}}>Dernier message ↓</button>}
        {/* Bandeaux d'état */}
        {needsSignIn ? (
          <div className="flex flex-col gap-2 border-b border-orange-100 bg-orange-50/70 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-[11.5px] font-semibold leading-4 text-orange-800">
              <span className="material-icons text-[16px] text-orange-500" aria-hidden="true">
                lock
              </span>
              Connectez-vous à votre compte IBXpress : IBX AI agira uniquement sur VOS données.
            </p>
            <Link
              href="/login"
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-orange-500 px-3 py-1.5 text-[11.5px] font-bold text-white hover:bg-orange-600"
            >
              Se connecter
            </Link>
          </div>
        ) : null}

        {!needsSignIn && !hasAccess ? (
          <div className="border-b border-red-100 bg-red-50 px-3 py-3">
            <p className="text-[11.5px] font-bold text-red-700">
              Votre abonnement IBX AI n&apos;est pas actif : les fonctionnalités restent fermées.
            </p>
            <p className="mt-1 text-[10.5px] text-red-600">
              Contactez l&apos;administration IBXpress pour activer un plan, ou vérifiez son
              échéance dans Profil → Services → IBX AI.
            </p>
          </div>
        ) : null}

        {error ? (
          <p className="border-b border-red-100 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="border-b border-green-100 bg-green-50 px-3 py-2 text-[11px] font-semibold text-green-700">
            {notice}
          </p>
        ) : null}

        {/* ── Historique ──────────────────────────────────────────────────── */}
        {showHistory ? (
          <div className="border-b border-gray-100 bg-gray-50/60 px-3 py-3">
            <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-gray-400">
              Mes conversations
            </p>
            <input aria-label="Rechercher dans l’historique" placeholder="Titre ou message" value={historyQuery} onChange={e=>{setHistoryQuery(e.target.value);paginate(0)}} className="mb-2 w-full rounded-lg border p-2 text-sm"/>
            <div className="flex gap-4 text-sm text-indigo-700"><button type="button" onClick={()=>{setArchived(!archived);paginate(0)}}>{archived?"Conversations":"Archives"}</button>
            {page>0&&<button type="button" onClick={()=>paginate(page-40)}>Précédent</button>}{conversations.length===40&&<button type="button" onClick={()=>paginate(page+40)}>Suivant</button>}</div>
            {conversations.length === 0 ? (
              <p className="text-[11px] text-gray-400">Aucune conversation enregistrée.</p>
            ) : (
              <>
<ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                {conversations.map((conversation) => (
                  <li key={conversation.id} className="flex items-center gap-1.5"><button type="button" onClick={()=>void archive(conversation.id)} className="text-xs text-indigo-700">{archived?"Restaurer":"Archiver"}</button>
                    <button
                      type="button"
                      onClick={() => void openConversation(conversation.id)}
                      className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] ${
                        activeId === conversation.id
                          ? "border-orange-300 bg-white text-orange-800"
                          : "border-gray-100 bg-white text-gray-600"
                      }`}
                    >
                      <span className="truncate font-semibold">{conversation.title}</span>
                      <span className="shrink-0 text-[9.5px] text-gray-400">
                        {formatDate(conversation.lastMessageAt)}
                      </span>
                    </button>
                    <button type="button" onClick={()=>void renameChat(conversation)} aria-label={"Renommer "+conversation.title} className="shrink-0 rounded-lg border bg-white px-1 text-xs">Renommer</button>
                    <button
                      type="button"
                      onClick={() => void removeConversation(conversation.id)}
                      aria-label={`Supprimer ${conversation.title}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-400 hover:text-red-600"
                    >
                      <span className="material-icons text-[14px]" aria-hidden="true">
                        delete
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              </>
            )}

            <div className="mt-3">
              <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wide text-gray-400">
                Mon plan
              </p>
              <IbxAiPlanCard
                access={creditState.data ? { ...creditState.data.access, plan: creditState.data.plan } : null}
                loading={creditState.loading}
                error={creditState.error}
              />
              <button
                type="button"
                onClick={() => setShowPlans(true)}
                className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-full border border-orange-200 bg-orange-50/80 py-1.5 text-[10.5px] font-extrabold text-orange-800 transition hover:bg-orange-100"
              >
                <span className="material-icons text-[14px]" aria-hidden="true">
                  workspace_premium
                </span>
                Voir les forfaits IBX AI
              </button>
              <button
                type="button"
                onClick={() => setShowPermissions(true)}
                className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-full border border-orange-200 bg-white py-1.5 text-[10.5px] font-bold text-orange-800 transition hover:bg-orange-50"
              >
                <span className="material-icons text-[14px]" aria-hidden="true">
                  verified_user
                </span>
                Autorisations de l&apos;assistant
              </button>
            </div>
          </div>
        ) : null}


        {/* ── Fil de conversation ─────────────────────────────────────────── */}
        <div onScroll={event=>{const el=event.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<90;setJump(!nearBottom.current)}} className="max-h-[58vh] min-h-[240px] overflow-y-auto px-3 py-4 sm:px-4">
          {messages.length === 0 ? (
            <LiaWelcome seller={creditState.data?.context?.isSeller===true} vision={creditState.data?.context?.vision===true}
              firstName={String(user?.user_metadata?.full_name??"").trim().split(/\s+/)[0]} enabled={!!user&&hasAccess&&!sending}
              onSuggest={setDraft}/>
          ) : (
            <ul className="flex flex-col gap-3">
              {messages.length>=60&&<button type="button" onClick={()=>void older()}>Messages précédents</button>}
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={message.role === "user" ? "flex justify-end" : "flex justify-start"}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3 py-2 sm:max-w-[80%] ${
                      message.role === "user"
                        ? "bg-orange-500 text-white"
                        : "border border-gray-100 bg-gray-50 text-gray-800"
                    }`}
                  >
                    {message.payload?.kind==="benefit"?null:message.role==="assistant"?<LiaRichText text={message.content}/>:<p className="whitespace-pre-wrap text-sm">{message.content}</p>}

                    {/* PIÈCES JOINTES DU MESSAGE : les photos envoyées restent visibles dans le fil. */}
                    {message.role === "user" &&
                    Array.isArray(message.payload?.photos) &&
                    message.payload.photos.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {message.payload.photos.map((photo, index) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={`${message.id}-photo-${index}`}
                            src={photo.preview}
                            alt={photo.name ?? "photo"}
                            className="h-14 w-14 rounded-lg border border-white/60 object-cover"
                          />
                        ))}
                      </div>
                    ) : null}

                    {message.role === "user" &&
                    Array.isArray(message.payload?.files) &&
                    message.payload.files.length > 0 ? (
                      <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-white/90">
                        <span className="material-icons text-[13px]" aria-hidden="true">
                          description
                        </span>
                        {message.payload.files.join(", ")}
                      </p>
                    ) : null}

                    {message.role==="assistant"&&message.payload?.tool==="campaigns.prepare"&&<CampaignDrafts payload={message.payload}/>}
                    {message.role === "assistant" ? (
                  <DataCard
                    payload={message.payload}
                    onSend={(text,selection) => void send(text,selection)}
                    onSuggest={setDraft}
                    onEditProduct={creditState.data?.context?.isSeller ? (id) => setSheetProductId(id) : undefined}
                  />
                ) : null}

                    {message.role === "assistant" ? (
                      <OptionsBar
                        payload={message.payload}
                        onSelect={(text) => void send(text)}
                        onAction={handleOptionAction}
                      />
                    ) : null}

                    {message.role === "assistant" && Number(message.credits) > 0 ? (
                      <p className="mt-1 text-[9.5px] text-gray-400">
                        {message.credits} crédit{message.credits > 1 ? "s" : ""} consommé
                        {message.credits > 1 ? "s" : ""}
                      </p>
                    ) : null}

                    {/* Actions du message : copier, aimer, ne pas aimer, partager, relancer. */}
                    {message.role === "assistant" ? (
                      <div className="mt-1.5 flex items-center gap-0.5 border-t border-gray-200/70 pt-1.5">
                        <button
                          type="button"
                          onClick={() => void copyMessage(message.content)}
                          title="Copier la réponse"
                          aria-label="Copier la réponse"
                          className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-white hover:text-orange-600"
                        >
                          <span className="material-icons text-[14px]" aria-hidden="true">
                            content_copy
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void rateMessage(message.id, "up")}
                          title="Réponse utile"
                          aria-label="Réponse utile"
                          className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-white ${
                            feedback[message.id] === "up"
                              ? "text-emerald-600"
                              : "text-gray-400 hover:text-emerald-600"
                          }`}
                        >
                          <span className="material-icons text-[14px]" aria-hidden="true">
                            thumb_up
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void rateMessage(message.id, "down")}
                          title="Réponse inutile"
                          aria-label="Réponse inutile"
                          className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-white ${
                            feedback[message.id] === "down"
                              ? "text-red-500"
                              : "text-gray-400 hover:text-red-500"
                          }`}
                        >
                          <span className="material-icons text-[14px]" aria-hidden="true">
                            thumb_down
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void shareMessage(message.content)}
                          title="Partager la réponse"
                          aria-label="Partager la réponse"
                          className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-white hover:text-orange-600"
                        >
                          <span className="material-icons text-[14px]" aria-hidden="true">
                            share
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={retryLast}
                          disabled={sending}
                          title="Relancer la dernière demande"
                          aria-label="Relancer la dernière demande"
                          className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-white hover:text-orange-600 disabled:opacity-40"
                        >
                          <span className="material-icons text-[14px]" aria-hidden="true">
                            refresh
                          </span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {sending&&<Work step={phase.step} tool={phase.tool} label={activity}/>}

          {vision.error ? (
            <p className="mt-2 rounded-xl border border-red-100 bg-red-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-red-700">
              {vision.error}
            </p>
          ) : null}

          {vision.notice && !vision.draft ? (
            <p className="mt-2 rounded-xl border border-green-100 bg-green-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-green-700">
              {vision.notice}
            </p>
          ) : null}

          {vision.draft ? (
            <div className="mt-3 rounded-2xl border border-orange-200 bg-orange-50/40 p-3">
              <div className="flex items-center gap-2">
                <span className="material-icons text-[16px] text-orange-600" aria-hidden="true">
                  add_a_photo
                </span>
                <p className="text-[12px] font-extrabold text-orange-800">Fiche proposée par IBX AI</p>
              </div>

              <p className="mt-1.5 text-[11.5px] font-bold text-gray-800">{vision.draft.title}</p>
              <p className="mt-1 whitespace-pre-line text-[11px] leading-5 text-gray-600">
                {vision.draft.description}
              </p>

              {vision.draft.category ? (
                <p className="mt-1 text-[10.5px] text-gray-500">
                  Catégorie suggérée : <strong>{vision.draft.category}</strong>
                </p>
              ) : null}

              {vision.draft.attributes?.length > 0 ? (
                <p className="mt-1 text-[10.5px] text-gray-500">
                  Attributs visibles :{" "}
                  {vision.draft.attributes.map((attribute) => `${attribute.name} = ${attribute.value}`).join(" · ")}
                </p>
              ) : null}

              {vision.draft.toConfirm?.length > 0 ? (
                <p className="mt-1 text-[10.5px] text-amber-700">
                  À vérifier par vous : {vision.draft.toConfirm.join(" · ")}
                </p>
              ) : null}

              <p className="mt-2 text-[10px] font-semibold text-gray-500">
                IBX AI ne devine ni le prix, ni le stock, ni la marque : ces informations viennent de vous.
              </p>

              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-gray-400">
                    Prix (FCFA)
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    className="w-28 rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-gray-400">
                    Stock
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={stock}
                    onChange={(event) => setStock(event.target.value)}
                    className="w-20 rounded-lg border border-gray-200 px-2 py-1 text-[11px]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void preparePublication()}
                  disabled={!price || price === "0" || stock === ""}
                  className="rounded-xl bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
                >
                  Préparer la publication
                </button>
                <button
                  type="button"
                  onClick={() => setVision({ loading: false, draft: null, notice: "", error: "" })}
                  className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-600"
                >
                  Fermer
                </button>
              </div>
            </div>
          ) : null}

          {pendingActions.length > 0 ? (
            <div className="mt-3">
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-orange-500">
                À confirmer
              </p>
              {pendingActions.map((action) => (
                <IbxAiActionCard
                  key={action.id}
                  action={action}
                  busy={busyAction === action.id}
                  onApprove={approve}
                  onReject={reject}
                />
              ))}
            </div>
          ) : null}

          <div ref={bottomRef} />
        </div>


        {/* ── Composeur ───────────────────────────────────────────────────── */}
        <div className="border-t border-gray-100 bg-white px-3 py-3 sm:px-4">
          {/*
            APERÇUS LOCAUX : les fichiers ne quittent pas l'appareil. Retirer une
            photo n'appelle aucun serveur ; l'ensemble sera envoyé au moment de
            la confirmation, et seulement pour les photos conservées ici.
          */}
          {localPhotos.length > 0 ? (
            <div className="mb-2 rounded-2xl border border-orange-100 bg-orange-50/50 px-2 py-2">
              <p className="mb-1 flex items-center gap-1 px-1 text-[10px] font-bold text-orange-700">
                <span className="material-icons text-[13px]" aria-hidden="true">
                  photo_library
                </span>
                {uploadingPhotos
                  ? "Envoi des photos vers le stockage IBXpress…"
                  : `${localPhotos.length} photo(s) prête(s) · envoyées à la confirmation`}
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {localPhotos.map((photo) => (
                  <div
                    key={photo.id}
                    className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white bg-white shadow-sm"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.preview}
                      alt={photo.file.name}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeLocalPhoto(photo.id)}
                      title="Retirer cette photo"
                      aria-label={`Retirer ${photo.file.name}`}
                      className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white"
                    >
                      <span className="material-icons text-[11px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {localFiles.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1">
              {localFiles.map((document) => (
                <span
                  key={document.id}
                  className="flex items-center gap-1 rounded-full border border-orange-100 bg-orange-50 px-2 py-1 text-[10px] font-semibold text-orange-700"
                >
                  <span className="material-icons text-[12px]" aria-hidden="true">
                    description
                  </span>
                  {document.name}
                  <button
                    type="button"
                    onClick={() =>
                      setLocalFiles((current) => current.filter((entry) => entry.id !== document.id))
                    }
                    aria-label={`Retirer ${document.name}`}
                    className="ml-0.5 text-orange-500"
                  >
                    <span className="material-icons text-[12px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => void handlePhoto(event)}
              className="hidden"
            />
            {/* Photos du produit : restent locales jusqu'à la confirmation. */}
            <input
              ref={photosInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(event) => {
                attachPhotos(event.target.files);
                event.target.value = "";
              }}
              className="hidden"
            />
            {/* Caméra : captures directes (mobile). */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(event) => {
                attachPhotos(event.target.files);
                event.target.value = "";
              }}
              className="hidden"
            />
            {/* Fichier (import de produits) : lu seulement à l'envoi. */}
            <input
              ref={filesInputRef}
              type="file"
              accept=".csv,.txt,.json,.md,text/csv,text/plain,application/json"
              onChange={(event) => {
                attachDocument(event.target.files);
                event.target.value = "";
              }}
              className="hidden"
            />

            {/* UN SEUL point d'ajout : photo, caméra, fichier, analyse. */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setAttachMenu((current) => !current)}
                disabled={!user || !hasAccess || sending}
                title="Joindre une photo, une capture ou un fichier"
                aria-label="Joindre un élément"
                aria-expanded={attachMenu}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-orange-200 bg-orange-50/60 text-orange-600 transition-colors hover:border-orange-300 disabled:opacity-40"
              >
                <span className="material-icons text-[18px]" aria-hidden="true">
                  attach_file
                </span>
              </button>

              {attachMenu ? (
                <div className="absolute bottom-12 left-0 z-30 w-56 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenu(false);
                      photosInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-semibold text-gray-700 hover:bg-orange-50"
                  >
                    <span className="material-icons text-[16px] text-orange-600" aria-hidden="true">
                      add_photo_alternate
                    </span>
                    Photos du produit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenu(false);
                      cameraInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-semibold text-gray-700 hover:bg-orange-50"
                  >
                    <span className="material-icons text-[16px] text-orange-600" aria-hidden="true">
                      photo_camera
                    </span>
                    Prendre une photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenu(false);
                      filesInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-semibold text-gray-700 hover:bg-orange-50"
                  >
                    <span className="material-icons text-[16px] text-orange-600" aria-hidden="true">
                      description
                    </span>
                    Fichier (CSV, TXT…)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenu(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 border-t border-gray-100 px-3 py-2 text-left text-[12px] font-semibold text-gray-600 hover:bg-gray-50"
                  >
                    <span className="material-icons text-[16px] text-gray-500" aria-hidden="true">
                      add_a_photo
                    </span>
                    Analyser une photo (fiche)
                  </button>
                </div>
              ) : null}
            </div>

            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              rows={1}
              placeholder="Que souhaitez-vous faire avec IBX AI ?"
              disabled={!user || !hasAccess || sending}
              className="max-h-28 min-h-[40px] flex-1 resize-y rounded-2xl border border-gray-200 px-3 py-2 text-[12px] text-gray-800 outline-none focus:border-orange-300 disabled:bg-gray-50"
            />

            {voice.supported ? (
              <button
                type="button"
                onClick={toggleVoice}
                disabled={!user || !hasAccess || sending}
                title={voice.listening ? "Arrêter la dictée" : "Dicter ma demande (reconnaissance du navigateur)"}
                aria-label={voice.listening ? "Arrêter la dictée" : "Dicter ma demande"}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition-colors disabled:opacity-40 ${
                  voice.listening
                    ? "border-orange-500 bg-orange-500 text-white"
                    : "border-gray-200 text-gray-500 hover:border-orange-300 hover:text-orange-600"
                }`}
              >
                <span className="material-icons text-[17px]" aria-hidden="true">
                  {voice.listening ? "mic" : "mic_none"}
                </span>
              </button>
            ) : null}

            {sending ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="flex h-10 shrink-0 items-center gap-1 rounded-2xl border border-gray-200 px-3 text-[11px] font-bold text-gray-600"
              >
                <span className="material-icons text-[16px]" aria-hidden="true">
                  stop_circle
                </span>
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void send()}
                disabled={
                  !user ||
                  !hasAccess ||
                  (draft.trim().length === 0 && localPhotos.length === 0 && localFiles.length === 0)
                }
                className="flex h-10 shrink-0 items-center gap-1 rounded-2xl bg-orange-500 px-3.5 text-[11.5px] font-bold text-white transition-colors hover:bg-orange-600 disabled:opacity-40"
              >
                <span className="material-icons text-[17px]" aria-hidden="true">
                  send
                </span>
                Envoyer
              </button>
            )}
          </div>

          {voice.listening ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold text-orange-600">
              <span className="material-icons animate-pulse text-[13px]" aria-hidden="true">
                graphic_eq
              </span>
              Dictée en cours — parlez, puis relisez le texte avant d&apos;envoyer.
            </p>
          ) : null}

          {voice.error ? (
            <p className="mt-1.5 text-[10.5px] font-semibold text-amber-700">{voice.error}</p>
          ) : null}

          {flash ? (
            <p className="mt-1.5 text-[10.5px] font-semibold text-emerald-600">{flash}</p>
          ) : null}

          <p className="mt-1.5 text-[10px] text-gray-400">
            Une question simple coûte 1 crédit ; le coût des autres opérations est affiché sur la
            carte d&apos;action. Aucun crédit n&apos;est débité sans résultat.
          </p>
        </div>
      </div>

      {/* Fiche produit interactive : lecture réelle + modification PRÉPARÉE. */}
      <IbxAiProductSheet
        productId={sheetProductId}
        onClose={() => setSheetProductId(null)}
        onPrepared={(action) => {
          if (action?.id) setActions((current) => [action, ...current]);
          setSheetProductId(null);
          setNotice("Action préparée : confirmez-la ci-dessous.");
        }}
      />

      {/* Forfaits IBX AI : achat payé par le Wallet IBX (serveur = source de vérité). */}
      <IbxAiPlansPanel
        open={showPlans}
        onClose={() => setShowPlans(false)}
        onPurchased={loadCredits}
      />

      {/* Autorisations accordées par l'utilisateur (persistées côté serveur). */}
      <IbxAiPermissionsPanel
        open={showPermissions}
        onClose={() => setShowPermissions(false)}
      />
    </div>
  );
}


function CampaignDrafts({payload}){
 const [status,set]=useState({})
 async function decide(d,action){
  const id=d.actionId
  set(x=>({...x,[id]:{busy:true}}))
  try{
   const r=await fetch("/api/ibx-ai/actions",{method:"POST",headers:await authHeaders(true),body:JSON.stringify({action,actionId:id,hash:d.hash})})
   const res=await r.json()
   if(!r.ok||!res.ok)throw Error(res.error||"Vérifiez la proposition.")
   set(x=>({...x,[id]:{id:res.data.result?.campaignId,rejected:action==="reject"}}))
  }catch(e){set(x=>({...x,[id]:{error:e.message}}))}
 }
 return <div className="mt-2 grid gap-2">
 {(payload.events||[]).slice(0,20).map((x,i)=><a key={i} href={"/admin?campaign="+encodeURIComponent(x.id)} className="font-bold text-orange-700">{x.title} · Simuler</a>)}
 {(payload.cards||[]).map(d=>{
 const row=status[d.actionId]||{}
 const href="/admin?campaign="+encodeURIComponent(row.id||"proposal")+(row.id?"":"&proposal="+encodeURIComponent(d.actionId));
 return <div key={d.actionId} className="rounded-xl bg-orange-50 p-3 text-sm text-gray-900">
 <b>{d.title}</b> · {d.scenes} scènes
 {row.rejected?<p>Proposition refusée</p>:<div className="mt-2 flex flex-wrap gap-3 font-semibold text-orange-800">
 <a href={href+"&view=play"}>Simuler</a>
 <a href={href+"&view=edit"}>Modifier</a>
 <a href={href}>Ouvrir dans Campaign Studio</a>
 {!row.id&&!row.confirm&&<button disabled={row.busy} onClick={()=>set(x=>({...x,[d.actionId]:{confirm:true}}))}>Enregistrer comme brouillon</button>}
 {row.confirm&&<button disabled={row.busy} onClick={()=>decide(d,"approve")}>Confirmer la création du brouillon</button>}
 {!row.id&&<button disabled={row.busy} onClick={()=>decide(d,"reject")}>Refuser</button>}
 {row.id&&<span>Brouillon enregistré</span>}
 </div>}
 {row.error}</div>})}</div>
}
