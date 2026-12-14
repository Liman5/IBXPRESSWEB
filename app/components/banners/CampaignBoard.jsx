"use client";

/**
 * IBXpress – Régie publicitaire : « Mes campagnes ».
 *
 * Chaque campagne affiche son ÉTAT RÉEL, sa place dans la file d'attente et ses
 * statistiques (impressions, clics, taux de clic) lues à la demande — jamais des
 * chiffres inventés pour remplir l'écran. Le vendeur peut régler une campagne en
 * attente de paiement, la mettre en pause, la reprendre ou l'annuler.
 */

import { useCallback, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import {
  BANNER_CTA_LABELS,
  BANNER_STATUS_LABELS,
  BANNER_STATUS_STYLES,
} from "../../lib/banners/constants";

function money(value) {
  return `${(Number(value) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FCFA`;
}

function shortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Actions possibles selon l'état — le serveur revalide de toute façon. */
function actionsFor(campaign) {
  const { status } = campaign;
  if (status === "draft" && campaign.studioReview?.decision === "human") return ["review"];
  if (status === "paid" || (["draft", "pending_review"].includes(status) && campaign.paymentRecorded && ["approved", "human_approved"].includes(campaign.studioReview?.decision))) return ["pay"];
  if (status === "pending_payment") return ["pay", "cancel"];
  if(campaign.refundable)return ["refund"];
  return [];
}

const ACTION_LABELS = {
  pay: "Régler maintenant",
  cancel: "Annuler",
  refund:"Annuler ma réservation",
  resume: "Reprendre",
  end: "Terminer",
};

import {selectPaymentWallet} from "../../lib/banners/pricing";
export default function CampaignBoard({ campaigns, onRefresh, onDuplicate }) {
  const [period,setPeriod]=useState(7);
  const [status,setStatus]=useState("");
  const [busyId, setBusyId] = useState(null);
  const [openStats, setOpenStats] = useState(null);
  const [stats, setStats] = useState({});
  const [message, setMessage] = useState(null);

  const act = useCallback(
    async (campaignId, action) => {
      const selected=campaigns.find(c=>c.id===campaignId);
      if(action==="refund"&&!window.confirm("Annuler et rembourser "+selected.price+" "+selected.currency+" au Wallet d’origine ? Le visuel sera conservé."))return;
      setBusyId(campaignId);
      setMessage(null);
      try {
        const token = await getAccessToken();
        let wallet;
        if(action==="pay"&&!selected?.paymentRecorded&&selected?.status!=="paid"){
          const data=await fetch("/api/banners/campaigns",{headers:{Authorization:"Bearer "+token},cache:"no-store"}).then(r=>r.json());
          if(!data.ok)throw Error("Solde indisponible")
          const {customer,seller}=data.data.wallets;
          const choice=selectPaymentWallet({customerAvailable:customer,sellerAvailable:seller,price:selected.price})
          wallet=choice.walletType
          if(!window.confirm(selected.title+" · "+selected.placementLabel+" · "+selected.days+" jours\nConfirmer "+selected.price+" "+selected.currency+" sur le Wallet "+(wallet==="customer"?"client":"vendeur")+" ? Remboursement intégral uniquement avant diffusion."))return
        }
        const response = await fetch(`/api/banners/campaigns/${campaignId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action:action==="pay"?(selected?.paymentRecorded||selected?.status==="paid"?"publish":"confirm"):action,revision:selected?.revision,wallet }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.ok) {
          setMessage({ type: "error", text: payload?.error || "Action impossible." });
          return;
        }
        setMessage({ type: "success", text: payload.data?.message || "Campagne mise à jour." });
        if(action==="review"||action==="pay") setStatus("");
        await onRefresh?.();
      } catch {
        setMessage({ type: "error", text: "Serveur injoignable." });
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh,campaigns],
  );

  const loadStats = useCallback(
    async (campaignId) => {
      if (openStats === campaignId) {
        setOpenStats(null);
        return;
      }
      setOpenStats(campaignId);
      if (stats[campaignId]) return;

      try {
        const token = await getAccessToken();
        const response = await fetch(`/api/banners/campaigns/${campaignId}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);
        if (payload?.data?.stats) {
          setStats((prev) => ({ ...prev, [campaignId]: payload.data.stats }));
        }
      } catch {
        // Statistiques indisponibles : on n'invente rien, on n'affiche rien.
      }
    },
    [openStats, stats],
  );

  if (!campaigns || campaigns.length === 0) {
    return (
      <div className="rounded-3xl border border-gray-100 bg-white p-10 text-center">
        <span className="material-icons text-4xl text-gray-300" aria-hidden="true">campaign</span>
        <p className="font-bold text-gray-800 mt-2">Aucune campagne pour l&apos;instant</p>
        <p className="text-sm text-gray-500">
          Créez votre première campagne : choisissez un produit, un emplacement et une durée.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      {message && (
        <div
          className={`rounded-2xl border p-3 text-sm ${
            message.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-green-50 border-green-200 text-green-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Impressions" value={campaigns.reduce((sum,c)=>sum+c.impressions,0)}/>
        <Stat label="Clics" value={campaigns.reduce((sum,c)=>sum+c.clicks,0)}/>
        <Stat label="Commandes attribuées" value="Suivi indisponible"/>
        <Stat label="Période du détail" value={period+" jours"}/>
      </div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Statut" value={status} onChange={event=>setStatus(event.target.value)} className="rounded-lg border p-2 text-sm">
          <option value="">Tous les statuts</option>
          {[...new Set(campaigns.map(c=>c.status))].map(key=><option key={key} value={key}>{BANNER_STATUS_LABELS[key]??key}</option>)}
        </select>
        <select aria-label="Période" value={period} onChange={event=>setPeriod(Number(event.target.value))} className="rounded-lg border p-2 text-sm">
          <option value={7}>7 jours</option><option value={14}>14 jours</option>
        </select>
      </div>
      {campaigns.filter(c=>!status||c.status===status).map((campaign) => {
        const actions = actionsFor(campaign);
        const ctr = campaign.impressions > 0 ? (campaign.clicks / campaign.impressions) * 100 : 0;

        return (
          <div key={campaign.id} className="rounded-2xl border border-gray-100 bg-white p-4">
            <div className="flex flex-wrap items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={campaign.imageUrl}
                alt={campaign.title}
                className="w-28 h-16 object-cover rounded-xl border border-gray-100 shrink-0"
              />

              <div className="flex-1 min-w-[200px]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-gray-900">{campaign.title}</p>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      BANNER_STATUS_STYLES[campaign.status] ?? "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {BANNER_STATUS_LABELS[campaign.status] ?? campaign.status}
                  </span>
                  {campaign.isSandbox && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700">
                      Simulation
                    </span>
                  )}
                  {campaign.status === "scheduled" && campaign.queuePosition > 1 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                      File d&apos;attente : #{campaign.queuePosition}
                    </span>
                  )}
                </div>

                <p className="text-xs text-gray-500 mt-1">
                  {campaign.placementLabel || campaign.placementCode} · {campaign.days} jour(s) ·{" "}
                  {BANNER_CTA_LABELS[campaign.ctaType] || campaign.ctaType}
                </p>
                <p className="text-xs text-gray-500">
                  {shortDate(campaign.startsAt)} → {shortDate(campaign.endsAt)} · {money(campaign.price)}
                </p>

                {campaign.adminNote && (
                  <p className="text-xs text-amber-700 mt-1">Note IBXpress : {campaign.adminNote}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-gray-600">
                  <span className="font-bold">{campaign.impressions.toLocaleString("fr-FR")}</span> impressions
                  <span className="font-bold">{campaign.clicks.toLocaleString("fr-FR")}</span> clics
                  <span className="font-bold">{ctr.toFixed(2)} %</span> de clic
                  <button
                    type="button"
                    onClick={() => void loadStats(campaign.id)}
                    className="font-semibold text-orange-600 hover:underline"
                  >
                    {openStats === campaign.id ? "Masquer le détail" : "Voir le détail"}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {actions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    disabled={busyId === campaign.id}
                    onClick={() => void act(campaign.id, action)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors ${
                      action === "pay"
                        ? "bg-orange-500 text-white hover:bg-orange-600"
                        : action === "cancel" || action === "end"
                        ? "bg-red-50 text-red-700 hover:bg-red-100"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    } ${busyId === campaign.id ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    {action==="review"?"Vérifier pour publier · sans débit":action==="pay"?(campaign.paymentRecorded || campaign.status==="paid"?"Publier sans nouveau débit":"Payer et publier"):ACTION_LABELS[action] ?? action}
                  </button>
                ))}
              </div>
            </div>

            {onDuplicate&&<button type="button" className="mt-2 text-xs font-bold text-orange-800" onClick={()=>onDuplicate(campaign)}>{campaign.status==="rejected"||campaign.studioReview?.decision==="corrections"?"Corriger ma publicité":campaign.status==="expired"?"Préparer un renouvellement":"Dupliquer"}</button>}
            {campaign.studioReview && <div className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
              <p className="font-bold">{["approved","human_approved"].includes(campaign.studioReview.decision)?"Votre publicité respecte les standards de qualité IBXpress.":campaign.studioReview.decision==="corrections"?"Corrections demandées":"Vérification humaine"} {typeof campaign.studioReview.score==="number"?" · "+campaign.studioReview.score+"/100":""}</p>
              {campaign.studioReview.reason && <p>{campaign.studioReview.reason}</p>}
              {Object.entries(campaign.studioReview.criteria??{}).map(([key,score])=><p key={key}>{key} · {score}/100</p>)}
              {[...(campaign.studioReview.issues??[]),...(campaign.studioReview.recommendations??[]),campaign.studioReview.note].filter(Boolean).map((text,i)=><p key={i}>{text}</p>)}
            </div>}
            {openStats === campaign.id && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                {stats[campaign.id] ? (
                  <div><div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Stat label="Impressions" value={stats[campaign.id].impressions} />
                    <Stat label="Clics" value={stats[campaign.id].clicks} />
                    <Stat label="Taux de clic" value={`${stats[campaign.id].ctr.toFixed(2)} %`} />
                    <Stat label="Vues produit" value={stats[campaign.id].productViews} />
                  </div><StatsGraph daily={stats[campaign.id].daily.slice(-period)}/></div>
                ) : (
                  <p className="text-xs text-gray-400">Chargement des statistiques…</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3">
      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-lg font-extrabold text-gray-900">
        {typeof value === "number" ? value.toLocaleString("fr-FR") : value}
      </p>
    </div>
  );
}

function StatsGraph({daily}){
  if (!daily.length) return null;
  const max=Math.max(1,...daily.map(day=>day.impressions));
  return <div className="mt-3">
    <p className="mb-2 text-xs font-bold text-slate-700">Impressions par jour</p>
    <div className="flex h-24 items-end gap-2" role="img" aria-label={daily.map(day=>day.date+" "+day.impressions).join(", ")}>
      {daily.map(day=><div key={day.date} title={day.date+" · "+day.impressions+" impressions"} className="flex-1 rounded-t bg-orange-500" style={{height:Math.max(1,day.impressions*100/max)+"%"}}/>)}
    </div>
  </div>;
}
