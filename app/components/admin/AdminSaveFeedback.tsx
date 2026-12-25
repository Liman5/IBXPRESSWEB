"use client";
import React,{useCallback,useEffect,useRef,useState} from "react";
import {CheckCircle2,AlertCircle} from "lucide-react";
type Feedback={message:string;success:boolean};
export function notifyAdminResult(message:string,success=true){
 if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent<Feedback>("ibx-admin-result",{detail:{message:message||"Modification enregistrée.",success}}));
}
export function notifyAfterAdminNavigation(message:string){
 try{sessionStorage.setItem("ibx-admin-result-next",message);}catch{notifyAdminResult(message);}
}
export function useAdminNotice(initial:any){
 const [notice,set]=useState(initial);
 const update=useCallback((value:any)=>{
   set(value);
   if(value?.type==="success")notifyAdminResult(value.text);
 },[]);
 return [notice,update] as const;
}
export default function AdminSaveFeedback(){
 const [feedback,set]=useState<Feedback|null>(null),dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
   function receive(e:Event){set((e as CustomEvent<Feedback>).detail);}
   window.addEventListener("ibx-admin-result",receive);
   try{const pending=sessionStorage.getItem("ibx-admin-result-next");if(pending){sessionStorage.removeItem("ibx-admin-result-next");set({message:pending,success:true});}}catch{}
   return()=>window.removeEventListener("ibx-admin-result",receive);
 },[]);
 useEffect(()=>{const el=dialog.current;if(feedback&&el&&!el.open)el.showModal();else if(!feedback&&el?.open)el.close();},[feedback]);
 return <dialog ref={dialog} aria-labelledby="admin-result-title" onCancel={()=>set(null)} onClose={()=>set(null)}
  className="m-auto max-w-[90vw] w-[380px] rounded-2xl bg-white p-6 text-center shadow-xl backdrop:bg-black/40">
  {feedback&&<><div className="mx-auto mb-3 flex w-14 h-14 items-center justify-center rounded-full" style={{background:feedback.success?"#dcfce7":"#fee2e2",color:feedback.success?"#15803d":"#b91c1c"}}>{feedback.success?<CheckCircle2 size={30}/>:<AlertCircle size={30}/>}</div>
  <h2 id="admin-result-title" className="text-xl font-bold text-gray-900">{feedback.success?"Modification enregistrée":"Échec de l’opération"}</h2>
  <p className="mt-2 mb-5 text-sm text-gray-600">{feedback.message}</p>
  <button type="button" autoFocus onClick={()=>set(null)} className="w-full rounded-xl bg-gray-900 px-4 py-3 font-semibold text-white">OK</button></>}
 </dialog>;
}
