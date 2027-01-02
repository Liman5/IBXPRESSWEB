import type { ServiceClient } from "./wallet/walletService";
import { HttpError } from "./http";
export type SalesCommissionPolicy={version:number;default_bps:number;category_bps:Record<string,number>};
const valid=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=5000;
export async function loadSalesCommissionPolicy(db:Pick<ServiceClient,"from">):Promise<SalesCommissionPolicy>{
 const {data,error}=await db.from("ibx_sale_commission_policy").select("version,default_bps,category_bps").eq("singleton",true).single();
 if(error||!data||!Number.isInteger(data.version)||!valid(data.default_bps)||!data.category_bps||Array.isArray(data.category_bps)||typeof data.category_bps!=="object"||!Object.values(data.category_bps).every(valid)) throw new HttpError(503,"Configuration des commissions commerciales indisponible.");
 return data as SalesCommissionPolicy;
}
export function salesCommissionRate(policy:SalesCommissionPolicy,category?:string|null):number{
 return ((category&&Object.hasOwn(policy.category_bps,category)?policy.category_bps[category]:policy.default_bps))/100;
}
