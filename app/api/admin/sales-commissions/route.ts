import {createServiceClient,requireActivePermission} from "../../../lib/supabaseServer";
import {handleApiError,HttpError,jsonOk,readJsonBody} from "../../../lib/http";
import {loadSalesCommissionPolicy} from "../../../lib/salesCommission";
import {SHOP_CATEGORY_OPTIONS} from "../../../lib/products/categories";
export const dynamic="force-dynamic";
async function access(req:Request){
 const user=await requireActivePermission(req,"platform.manage");
 await requireActivePermission(req,"payouts.manage");
 return user;
}
export async function GET(req:Request){
 try{
  await access(req);const db=createServiceClient();const policy=await loadSalesCommissionPolicy(db);
  const [{data,error},configured]=await Promise.all([db.from("products").select("category").limit(1000),db.from("categories").select("id,name,is_active").order("position")]);
  if(error||configured.error)throw new HttpError(503,"Catalogue indisponible.");
  const categories=new Map<string,string>(SHOP_CATEGORY_OPTIONS.map(c=>[c.value,c.label]));
  for(const c of configured.data||[])if(typeof c.id==="string"&&c.id)categories.set(c.id,c.name+(c.is_active?"":" (inactive)"));
  for(const value of [...Object.keys(policy.category_bps),...(data||[]).map(x=>x.category)])if(typeof value==="string"&&value&&!categories.has(value))categories.set(value,value);
  return jsonOk({policy,categories:[...categories].map(([value,label])=>({value,label}))});
 }catch(e){return handleApiError(e);}
}
export async function PUT(req:Request){
 try{
  const user=await access(req);const b=await readJsonBody(req);
  const rate=(n:unknown)=>typeof n==="number"&&Number.isInteger(n)&&n>=0&&n<=5000;
  if(b.confirm!==true||!Number.isInteger(b.version)||!rate(b.default_bps)||!b.category_bps||typeof b.category_bps!=="object"||Array.isArray(b.category_bps)||Object.keys(b.category_bps).length>120||!Object.values(b.category_bps).every(rate))throw new HttpError(400,"Vérifiez les taux (0 à 50 %, deux décimales maximum).");
  const db=createServiceClient();
  const {data,error}=await db.rpc("ibx_sale_commission_config",{actor_id:user.id,expected:b.version,default_rate:b.default_bps,overrides:b.category_bps});
  if(error)throw new HttpError(error.message.includes("STALE")?409:error.message.includes("DENIED")?403:400,error.message.includes("STALE")?"Les taux ont changé. Rechargez la page.":"Les taux n'ont pas été enregistrés. Vérifiez les catégories et les droits.");
  return jsonOk({policy:data});
 }catch(e){return handleApiError(e);}
}
