
"use client";
import { useEffect,useState } from "react";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { conversationLanguages } from "../../lib/ibx-ai/preferences";
export default function LiaMemory({temporary,onTemporary}){
 const [data,setData]=useState({enabled:false,language:"auto",writingStyle:"default"});
 const [status,setStatus]=useState("Chargement…");
 const [busy,setBusy]=useState(false);
 async function request(method,body){
  const token=await getAccessToken();
  if(!token)throw new Error("Connectez-vous pour enregistrer vos préférences.");
  const response=await fetch("/api/ibx-ai/preferences",{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok||!result.ok)throw new Error(result.error||"Mémoire indisponible.");
  return result.data;
 }
 useEffect(()=>{
   let active=true;
   request("GET").then(result=>{if(active){setData(result);setStatus("");}}).catch(error=>{if(active)setStatus(error.message)});
   return ()=>{active=false};
 },[]);
 async function save(method){
  setBusy(true);
  try{setData(await request(method,method==="PUT"?data:undefined));setStatus(method==="DELETE"?"Préférences effacées.":"Préférences enregistrées.");}
  catch(error){setStatus(error.message);}
  finally{setBusy(false);}
 }
 return <div className="w-full grid gap-2 rounded-xl bg-white p-3">
   <h3 className="font-bold">Mémoire et personnalisation</h3>
   <label><input type="checkbox" checked={temporary} onChange={event=>onTemporary(event.target.checked)}/> Ignorer la mémoire de compte dans ce chat</label>
   <label><input type="checkbox" checked={data.enabled} onChange={event=>setData({...data,enabled:event.target.checked})}/> Retenir mes préférences sur mon compte</label>
   {data.enabled&&<div className="flex flex-wrap gap-2">
     <label>Langue <select className="rounded border p-1" value={data.language} onChange={e=>setData({...data,language:e.target.value})}>{conversationLanguages.map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label>
     <label>Style <select className="rounded border p-1" value={data.writingStyle} onChange={e=>setData({...data,writingStyle:e.target.value})}><option value="default">Standard</option><option value="concise">Concis</option><option value="detailed">Détaillé</option></select></label>
   </div>}
   <div className="flex gap-3">
     <button type="button" disabled={busy} className="font-bold text-indigo-700" onClick={()=>void save("PUT")}>Enregistrer</button>
     <button type="button" disabled={busy} className="text-red-800" onClick={()=>void save("DELETE")}>Effacer la mémoire</button>
   </div>
   {status&&<p role="status" className="text-xs text-slate-600">{status}</p>}
 </div>;
}
