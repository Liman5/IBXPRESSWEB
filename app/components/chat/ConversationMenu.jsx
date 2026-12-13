
"use client";
import { useState } from "react";
import { chatThemes } from "../../lib/chat/themes";
export default function ConversationMenu({theme,preview,onPreview,onApply,onClose,onMode,contact,onSafety,shop}){
 const [themes,setThemes]=useState(false);
 return <section className="absolute right-3 top-12 z-40 w-[min(22rem,calc(100%-1.5rem))] rounded-2xl border border-slate-200 bg-white p-3 text-sm text-slate-800 shadow-md" aria-label="Options de conversation">
   <div className="mb-2 flex justify-between"><strong>{themes?"Thème du chat":"Options"}</strong><button type="button" onClick={onClose} aria-label="Fermer">✕</button></div>
   {themes?<><div className="grid grid-cols-3 gap-2">
    {Object.entries(chatThemes).map(([key,t])=><button type="button" key={key} aria-pressed={(preview??theme)===key} onClick={()=>onPreview(key)}
      className={"rounded-lg border p-1 "+((preview??theme)===key?"border-orange-600":"border-slate-200")}>
      <span className="block h-11 rounded p-1" style={{background:t.background}}>
       <span className="ml-3 block h-2.5 rounded" style={{background:t.sent}}/><span className="mr-3 mt-1.5 block h-2.5 rounded" style={{background:t.surface}}/>
      </span>
      <span className="text-[10px] font-bold">{t.label}</span>
    </button>)}
   </div>
   <div className="mt-2 grid gap-1">
    <button type="button" onClick={()=>onApply(false)} className="rounded-lg bg-orange-600 p-2 font-bold text-white">Appliquer à cette conversation</button>
    <button type="button" onClick={()=>onApply(true)} className="rounded-lg border p-2">Toutes les conversations</button>
   </div></>:<div className="grid gap-1 text-left">
     <button className="rounded p-2 text-left hover:bg-slate-50" type="button" onClick={()=>onMode("search")}>Rechercher dans la conversation</button>
     <button className="rounded p-2 text-left hover:bg-slate-50" type="button" onClick={()=>setThemes(true)}>Changer le thème</button>
     <button className="rounded p-2 text-left hover:bg-slate-50" type="button" onClick={()=>onMode("media")}>Médias et documents</button>
     <button className="rounded p-2 text-left hover:bg-slate-50" type="button" onClick={()=>onMode("commerce")}>Produits et factures</button>
     {shop&&<a href={shop} className="rounded p-2 hover:bg-slate-50">Ouvrir la boutique</a>}
     <button className="rounded p-2 text-left hover:bg-slate-50" type="button" onClick={onSafety}>Sécurité et contact{contact?" · "+contact:""}</button>
   </div>}
 </section>;
}
