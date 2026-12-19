/** Le résultat financier est relu en base et rapproché du bénéficiaire réservé. */
import { HttpError } from "../http";
import { mapWithdrawalRow, type DbRow, type WithdrawalView } from "./types";
import type { ServiceClient } from "./walletService";

async function settle(supabase:ServiceClient, id:string, actor:string, state:"paid"|"failed"|"cancelled"):Promise<WithdrawalView|null>{
 const {data,error}=await supabase.rpc("trust_settle",{p_id:id,p_actor:actor,p_state:state});
 if(error)throw new HttpError(409,"Retrait non modifié. Vérifiez l’état de la réserve et la confirmation du prestataire.");
 const row=Array.isArray(data)?data[0]:data
 return row ? mapWithdrawalRow(row as DbRow) : null;
}
export async function settleWithdrawal(supabase:ServiceClient,params:{withdrawalId:string;succeeded:boolean;actorId:string}){
 return settle(supabase,params.withdrawalId,params.actorId,params.succeeded?"paid":"failed")
}
export async function cancelWithdrawal(supabase:ServiceClient,params:{withdrawalId:string;userId:string}){
 return settle(supabase,params.withdrawalId,params.userId,"cancelled")
}
