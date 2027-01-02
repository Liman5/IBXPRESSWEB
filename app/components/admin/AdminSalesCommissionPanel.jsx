"use client";
import {useEffect,useState,useCallback} from "react";
import {getAccessToken} from "../../lib/delivery/clientApi";
import {useAdminNotice} from "./AdminSaveFeedback";
const percent=n=>String(n/100);
const bps=s=>{const n=Number(s);if(s.trim()===""||!Number.isFinite(n)||n<0||n>50||Math.abs(n*100-Math.round(n*100))>1e-7)throw Error("Saisissez un taux de 0 à 50 %, avec deux décimales maximum.");return Math.round(n*100);};
export default function AdminSalesCommissionPanel(){
 const [policy,setPolicy]=useState(null),[categories,setCategories]=useState([]),[rate,setRate]=useState("10"),[overrides,setOverrides]=useState({}),[busy,setBusy]=useState(false),[notice,setNotice]=useAdminNotice(null);
 const apply=p=>{setPolicy(p);setRate(percent(p.default_bps));setOverrides(Object.fromEntries(Object.entries(p.category_bps).map(([k,v])=>[k,percent(v)])));};
 const request=async(method="GET",body)=>{const token=await getAccessToken();if(!token)throw Error("Connectez-vous à l’administration.");const r=await fetch("/api/admin/sales-commissions",{method,cache:"no-store",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});const x=await r.json();if(!r.ok||!x.ok)throw Error(x.error||"Configuration indisponible.");return x;};
 const load=useCallback(async()=>{setBusy(true);try{const x=await request();const data=x.data||x;apply(data.policy);setCategories(data.categories);}catch(e){setNotice({type:"error",text:e.message});}finally{setBusy(false);}},[]);
 useEffect(()=>{void load();},[load]);
 async function save(e){e.preventDefault();try{const category_bps=Object.fromEntries(Object.entries(overrides).map(([k,v])=>[k,bps(v)]));const default_bps=bps(rate);if(!window.confirm("Appliquer ces taux uniquement aux prochaines ventes ?"))return;setBusy(true);const x=await request("PUT",{confirm:true,version:policy.version,default_bps,category_bps});apply((x.data||x).policy);setNotice({type:"success",text:"Les prochains paiements utiliseront les nouveaux taux."});}catch(e){setNotice({type:"error",text:e.message});}finally{setBusy(false);}}
 return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:bg-slate-900 dark:border-slate-700">
  <h2 className="text-xl font-semibold">Commissions sur les ventes</h2>
  <p className="mt-2 text-sm text-slate-500">Le taux est prélevé sur le prix payé des articles après remise, hors livraison. Il ne modifie ni les taux de change ni les anciennes ventes. Une catégorie peut appliquer son propre taux, y compris 0 %.</p>
  {notice&&<p role={notice.type==="error"?"alert":"status"} className={notice.type==="error"?"mt-3 text-red-700":"mt-3 text-green-700"}>{notice.text}</p>}
  {!policy?<button type="button" disabled={busy} onClick={load} className="mt-4 rounded-xl border px-4 py-2">Actualiser</button>:<form onSubmit={save} className="mt-5 space-y-5">
   <label className="block font-medium">Taux global (%) <input aria-label="Taux global" required type="number" min="0" max="50" step="0.01" value={rate} onChange={e=>setRate(e.target.value)} className="mt-2 block w-40 rounded-lg border p-2"/></label>
   <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">Sur un article à 10 000 FCFA sans remise : commission IBXpress <strong>{Math.round(10000*(Number(rate)||0)/100).toLocaleString("fr-FR")} FCFA</strong>. Le vendeur reçoit le reste, hors livraison.</div>
   <h3 className="font-semibold">Taux particuliers par catégorie</h3>
   <div className="grid gap-3 sm:grid-cols-2">{categories.map(c=><div key={c.value} className="rounded-xl border p-3"><label className="flex items-center gap-2"><input type="checkbox" checked={Object.hasOwn(overrides,c.value)} onChange={e=>setOverrides(old=>{const next={...old};if(e.target.checked)next[c.value]=rate;else delete next[c.value];return next;})}/><span className="font-medium">{c.label}</span></label>{Object.hasOwn(overrides,c.value)?<input aria-label={"Taux "+c.label} className="mt-2 w-28 rounded border p-2" type="number" required min="0" max="50" step="0.01" value={overrides[c.value]} onChange={e=>setOverrides(old=>({...old,[c.value]:e.target.value}))}/>:<p className="mt-2 text-sm text-slate-500">Taux global : {rate} %</p>}</div>)}</div>
   <button disabled={busy} className="rounded-xl bg-orange-600 px-5 py-3 text-white font-semibold disabled:opacity-50">Enregistrer les commissions</button><span className="ml-3 text-sm text-slate-500">Version {policy.version}</span>
  </form>}
 </section>;
}
