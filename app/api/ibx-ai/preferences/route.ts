
import { createServiceClient,requireUser } from "../../../lib/supabaseServer";
import { handleApiError,jsonError,jsonOk,readJsonBody } from "../../../lib/http";
import { conversationLanguages } from "../../../lib/ibx-ai/preferences";
import {enrolled,cloud} from "../../../lib/ibx-ai/continuity"
const defaults={enabled:false,language:"auto",writingStyle:"default"};

export async function GET(request:Request){
 try{
  const actor=await requireUser(request);
  const {data,error}=await createServiceClient().from("ibx_ai_preferences").select("enabled,language,writing_style").eq("user_id",actor.id).maybeSingle();
  if(error)return jsonError(503,"Mémoire de compte indisponible.");
  return jsonOk(data?{enabled:data.enabled,language:data.language,writingStyle:data.writing_style}:defaults);
 }catch(error){return handleApiError(error)}
}
export async function PUT(request:Request){
 try{
  const actor=await requireUser(request);
  const input=await readJsonBody(request);
  const language=conversationLanguages.find(([code])=>code===input.language)?.[0]??"auto";
  const writingStyle=["concise","detailed"].includes(String(input.writingStyle))?String(input.writingStyle):"default";
  const enabled=input.enabled===true;
  const {error}=await createServiceClient().from("ibx_ai_preferences").upsert({
    user_id:actor.id,enabled,language:enabled?language:"auto",writing_style:enabled?writingStyle:"default",updated_at:new Date().toISOString(),
  });
  if(error)return jsonError(503,"Mémoire de compte indisponible.");
  return jsonOk(enabled?{enabled,language,writingStyle}:defaults);
 }catch(error){return handleApiError(error)}
}
export async function DELETE(request:Request){
 try{
  const actor=await requireUser(request);
  const db=createServiceClient();
  if(enrolled(actor.id))await cloud(actor.id,{op:"clear"});
  const results=await Promise.all([db.from("ibx_ai_preferences").delete().eq("user_id",actor.id),db.from("ibx_ai_conversations").update({product_references:null,summary:null,summary_until:null}).eq("user_id",actor.id)]);
  return results.some(result=>result.error)?jsonError(503,"Impossible d’effacer toutes les préférences. Réessayez."):jsonOk(defaults);
 }catch(error){return handleApiError(error)}
}
