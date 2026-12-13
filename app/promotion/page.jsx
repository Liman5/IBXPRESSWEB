"use client";

/**
 * IBXpress – « Promouvoir » : espace publicitaire du vendeur.
 *
 * PAGE DÉDIÉE (et non un onglet noyé dans un tableau de bord) : elle a son
 * raccourci dans le profil et dans la navigation, comme les autres espaces.
 *
 * Parcours, en quatre étapes seulement :
 *   1. ce que je veux promouvoir (produit, boutique, adresse) ;
 *   2. l'emplacement (avec son format et sa disponibilité réelle) ;
 *   3. le visuel (import, recadrage, textes, aperçu bureau/mobile) ;
 *   4. la durée, le prix, le solde avant/après, puis la confirmation.
 *
 * Le prix et le débit sont calculés par le SERVEUR : cet écran ne fait que
 * montrer, il ne décide jamais d'un montant.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import { AdsStudio } from "../components/banners/AdsStudio";
import { STUDIO_RULES, placementSvg } from "../lib/banners/studio";
import CampaignBoard from "../components/banners/CampaignBoard";
import { getAccessToken } from "../lib/delivery/clientApi";
import {
  bannerPriceFor,
  buildPricingGrid,
  explicitPricesFromSettings,
  selectPaymentWallet,
  walletImpactPreview,
} from "../lib/banners/pricing";
import { BANNER_OBJECTIVES, BANNER_OBJECTIVE_LABELS } from "../lib/banners/constants";

/** Montant lisible : jamais un nombre brut sans devise. */
function money(value) {
  const amount = Number(value) || 0;
  return `${amount.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FCFA`;
}

function formatWindow(startIso, days) {
  const start = startIso ? new Date(startIso) : new Date();
  const end = new Date(start.getTime() + (Number(days) || 1) * 24 * 3600 * 1000);
  const options = { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" };
  return { start: start.toLocaleString("fr-FR", options), end: end.toLocaleString("fr-FR", options) };
}

const EMPTY_FORM = {
  objective: "product",
  productId: "",
  targetUrl: "",
  placementCode: "",
  days: 3,
  startsAt: "",
  title: "",
  subtitle: "",
  badge: "",
  ctaType: "buy_now",
  imageUrl: "",
  imageKey: "",
  imageOriginalUrl: null,
};

const STEPS = [
  { id: 1, label: "Quoi promouvoir", icon: "sell" },
  { id: 2, label: "Emplacement", icon: "dashboard_customize" },
  { id: 3, label: "Visuel", icon: "image" },
  { id: 4, label: "Durée & paiement", icon: "payments" },
];

export default function PromotionPage() {
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [sellerId, setSellerId] = useState(null);
  const [wallets, setWallets] = useState({ customer: 0, seller: 0 });
  const [products, setProducts] = useState([]);
  const [tab, setTab] = useState("new");
  useEffect(()=>{if(new URLSearchParams(window.location.search).has("campaign"))setTab("campaigns")},[]);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(EMPTY_FORM);
  const [query,setQuery]=useState("");
  const [acceptRules,setAcceptRules]=useState(false);
  const [restored,setRestored]=useState(null);
  useEffect(()=>{
    if(!sellerId || restored===sellerId)return;
    try {const saved=localStorage.getItem("ibx-ads-v1-"+sellerId); setForm(saved?{...EMPTY_FORM,...JSON.parse(saved)}:EMPTY_FORM);}catch{}
    setRestored(sellerId);
  },[sellerId,restored]);
  useEffect(()=>{
    if(!sellerId||restored!==sellerId)return;
    try {localStorage.setItem("ibx-ads-v1-"+sellerId,JSON.stringify(form));}catch{}
  },[sellerId,restored,form]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  /** Charge tout en parallèle : catalogue, campagnes, solde, produits. */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getAccessToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      const [catalogRes, campaignsRes, productsRes] = await Promise.all([
        fetch("/api/banners/catalog", { cache: "no-store" }),
        token ? fetch("/api/banners/campaigns", { headers, cache: "no-store" }) : null,
        token ? fetch("/api/seller/products", { headers, cache: "no-store" }) : null,
      ]);

      const catalogPayload = await catalogRes.json().catch(() => null);
      setCatalog(catalogPayload?.data ?? null);

      if (campaignsRes) {
        const payload = await campaignsRes.json().catch(() => null);
        setCampaigns(payload?.data?.campaigns ?? []);
        setSellerId(payload?.data?.sellerId ?? null);

        // Les DEUX portefeuilles de la personne, calculés par l'API (jamais
        // devinés) : c'est ce qui permet d'annoncer le montant réellement débité.
        setWallets({
          customer: Number(payload?.data?.wallets?.customer ?? 0),
          seller: Number(payload?.data?.wallets?.seller ?? 0),
        });
      }

      if (productsRes) {
        const payload = await productsRes.json().catch(() => null);
        setProducts(payload?.data?.products ?? []);
      }
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [liaPrefilled,setLiaPrefilled]=useState(false);
  useEffect(()=>{
    if(liaPrefilled||!sellerId||loading||!catalog)return;
    const params=new URLSearchParams(window.location.search);
    const product=products.find(item=>String(item.id)===params.get("product"));
    if(product){
      const placement=catalog.placements?.find(item=>item.code===params.get("placement"));
      const days=placement?.pricing?.find(item=>item.days===Number(params.get("days")))?.days;
      setForm({...EMPTY_FORM,productId:String(product.id),title:product.title??product.name??"",
        placementCode:placement?.code??"",days:days??1,templateId:catalog.studioTemplates?.find(item=>item.id===params.get("template"))?.id});
    }
    setLiaPrefilled(true);
  },[catalog,liaPrefilled,loading,products,sellerId]);

  const placements = catalog?.placements ?? [];
  const placementsReady = Boolean(catalog?.available) && placements.length > 0;

  const selectedPlacement = useMemo(
    () => placements.find((entry) => entry.code === form.placementCode) || null,
    [placements, form.placementCode],
  );

  const grid = useMemo(() => {
    const settings = catalog?.settings ?? null;
    const days = settings?.offeredDays?.length ? settings.offeredDays : [1, 2, 3, 4, 5, 7];
    return buildPricingGrid({
      days,
      placementPrice24h: selectedPlacement?.price24h ?? null,
      basePrice24h: settings?.basePrice24h ?? 500,
      explicitPrices: explicitPricesFromSettings(settings),
      discount7dPercent: settings?.discount7dPercent ?? 0,
    });
  }, [catalog, selectedPlacement]);

  const price = useMemo(
    () =>
      bannerPriceFor({
        days: form.days,
        placementPrice24h: selectedPlacement?.price24h ?? null,
        basePrice24h: catalog?.settings?.basePrice24h ?? 500,
        explicitPrices: explicitPricesFromSettings(catalog?.settings),
        discount7dPercent: catalog?.settings?.discount7dPercent ?? 0,
      }),
    [form.days, selectedPlacement, catalog],
  );

  /**
   * QUEL portefeuille paiera — et quel sera le solde après.
   *
   * La règle est IDENTIQUE à celle de la base (migration 83) : le montant annoncé
   * ici est exactement celui qui sera débité, sinon le vendeur verrait un solde
   * que le registre refuserait.
   */
  const payment = useMemo(
    () =>
      selectPaymentWallet({
        customerAvailable: wallets.customer,
        sellerAvailable: wallets.seller,
        price,
      }),
    [wallets, price],
  );

  const impact = useMemo(
    () => walletImpactPreview(payment.available, price),
    [payment.available, price],
  );
  const window = useMemo(() => formatWindow(form.startsAt, form.days), [form.startsAt, form.days]);

  const patch = useCallback((next) => setForm(prev=>({...prev,...((next.productId!==undefined||next.objective!==undefined||next.placementCode!==undefined||next.targetUrl!==undefined) ? {imageUrl:"",imageKey:"",receipt:""} : {}),...next})), []);
  const target={productId:form.objective==="product"?form.productId:null,shopId:form.objective==="shop"?sellerId:null,targetUrl:form.objective==="url"?form.targetUrl:null};
  const product=products.find(p=>String(p.id)===String(form.productId));
  const productPhoto=p=>p?.image_url||p?.imageUrl||p?.images?.[0]||"";
  const photos=form.objective==="product"?[productPhoto(product)]:form.objective==="shop"?products.slice(0,3).map(productPhoto):[];

  /** Envoie la campagne : le serveur revalide tout, calcule le prix et débite. */
  async function submit(humanReview = false) {
    if(!acceptRules || !form.receipt || busy)return;
    setBusy(true);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous pour lancer une campagne." });
        return;
      }

      const response = await fetch("/api/banners/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          placementCode: form.placementCode,
          days: form.days,
          startsAt: form.startsAt || null,
          title: form.title,
          subtitle: form.subtitle,
          badge: form.badge,
          objective: form.objective,
          productId: form.objective === "product" ? form.productId : null,
          shopId: form.objective === "shop" ? sellerId : null,
          targetUrl: form.objective === "url" ? form.targetUrl : null,
          ctaType: form.ctaType,
          imageUrl: form.imageUrl,
          imageKey: form.imageKey,
          receipt: form.receipt, renderedPrice:form.renderedPrice??null, submitForReview:true, acceptRules, humanReview,
        }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setNotice({
          type: "error",
          text: payload?.error || "Campagne refusée.",
          details: payload?.details ?? null,
        });
        return;
      }

      setNotice({ type: "success", text: payload.data?.notice || payload.data?.message || "Campagne créée." });
      setForm({ ...EMPTY_FORM, placementCode: form.placementCode, days: form.days });
      setStep(1);
      setTab("campaigns");
      await load();
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  const canContinue = [
    form.objective === "product" ? Boolean(form.productId) : form.objective === "shop" ? Boolean(sellerId) : /^https?:\/\/\S+$/i.test(form.targetUrl),
    Boolean(form.placementCode),
    Boolean(form.imageUrl && form.receipt) && String(form.title || "").trim().length >= 3,
    true,
  ];

  return (
    <MainLayout>
      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* ── En-tête ─────────────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 flex items-center gap-2">
              <span className="material-icons text-orange-500" aria-hidden="true">campaign</span>
              Promouvoir
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Achetez un emplacement, choisissez votre visuel, IBXpress gère la programmation,
              la file d&apos;attente et la rotation.
            </p>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white px-5 py-4 text-right min-w-[260px]">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
              {payment.walletType === "seller" ? "Solde IBX (gains vendeur)" : "Solde IBX disponible"}
            </p>
            <p className="text-2xl font-extrabold text-gray-900">{money(payment.available)}</p>

            {/* Détail des deux portefeuilles : jamais un montant mélangé, jamais
                un montant inventé. */}
            <p className="text-[11px] text-gray-500 mt-1">
              Portefeuille client : {money(wallets.customer)}
              {wallets.seller > 0 && <> · gains vendeur : {money(wallets.seller)}</>}
            </p>

            <Link href="/wallet" className="text-xs font-semibold text-orange-500 hover:underline">
              Recharger mon solde →
            </Link>
          </div>
        </div>

        {notice && (
          <div
            className={`mb-5 rounded-2xl border p-4 text-sm ${
              notice.type === "error"
                ? "bg-red-50 border-red-200 text-red-700"
                : "bg-green-50 border-green-200 text-green-700"
            }`}
          >
            <p className="font-semibold">{notice.text}</p>
            {Array.isArray(notice.details) && notice.details.length > 0 && (
              <ul className="list-disc list-inside mt-1 text-xs">
                {notice.details.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {catalog && !catalog.available && (
          <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="font-semibold">La régie publicitaire n&apos;est pas encore activée.</p>
            <p className="text-xs mt-1">
              {catalog.notice || "La migration 82 doit être exécutée sur la base de données."}
            </p>
          </div>
        )}

        {/* ── Onglets ─────────────────────────────────────────────────────── */}
        <div className="flex gap-2 mb-6">
          <button
            type="button"
            onClick={() => setTab("new")}
            className={`px-4 py-2 rounded-full text-sm font-bold transition-colors ${
              tab === "new" ? "bg-orange-500 text-white" : "bg-white text-gray-600 border border-gray-200"
            }`}
          >
            Nouvelle campagne
          </button>
          <button
            type="button"
            onClick={() => setTab("campaigns")}
            className={`px-4 py-2 rounded-full text-sm font-bold transition-colors ${
              tab === "campaigns" ? "bg-orange-500 text-white" : "bg-white text-gray-600 border border-gray-200"
            }`}
          >
            Mes campagnes ({campaigns.length})
          </button>
        </div>

        {loading && <p className="text-sm text-gray-400">Chargement…</p>}

        {!loading && tab === "campaigns" && (
          <CampaignBoard campaigns={campaigns} onRefresh={load} onDuplicate={campaign=>{
            setForm({...EMPTY_FORM,objective:campaign.objective,productId:campaign.productId??"",targetUrl:campaign.targetUrl??"",placementCode:campaign.placementCode,days:campaign.days,
              title:campaign.title,subtitle:campaign.subtitle??"",ctaType:campaign.ctaType,mode:campaign.imageUrl?"full":"original",uploadUrl:campaign.imageUrl??""});
            setAcceptRules(false);setStep(1);setTab("new");
          }}/>
        )}

        {!loading && tab === "new" && placementsReady && (
          <div className="rounded-3xl border border-gray-100 bg-white p-5 md:p-7">
            {/* Fil des étapes */}
            <div className="flex flex-wrap items-center gap-2 mb-6">
              {STEPS.map((entry, index) => {
                const done = step > entry.id;
                const current = step === entry.id;
                return (
                  <div key={entry.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => entry.id < step && setStep(entry.id)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                        current
                          ? "bg-orange-500 text-white"
                          : done
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-100 text-gray-400"
                      }`}
                    >
                      <span className="material-icons text-sm" aria-hidden="true">
                        {done ? "check" : entry.icon}
                      </span>
                      {entry.label}
                    </button>
                    {index < STEPS.length - 1 && (
                      <span className="material-icons text-gray-300 text-sm" aria-hidden="true">
                        chevron_right
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ── Étape 1 : quoi promouvoir ─────────────────────────────── */}
            {step === 1 && (
              <div className="grid grid-cols-1 gap-4">
                <h2 className="text-lg font-bold text-gray-900">Que voulez-vous promouvoir ?</h2>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {BANNER_OBJECTIVES.map((objective) => (
                    <button
                      key={objective}
                      type="button"
                      onClick={() => patch({ objective })}
                      className={`rounded-2xl border p-4 text-left transition-colors ${
                        form.objective === objective
                          ? "border-orange-400 bg-orange-50"
                          : "border-gray-100 hover:border-orange-200"
                      }`}
                    >
                      <span className="material-icons text-orange-500" aria-hidden="true">
                        {objective === "product" ? "inventory_2" : objective === "shop" ? "storefront" : "link"}
                      </span>
                      <p className="font-bold text-gray-900 text-sm mt-1">{BANNER_OBJECTIVE_LABELS[objective]}</p>
                    </button>
                  ))}
                </div>

                {form.objective === "product" && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">Produit à promouvoir</label>
                    {products.length === 0 ? (
                      <p className="text-sm text-gray-400">
                        Aucun produit publié pour l&apos;instant. Publiez d&apos;abord un produit dans votre boutique.
                      </p>
                    ) : (
                      <select
                        value={form.productId}
                        onChange={(event) => {
                          const picked = products.find((item) => String(item.id) === event.target.value);
                          patch({
                            productId: event.target.value,
                            title: form.title || String(picked?.title ?? ""),
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white"
                      >
                        <option value="">— Sélectionner un produit —</option>
                        {products.map((item) => (
                          <option key={String(item.id)} value={String(item.id)}>
                            {String(item.title ?? "Produit")}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {form.objective === "shop" && (
                  <p className="text-sm text-gray-600">
                    Votre boutique sera mise en avant :{" "}
                    <span className="font-semibold">
                      {sellerId ? "boutique liée à votre compte" : "aucune boutique liée"}
                    </span>.
                  </p>
                )}

                {form.objective === "url" && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">Adresse à ouvrir</label>
                    <input
                      type="url"
                      value={form.targetUrl}
                      onChange={(event) => patch({ targetUrl: event.target.value })}
                      placeholder="https://…"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                    />
                  </div>
                )}
              </div>
            )}

            {/* ── Étape 2 : emplacement ─────────────────────────────────── */}
            {step === 2 && (
              <div className="grid grid-cols-1 gap-4">
                <h2 className="text-lg font-bold text-gray-900">Choisissez l&apos;emplacement</h2>
                <p className="text-sm text-gray-500">
                  Le format est imposé par l&apos;emplacement : vous n&apos;avez aucun pixel à calculer.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {placements.map((placement) => {
                    const full = placement.free <= 0;
                    const refusal = (placement.capacityMode ?? catalog?.settings?.capacityMode) === "refuse";
                    const blocked = full && refusal;
                    return (
                      <button
                        key={placement.code}
                        type="button"
                        disabled={blocked}
                        onClick={() => patch({ placementCode: placement.code })}
                        className={`relative rounded-2xl border p-4 pl-20 text-left transition-colors ${
                          form.placementCode === placement.code
                            ? "border-orange-400 bg-orange-50"
                            : blocked
                            ? "border-gray-100 opacity-60 cursor-not-allowed"
                            : "border-gray-100 hover:border-orange-200"
                        }`}
                      >
                        <span className="absolute left-3 top-3" aria-hidden="true" dangerouslySetInnerHTML={{__html:placementSvg(placement.code)}}/>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900 text-sm truncate">{placement.label}</p>
                            <p className="text-xs text-slate-600">{placement.description}</p>
                            <p className="text-xs text-gray-500">
                              {placement.width} × {placement.height} · {placement.capacity} place(s)
                            </p>
                          </div>
                          <span className="text-xs font-bold text-orange-600 shrink-0">
                            {money(placement.price24h ?? catalog?.settings?.basePrice24h ?? 0)} / 24 h
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px]">
                          <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full font-bold">
                            {placement.active} en diffusion
                          </span>
                          {placement.queued > 0 && (
                            <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-bold">
                              {placement.queued} en file d&apos;attente
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              blocked ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-600"
                            }`}
                          >
                            {blocked
                              ? "Complet — choisissez un autre emplacement"
                              : full
                              ? `${placement.free} libre(s) · file d'attente possible`
                              : `${placement.free} place(s) libre(s)`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── Étape 3 : visuel ──────────────────────────────────────── */}
            {step === 3 && (
              <div className="grid grid-cols-1 gap-4">
                <h2 className="text-lg font-bold text-gray-900">Votre visuel</h2>
                <AdsStudio placement={selectedPlacement} value={form} patch={patch} photos={photos} price={product?money(product.price):""} target={target} availableTemplates={catalog?.studioTemplates}/>
              </div>
            )}

            {/* ── Étape 4 : durée, prix, paiement ───────────────────────── */}
            {step === 4 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="grid grid-cols-1 gap-4">
                  <h2 className="text-lg font-bold text-gray-900">Durée et paiement</h2>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {grid.map((line) => (
                      <button
                        key={line.days}
                        type="button"
                        onClick={() => patch({ days: line.days })}
                        className={`rounded-xl border p-3 text-center transition-colors ${
                          form.days === line.days
                            ? "border-orange-400 bg-orange-50"
                            : "border-gray-100 hover:border-orange-200"
                        }`}
                      >
                        <span className="block text-lg font-extrabold text-gray-900">{line.days}</span>
                        <span className="block text-[11px] text-gray-500">
                          {line.days > 1 ? "jours" : "jour"}
                        </span>
                        <span className="block text-[11px] font-bold text-orange-600 mt-1">
                          {money(line.price)}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">
                      Début de la diffusion (facultatif)
                    </label>
                    <input
                      type="datetime-local"
                      value={form.startsAt}
                      onChange={(event) => patch({ startsAt: event.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">
                      Laissez vide pour démarrer dès qu&apos;une place est disponible.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-gray-100 p-4">
                    <h3 className="text-sm font-bold text-gray-800 mb-3">Programmation</h3>
                    <p className="text-xs text-gray-500">
                      Début : <span className="font-semibold text-gray-700">{window.start}</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      Fin : <span className="font-semibold text-gray-700">{window.end}</span>
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      Emplacement : <span className="font-semibold text-gray-700">{selectedPlacement?.label}</span>
                    </p>
                  </div>
                </div>

                <div className="rounded-3xl border border-gray-100 bg-gray-50 p-5 h-fit">
                  <h3 className="text-sm font-bold text-gray-800 mb-4">Récapitulatif</h3>

                  <div className="flex items-center justify-between text-sm py-1.5">
                    <span className="text-gray-500">
                      {form.days} jour{form.days > 1 ? "s" : ""} × {money(price / Math.max(1, form.days))}
                    </span>
                    <span className="font-semibold text-gray-900">{money(price)}</span>
                  </div>

                  <div className="h-px bg-gray-200 my-3" />

                  <div className="flex items-center justify-between text-sm py-1">
                    <span className="text-gray-500">
                      Solde IBX {payment.walletType === "seller" ? "(gains vendeur)" : "(portefeuille client)"}
                    </span>
                    <span className="font-semibold text-gray-900">{money(impact.available)}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm py-1">
                    <span className="text-gray-500">Total à régler</span>
                    <span className="font-semibold text-gray-900">{money(impact.total)}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm py-1">
                    <span className="text-gray-500">Solde après paiement</span>
                    <span className={`font-extrabold ${impact.sufficient ? "text-green-600" : "text-red-600"}`}>
                      {money(impact.after)}
                    </span>
                  </div>

                  {!impact.sufficient && (
                    <div className="mt-3 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      Il manque <span className="font-bold">{money(impact.shortfall)}</span> sur votre solde.
                      Vous pouvez enregistrer la campagne puis la régler après une recharge.
                    </div>
                  )}

                  {form.imageUrl&&<img src={form.imageUrl} alt="Visuel final" className="mt-3 w-full rounded-xl"/>}
                  <label className="mt-3 block text-xs text-slate-700"><input type="checkbox" checked={acceptRules} onChange={event=>setAcceptRules(event.target.checked)}/> {STUDIO_RULES}</label>
                  <button
                    type="button"
                    disabled={busy || !acceptRules}
                    onClick={() => void submit()}
                    className={`mt-4 w-full py-3 rounded-full font-bold text-white transition-colors ${
                      busy ? "bg-gray-300 cursor-not-allowed" : "bg-orange-500 hover:bg-orange-600"
                    }`}
                  >
                    {busy ? "Vérification…" : "Analyser ma publicité"}
                  </button>

                  <button type="button" onClick={()=>void submit(true)} disabled={busy||!acceptRules} className="mt-2 w-full text-xs font-bold text-orange-800">Demander une vérification humaine</button>
                </div>
              </div>
            )}

            {/* ── Navigation entre les étapes ───────────────────────────── */}
            <div className="flex items-center justify-between gap-3 mt-7 pt-5 border-t border-gray-100">
              <button
                type="button"
                disabled={step === 1}
                onClick={() => setStep((value) => Math.max(1, value - 1))}
                className={`px-5 py-2.5 rounded-full text-sm font-bold transition-colors ${
                  step === 1 ? "text-gray-300 cursor-not-allowed" : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                Retour
              </button>

              {step < 4 ? (
                <button
                  type="button"
                  disabled={!canContinue[step - 1]}
                  onClick={() => setStep((value) => Math.min(4, value + 1))}
                  className={`px-7 py-2.5 rounded-full text-sm font-bold text-white transition-colors ${
                    !canContinue[step - 1] ? "bg-gray-300 cursor-not-allowed" : "bg-orange-500 hover:bg-orange-600"
                  }`}
                >
                  Continuer
                </button>
              ) : (
                <span className="text-xs text-gray-400">
                  L&apos;administration gère ensuite la file d&apos;attente et la rotation.
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
