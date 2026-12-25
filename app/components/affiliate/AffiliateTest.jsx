"use client";
import {useEffect,useState} from "react";
import {requestTest} from "./Links";
import {notifyAdminResult} from "../admin/AdminSaveFeedback";
import s from "./board.module.css";
const money=n=>Number(n||0).toLocaleString("fr-FR")+" FCFA";
const steps=["none","joined","linked","clicked","ordered","validated","credited"];
const names=["Inscription","Lien de test","Clic simulé","Commande fictive","Livraison / protection","Crédit fictif"];
export default function AffiliateTest({admin=false,filters,identity}){
 const [data,set]=useState(null),[busy,wait]=useState(false),[msg,say]=useState(""),[accepted,accept]=useState(false),[rate,setRate]=useState(10),[share,setShare]=useState(50);
 useEffect(()=>{let live=true;set(null);say("");if(identity)requestTest().then(v=>{if(live)set(v)}).catch(e=>{if(live&&admin)say(e.message)});return()=>{live=false}},[identity,admin]);
 async function run(op,params={}){
   if(busy)return;wait(true);say("");
   try{await requestTest({op,...params});const v=await requestTest();set(v);if(op==="test_reset"||op==="test_activate")accept(false);if(admin&&["test_activate","test_stop","test_reset"].includes(op))notifyAdminResult(op==="test_stop"?"Mode test arrêté.":"Simulation enregistrée.");}
   catch(e){say(e.message);if(admin)notifyAdminResult(e.message,false)}finally{wait(false)}
 }
 if(!admin&&!data?.active)return null;
 const active=data?.active===true,stage=data?.stage;
 const go=(op,params)=>()=>run(op,params);
 return <section className={s.rules} style={{border:"2px solid #8eb8a4",background:"#f1faf4"}}>
  <h3>Mode test privé · Affiliation</h3>
  <p><b>Aucun achat, aucune commission ni écriture de portefeuille réelle.</b> Le solde disponible de ton portefeuille client est copié en lecture seule au démarrage, puis les opérations n’affectent que la simulation.</p>
  {admin&&<>
    <p>Utilise ce bouton plutôt que « Ouvrir le programme » si la plateforme n’a pas encore de commission réelle. Les taux ci-dessous sont fictifs et tes sélections de catégories/produits servent au catalogue de test.</p>
    <div className={s.grid}>
      <label>Taux de commission IBXpress fictif (%)<input type="number" min={.01} max={50} step={.01} value={rate} onChange={e=>setRate(e.target.value===""?"":+e.target.value)}/></label>
      <label>Part fictive versée à l’affilié (%)<input type="number" min={.01} max={100} step={.01} value={share} onChange={e=>setShare(e.target.value===""?"":+e.target.value)}/></label>
    </div>
    <div className={s.bar}>
      <button type="button" disabled={busy||!data||!rate||rate<=0||rate>50||!share||share<=0||share>100||filters?.invalidSelection}
        onClick={()=>{if(!active||confirm("Recommencer la simulation avec ces paramètres fictifs ?"))run("test_activate",{...filters,rate,share})}}>
        {active?"Recommencer avec ces paramètres":"Activer le mode test affiliation"}
      </button>
      {active&&<button type="button" disabled={busy} onClick={()=>{if(confirm("Arrêter seulement la simulation ?"))run("test_stop")}}>Arrêter le mode test</button>}
    </div>
    <p>{active?"Mode test actif sur ton compte : ouvre aussi Affiliation dans l’application.":"Mode test inactif. Aucun changement aux règles réelles."}</p>
  </>}
  {msg&&<p role="alert">{msg}</p>}
  {active&&<>
    <div className={s.grid}><section>Solde de départ copié<strong>{money(data.referenceBalance)}</strong></section><section>Solde simulé<strong>{money(data.fictitiousBalance)}</strong></section><section>Commission fictive créditée<strong>{money(data.earned)}</strong></section></div>
    <p>Taux de test {data.rate} % · part affiliée {data.share} % · {data.delay} jour(s) de délai simulé</p>
    <ol style={{display:"flex",flexWrap:"wrap",gap:14,paddingLeft:20}}>{names.map((name,i)=><li key={name} style={{color:steps.indexOf(stage)>i?"#12613f":"#514d46",fontWeight:steps.indexOf(stage)>i?700:400}}>{steps.indexOf(stage)>i?"✓ ":""}{name}</li>)}</ol>
    {stage==="none"&&<><p>{data.terms}</p><label><input type="checkbox" checked={accepted} onChange={e=>accept(e.target.checked)}/> J’accepte les conditions de simulation.</label><button type="button" disabled={!accepted||busy} onClick={go("test_join",{accepted:true})}>Rejoindre en mode test</button></>}
    {stage==="joined"&&<><h4>Choisir un article à promouvoir</h4><p>Le produit fictif permet de tester même sans article éligible. Les autres articles sont issus du catalogue, mais aucune vraie commande ne sera créée.</p><div className={s.productChecks}>{data.catalog.map(p=><button type="button" disabled={busy} key={p.product} onClick={go("test_link",{product:p.product})}>{p.title} · {money(p.price)} · gain test {money(p.potential)}</button>)}</div></>}
    {data.selected&&<p><b>{data.selected.title}</b> · {money(data.selected.price)} · commission fictive : {money(data.selected.potential)}</p>}
    {stage==="linked"&&<><p>Lien privé de démonstration préparé. Il n’est pas partageable et ne suit aucun vrai visiteur.</p><button type="button" disabled={busy} onClick={go("test_click")}>Simuler un clic</button></>}
    {stage==="clicked"&&<button type="button" disabled={busy} onClick={go("test_order")}>Simuler une commande payée</button>}
    {stage==="ordered"&&<><p>En attente : {money(data.pending)}. Simule la livraison et la fin des délais de protection.</p><button type="button" disabled={busy} onClick={go("test_validate")}>Simuler la livraison et la fin de protection</button></>}
    {stage==="validated"&&<><p>Commission fictive validée : {money(data.approved)}</p><button type="button" disabled={busy} onClick={go("test_credit")}>Créditer le solde fictif</button></>}
    {["ordered","validated"].includes(stage)&&<button type="button" disabled={busy} onClick={go("test_cancel")}>Simuler une annulation</button>}
    {stage==="credited"&&<p role="status">Test réussi : {money(data.earned)} ajoutés au solde simulé, rien au portefeuille réel.</p>}
    {stage==="cancelled"&&<p>Commande fictive annulée. Aucun gain versé.</p>}
    <p>Clics fictifs : {data.clicks} · commandes fictives : {data.orders}</p>
    <button type="button" disabled={busy} onClick={()=>{if(confirm("Réinitialiser uniquement la simulation ?"))run("test_reset")}}>Recommencer le parcours de test</button>
    <button type="button" disabled={busy} onClick={()=>requestTest().then(set).catch(e=>say(e.message))}>Actualiser le test</button>
  </>}
 </section>;
}
