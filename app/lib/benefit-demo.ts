/** Récoltes fictives exclusivement, sans accès au registre réel. */
import { check } from "./appearance/validation";
import { integer } from "./benefits";
type Claim={day?:number;id:string;amount:number;created_at:string;expires:string};
export type CoinDemo={owner:string;enabled:boolean;claims:Claim[]};
export function demoRules(r:any){
  const week=String(r.week||"").split(",").map(v=>integer(v.trim(),"Récompense",0,100000));
  check(week.length===7&&week.some(v=>v>0),"Indiquez sept récompenses dont au moins une positive.");
  return {week,maximum:integer(r.maximum,"Solde maximal",1,100000000),expiry:integer(r.expiry,"Expiration",1,365)};
}
export function demoState(r:any,demo:CoinDemo,now=new Date()){
  const {week,maximum,expiry}=demoRules(r);
  const date=now.toISOString().slice(0,10),prev=demo.claims.find(c=>c.id===new Date(now.getTime()-86400000).toISOString().slice(0,10));
  const day=demo.claims.find(c=>c.id===date)?.day ?? (prev ? ((prev.day??0)+1)%7 : 0);
  const balance=demo.claims.filter(c=>Date.parse(c.expires)>now.getTime()).reduce((n,c)=>n+c.amount,0);
  const claimed=demo.claims.some(c=>c.id===date);
  const earned=Math.max(0,Math.min(week[day],maximum-balance));
  return {active:true,testMode:true,zone:'UTC',nextDate:new Date(now.getTime()+86400000).toISOString().slice(0,10),available:earned,streak:day+Number(claimed),claimed,canClaim:!claimed&&earned>0,day,week,expiry,balance,goods:[],
    missions:String(r.missions||"").split("\n").filter(Boolean),history:demo.claims.slice(-100).reverse(),earned};
}
export function claimDemo(r:any,demo:CoinDemo,now=new Date()){
  const state=demoState(r,demo,now);
  check(demo.enabled&&state.canClaim,"Récolte de test déjà effectuée ou indisponible.");
  const date=now.toISOString().slice(0,10);
  const next={...demo,claims:[...demo.claims.filter(c=>Date.parse(c.expires)>now.getTime()||c.id===date),{
    id:date,day:state.day,amount:state.earned,created_at:now.toISOString(),expires:new Date(now.getTime()+state.expiry*86400000).toISOString()
  }].slice(-366)};
  return {next,earned:state.earned};
}
export function cleanSettings(payload:any){
  const { _coinDemo, _archivedCoupons, _affiliateDemo, ...rules }=payload||{};
  return {rules,demo:_coinDemo as CoinDemo|undefined,affiliateDemo:_affiliateDemo,archived:Array.isArray(_archivedCoupons)?_archivedCoupons as string[]:[]};
}
export function changeDemo(existing:CoinDemo|undefined,enable:unknown,uid:string,rules:any){
  if(enable===undefined)return existing;
  check(typeof enable==="boolean","Mode de test invalide.");
  if(existing?.enabled&&existing.owner!==uid)check(false,"Le test appartient à un autre administrateur.");
  if(!enable)return existing?{...existing,enabled:false}:undefined;
  demoRules(rules);
  return {owner:uid,enabled:true,claims:existing?.owner===uid?existing.claims:[]};
}

/** The existing enabled setting now opens the isolated programme for all
 * registered members. Only the permission-checked admin settings route calls
 * this helper. Keep the original owner/claims solely for legacy audit/restore.
 */
export function changeCoinProgram(existing:CoinDemo|undefined,enable:unknown,uid:string,rules:any){
  if(enable===undefined)return existing;
  check(typeof enable==="boolean","État du programme invalide.");
  if(enable)demoRules(rules);
  return {...(existing??{owner:uid,claims:[]}),enabled:enable};
}
