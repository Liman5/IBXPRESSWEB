
"use client";
import {useEffect,useRef,useState} from "react";
import {liaIllustration,liaOrb,welcomeScenes} from "../../lib/ibx-ai/welcome";

export default function LiaWelcome({seller,vision,firstName,onSuggest,enabled}){
 const entries=welcomeScenes(seller,vision);
 const [index,setIndex]=useState(0);
 const [pause,setPause]=useState(false);
 const ref=useRef(null),lastInteraction=useRef(0);
 useEffect(()=>{
   if(!enabled||pause)return;
   let visible=false;
   const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;},{threshold:0.25});
   if(ref.current)observer.observe(ref.current);
   const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
   const timer=setInterval(()=>{
     if(visible&&!document.hidden&&!motion.matches&&Date.now()-lastInteraction.current>4800)setIndex(i=>(i+1)%entries.length);
   },4700);
   return ()=>{observer.disconnect();clearInterval(timer)};
 },[enabled,entries.length,pause]);
 const active=entries[index%entries.length];
 return <section ref={ref} className="mx-auto max-w-3xl px-1 py-2 text-slate-800">
   <div className="flex items-center gap-3">
     <span aria-hidden="true" className="block w-14 shrink-0 motion-safe:animate-[pulse_5s_ease-in-out_infinite] [&_svg]:w-full" dangerouslySetInnerHTML={{__html:liaOrb()}}/>
     <div>
       <p className="text-xs font-bold tracking-wide text-violet-700">IBX AI · Lia</p>
       <h2 className="text-xl font-extrabold">{firstName?"Bonjour, "+firstName+".":"Bonjour, je suis Lia."}</h2>
       <p key={active.id} className="min-h-5 text-sm font-semibold text-indigo-700 motion-safe:animate-fade-in-up">{active.title}</p>
     </div>
   </div>
   <div onMouseEnter={()=>setPause(true)} onMouseLeave={()=>setPause(false)} onFocusCapture={()=>setPause(true)}
     onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget))setPause(false)}}
     className="mt-3 grid min-h-40 grid-cols-[1.2fr_1fr] items-center overflow-hidden rounded-2xl border border-indigo-100 px-4 py-2"
     style={{backgroundImage:"linear-gradient(125deg,"+active.colors.join(",")+")"}}>
     <div key={active.id} className="min-w-0 motion-safe:animate-fade-in-up">
       <p className="text-xs font-semibold text-indigo-800">{active.label} · Démonstration</p>
       <p className="mt-1 text-sm font-medium leading-5 text-slate-800">{active.description}</p>
       <button type="button" disabled={!enabled} onClick={()=>{lastInteraction.current=Date.now();onSuggest(active.prompt)}} className="mt-2 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50">Essayer maintenant</button>
     </div>
     <div aria-hidden="true" className="motion-safe:animate-fade-in-up [&_svg]:mx-auto [&_svg]:max-h-36" dangerouslySetInnerHTML={{__html:liaIllustration(active.id)}}/>
   </div>
   <div className="flex justify-center">
    {entries.map((entry,i)=><button type="button" key={entry.id} aria-label={entry.label} aria-pressed={entry.id===active.id} className="p-2" onClick={()=>{lastInteraction.current=Date.now();setIndex(i)}}><span className={"block h-1.5 rounded-full "+(entry.id===active.id?"w-5 bg-violet-700":"w-2 bg-indigo-200")}/></button>)}
   </div>
   <div className="grid grid-cols-2 gap-2">
     {entries.slice(0,4).map(entry=><button type="button" key={entry.id} disabled={!enabled} onClick={()=>onSuggest(entry.prompt)} className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-white p-2 text-left text-xs font-bold text-slate-700 hover:border-indigo-400">
       <span aria-hidden="true" className="w-8 shrink-0 [&_svg]:w-full" dangerouslySetInnerHTML={{__html:liaIllustration(entry.id)}}/>
       {entry.label}
     </button>)}
   </div>
 </section>;
}
