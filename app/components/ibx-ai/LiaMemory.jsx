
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
  try{setData(await request(method,method==="PUT"?data:undefined));show([]);topic("");write("");setStatus(method==="DELETE"?"Préférences effacées.":"Préférences enregistrées.");}
  catch(error){setStatus(error.message);}
  finally{setBusy(false);}
 }
const [slot,topic]=useState(""),[value,write]=useState(""),[offset,page]=useState(0)
 const [facts,show]=useState([])
 async function manage(op="list",key=slot,start=offset){
 setBusy(true)
 try{
 const call=async body=>{const token=await getAccessToken();const r=await fetch("/api/ibx-ai/memory",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});if(!r.ok)throw Error();return (await r.json()).data}
 if(op!=="list"){await call({op,slot:key,value});topic("");write("")}
 const result=await call({op:"list",offset:start})
 show(result.facts);page(start);setStatus(result.available?"Les souvenirs et l’historique sont indépendants.":"Mémoire étendue non activée.")
 }catch{setStatus("Mémoire indisponible. Vérifiez les réglages et retirez tout code confidentiel.")}
 finally{setBusy(false)}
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
     <button type="button" disabled={busy} className="text-red-800" onClick={()=>confirm("Effacer les souvenirs et préférences en conservant l’historique ?")&&void save("DELETE")}>Effacer la mémoire</button>
   </div>
   <small>Le mode temporaire garde l’historique sans enrichir la mémoire.</small>
   <button type="button" disabled={busy} className="text-left font-semibold text-indigo-700" onClick={()=>void manage()}>Mes souvenirs</button>
   {facts.map(x=><div key={x.slot} className="flex gap-3"><button type="button" className="flex-1 text-left" onClick={()=>{topic(x.slot);write(x.value)}}><b>{x.slot}</b> · {x.value}</button><button disabled={busy} type="button" onClick={()=>void manage("forget",x.slot)}>Oublier</button></div>)}
   {offset>0&&<button type="button" onClick={()=>void manage("list","",offset-50)}>Précédent</button>}
   {facts.length===50&&<button type="button" onClick={()=>void manage("list","",offset+50)}>Suivant</button>}
   {data.enabled&&!temporary&&<><input className="rounded-lg border p-2" value={slot} maxLength={80} placeholder="Sujet, par exemple devise" onChange={e=>topic(e.target.value)}/><textarea className="rounded-lg border p-2" placeholder="Information à retenir" value={value} maxLength={512} onChange={e=>write(e.target.value)}/><button type="button" className="rounded-xl bg-indigo-700 p-2 text-white" disabled={busy||!slot||!value} onClick={()=>void manage("save")}>Retenir ou remplacer ce souvenir</button></>}
   {status&&<p role="status" className="text-xs text-slate-600">{status}</p>}
 </div>;
}
