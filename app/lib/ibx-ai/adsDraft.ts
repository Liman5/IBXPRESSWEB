
import {loadPlacements,loadSettings,placementOccupancy} from "../banners/bannerService";
import {buildPricingGrid,explicitPricesFromSettings} from "../banners/pricing";
import {configuredTemplates} from "../banners/studio";
import type {IbxAiSession} from "./context/session";

export async function prepareAdsDraft(ctx:IbxAiSession, product:{id:string;name:string;row:Record<string,unknown>}, budget:unknown){
  const [catalog,placements]=await Promise.all([loadSettings(ctx.supabase),loadPlacements(ctx.supabase,{onlyActive:true})]);
  const {settings,available}=catalog;
  if(!available||!placements.length)return null;
  const max = typeof budget==="number"&&Number.isFinite(budget)&&budget>0?budget:null;
  const costs=explicitPricesFromSettings(settings as unknown as Record<string,unknown>);
  const offers=(await Promise.all(placements.map(async placement=>{
    const occupancy=await placementOccupancy(ctx.supabase,placement);
    if(occupancy.free===0&&(placement.capacityMode??settings.capacityMode)==="refuse")return null;
    const grid=buildPricingGrid({days:settings.offeredDays,placementPrice24h:placement.price24h,basePrice24h:settings.basePrice24h,explicitPrices:costs,discount7dPercent:settings.discount7dPercent});
    const choice=max===null?grid[0]:[...grid].reverse().find(line=>line.price<=max);
    return choice?{code:placement.code,label:placement.label,days:choice.days,price:choice.price,free:occupancy.free}:null;
  }))).flatMap(entry=>entry?[entry]:[]).slice(0,4);
  const category=String(product.row.category??"").toLowerCase();
  const family=/téléphone|informat|électron/.test(category)?"Technologie":/meuble|maison/.test(category)?"Maison":/aliment|cuisine/.test(category)?"Alimentation":"Boutique";
  const design=configuredTemplates(settings.studioTemplates).find(t=>t.enabled&&t.family===family);
  const offer=offers[0];
  const params=new URLSearchParams({product:product.id,...(offer?{placement:offer.code,days:String(offer.days)}:{}),...(design?{template:design.id}:{})});
  return {kind:"ads_draft",productId:product.id,productName:product.name,imageUrl:typeof product.row.image_url==="string"?product.row.image_url:null,
    budget:max,offers,template:design?.name??null,href:"/promotion?"+params.toString()};
}
