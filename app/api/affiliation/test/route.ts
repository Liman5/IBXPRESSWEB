import { createServiceClient,requireUser,requireActivePermission } from "../../../lib/supabaseServer";
import { handleApiError,HttpError,jsonOk,readJsonBody } from "../../../lib/http";
import { check } from "../../../lib/appearance/validation";
import { opportunities } from "../../../lib/benefits";
import { advanceTest,ownTest,sampleProduct,startTest,testView,type Demo } from "../../../lib/affiliate-test";
export const dynamic="force-dynamic";
type DB=ReturnType<typeof createServiceClient>;
function read<T>(result:{data:T;error:unknown}):T{
  if(result.error)throw new HttpError(503,"Le mode test est temporairement indisponible.");
  return result.data;
}
async function settings(db:DB){
  const row=read(await db.from("ibx_benefit_settings").select("payload,version").eq("kind","settings").single());
  if(!row)throw new HttpError(503,"Paramètres de simulation indisponibles.");
  return row;
}
async function permission(req:Request){
  const a=await requireActivePermission(req,"partners.manage");
  const b=await requireActivePermission(req,"platform.manage");
  check(a.id===b.id,"Accès réservé à l’administration.");
  return a.id;
}
async function items(db:DB,demo:Demo){
  const own=read(await db.from("seller_profiles").select("id").eq("user_id",demo.owner))||[];
  const real=await opportunities(db,demo.config,own.map(x=>x.id),demo.config.rate_cap);
  const result=real.map(p=>({product:p.product,title:p.title,image:p.image,price:Number(p.price),potential:p.potential}));
  const sample=sampleProduct(demo.config);
  return [...(sample.potential>0?[sample]:[]),...result.filter(p=>p.potential>0&&Number.isSafeInteger(p.price))];
}
async function balance(db:DB,uid:string){
  const wallet=read(await db.from("wallets").select("id").eq("owner_id",uid).eq("wallet_type","customer").eq("currency","XOF").maybeSingle());
  if(!wallet)return 0;
  const v=read(await db.rpc("wallet_overview",{p_owner_id:uid,p_wallet_type:"customer",p_currency:"XOF"}));
  const value=Number((Array.isArray(v)?v[0]:v)?.available??0);
  check(Number.isSafeInteger(value)&&value>=0,"Solde disponible de référence invalide.");
  return value;
}
export async function GET(req:Request){
  try{
    const uid=(await requireUser(req)).id;
    // Do not disclose other administrators' configuration, even to ordinary authenticated users.
    try{if(await permission(req)!==uid)return jsonOk({active:false});}catch{return jsonOk({active:false});}
    const db=createServiceClient();
    const mode=read(await db.from("ibx_aff_rules").select("preproduction").single());
    if(mode?.preproduction)return jsonOk({active:false});
    const current=await settings(db);
    const demo=current.payload?._affiliateDemo as Demo|undefined;
    if(!ownTest(demo,uid))return jsonOk({active:false});
    return jsonOk(testView(demo,demo.stage==="joined"?await items(db,demo):[]));
  }catch(e){return handleApiError(e);}
}
export async function POST(req:Request){
  try{
    check(Number(req.headers.get("content-length"))<=32000,"Requête trop longue.");
    const uid=await permission(req),a=await readJsonBody(req),op=String(a.op);
    check(["test_activate","test_stop","test_reset","test_join","test_link","test_click","test_order","test_validate","test_credit","test_cancel"].includes(op),"Action de test inconnue.");
    check(a.confirm===true,"Confirmez la simulation.");
    const db=createServiceClient();
    const mode=read(await db.from("ibx_aff_rules").select("preproduction").single());
    check(!mode?.preproduction,"Utilisez directement le programme d’affiliation.");
    const limit=await db.rpc("consume_rate_limit",{p_key:"aff-test:"+uid,p_limit:45,p_window_seconds:60});
    if(limit.error||limit.data!==true)throw new HttpError(429,"Réessayez dans une minute.");
    const reference=op==="test_activate"?await balance(db,uid):0;
    for(let i=0;i<4;i++){
      const current=await settings(db),payload=current.payload||{},old=payload._affiliateDemo as Demo|undefined;
      let next:Demo;
      if(op==="test_activate")next=startTest(a,uid,reference,old);
      else{
        check(ownTest(old,uid),"Mode test non activé pour votre compte.");
        const product=op==="test_link"?(await items(db,old)).find(p=>p.product===a.product):undefined;
        next=advanceTest(old,op,a,product);
      }
      const updated=await db.from("ibx_benefit_settings").update({payload:{...payload,_affiliateDemo:next},version:current.version+1,actor:uid,updated_at:new Date().toISOString()}).eq("kind","settings").eq("version",current.version).select("version").maybeSingle();
      if(updated.error)throw new HttpError(503,"Impossible d’enregistrer la simulation.");
      if(updated.data)return jsonOk({active:next.enabled,testMode:true,stage:next.stage});
    }
    throw new HttpError(409,"Les paramètres ont changé. Réessayez.");
  }catch(e){return handleApiError(e);}
}
