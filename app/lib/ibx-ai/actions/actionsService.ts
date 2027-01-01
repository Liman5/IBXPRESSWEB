/**
 * IBXpress – IBX AI : ACTIONS PRÉPARÉES ET APPROBATIONS (serveur).
 *
 * Cycle de vie :
 *   prepared → (approbation) → approved → executed
 *            ↘ rejected        ↘ failed
 *            ↘ expired (15 min)
 *
 * Garanties :
 *   * une action n'appartient qu'à un compte (filtre `user_id` systématique) ;
 *   * l'empreinte `payload_hash` lie l'approbation au CONTENU affiché ;
 *   * la transition prepared → approved est atomique (0 ligne = déjà traité) ;
 *   * l'exécution revalide les droits avec la session courante ;
 *   * les crédits sont réservés AVANT et libérés si l'exécution échoue.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";
import {safeText} from "../continuity"
import { commitCredits, releaseCredits, reserveCredits } from "../credits/creditsService";
import { assertCapability } from "../permissions/permissionsService";
import { capabilityForTool } from "../permissions/toolCapabilities";
import { hashPayload } from "../hashing";
import type { SessionContext } from "../tools/types";
import {draftTool,guardCampaign,decodeProposal} from "../tools/campaignApproval";
import { executeApprovedAction, WRITE_TOOLS } from "../tools/writes";

export { hashPayload };

/** Durée de validité d'une approbation (au-delà, il faut re-préparer). */
export const ACTION_TTL_MS = 15 * 60 * 1000;

export interface PreparedAction {
  id: string;
  tool: string;
  targetType: string | null;
  targetId: string | null;
  payload: Record<string, unknown>;
  payloadHash: string;
  status: string;
  creditEstimate: number;
  expiresAt: string | null;
  createdAt: string | null;
  result?: Record<string, unknown> | null;
  error?: string | null;
}

/** Empreinte stable du contenu : voir `../hashing` (module pur, testé). */

export function mapAction(row: Record<string, unknown>): PreparedAction {
  return {
    id: String(row.id),
    tool: String(row.tool),
    targetType: (row.target_type as string | null) ?? null,
    targetId: (row.target_id as string | null) ?? null,
    payload: (row.payload as Record<string, unknown> | null) ?? {},
    payloadHash: String(row.payload_hash ?? ""),
    status: String(row.status ?? "prepared"),
    creditEstimate: Number(row.credit_estimate ?? 0),
    expiresAt: (row.expires_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
    result: (row.result as Record<string, unknown> | null) ?? null,
    error: (row.error as string | null) ?? null,
  };
}

async function logEvent(
  supabase: SupabaseClient,
  actionId: string,
  userId: string,
  event: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.from("ibx_ai_action_events").insert({
    action_id: actionId,
    user_id: userId,
    event,
    detail: detail ?? null,
  });
  if (error) console.warn("[ibx-ai] journal d'action non écrit :", error.message);
}

export interface PrepareInput {
  conversationId: string | null;
  tool: string;
  targetType: string;
  targetId: string | null;
  payload: Record<string, unknown>;
  summary: string;
  creditEstimate: number;
}

/**
 * Enregistre une action `prepared`. Le contenu n'est PAS exécuté : il sera
 * affiché à la personne puis approuvé explicitement.
 */
export async function prepareAction(
  ctx: SessionContext,
  input: PrepareInput,
): Promise<PreparedAction> {
  if (!WRITE_TOOLS.includes(input.tool)) {
    throw new HttpError(400, "Seules les actions répertoriées peuvent être préparées.", {
      code: "tool_not_approvable",
    });
  }

  if(input.tool===draftTool){ await guardCampaign(ctx); decodeProposal(input.payload); }
  const payloadHash = hashPayload(input.payload);

  const { data, error } = await ctx.supabase
    .from("ibx_ai_actions")
    .insert({
      user_id: ctx.userId,
      conversation_id: input.conversationId,
      tool: input.tool,
      target_type: input.targetType,
      target_id: input.targetId,
      payload: input.payload,
      payload_hash: payloadHash,
      status: "prepared",
      credit_estimate: Math.max(0, Math.trunc(input.creditEstimate)),
      expires_at: new Date(Date.now() + ACTION_TTL_MS).toISOString(),
    })
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Préparation de l'action impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "L'action n'a pas pu être préparée.");

  const action = mapAction(data as Record<string, unknown>);
  await logEvent(ctx.supabase, action.id, ctx.userId, "prepared", { summary: input.summary });

  return action;
}

export async function listActions(
  ctx: SessionContext,
  conversationId: string | null,
): Promise<PreparedAction[]> {
  let request = ctx.supabase
    .from("ibx_ai_actions")
    .select("*")
    .eq("user_id", ctx.userId)
    .neq("tool",draftTool)
    .order("created_at", { ascending: false })
    .limit(20);

  if (conversationId) request = request.eq("conversation_id", conversationId);

  const { data, error } = await request;
  if (error) return [];
  return ((data ?? []) as Array<Record<string, unknown>>).map(mapAction);
}

/** Charge une action de la session, ou 404. */
async function getOwnedAction(
  ctx: SessionContext,
  actionId: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await ctx.supabase
    .from("ibx_ai_actions")
    .select("*")
    .eq("id", actionId)
    .eq("user_id", ctx.userId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Action illisible : ${error.message}`);
  if (!data) throw new HttpError(404, "Action introuvable.");

  return data as Record<string, unknown>;
}

/** Refus explicite : l'action est close et ne sera jamais exécutée. */
export async function rejectAction(
  ctx: SessionContext,
  actionId: string,
  reason: string | null,
): Promise<void> {
  const current=await getOwnedAction(ctx, actionId);
  if(current.tool===draftTool) await guardCampaign(ctx);

  const { error } = await ctx.supabase
    .from("ibx_ai_actions")
    .update({ status: "rejected", error: reason ?? "Refusée par l'utilisateur" })
    .eq("id", actionId)
    .eq("user_id", ctx.userId)
    .eq("status", "prepared");

  if (error) throw new HttpError(500, `Refus impossible : ${error.message}`);

  await logEvent(ctx.supabase, actionId, ctx.userId, "rejected", { reason: reason ?? null });
}

export interface ExecutionOutcome {
  action: PreparedAction;
  message: string;
  result: Record<string, unknown>;
}

/**
 * Approuve PUIS exécute une action, en une seule opération contrôlée.
 *
 * Étapes (toutes côté serveur) :
 *   1. action appartenant à la session ;
 *   2. statut `prepared` et non expirée ;
 *   3. empreinte du contenu identique à celle enregistrée ;
 *   4. transition atomique prepared → approved (0 ligne = déjà traité) ;
 *   5. réserve des crédits, exécution, validation ou libération.
 */
export async function approveAndExecute(
  ctx: SessionContext,
  actionId: string,
  expectedHash: string | null,
  /**
   * URLs des images LOCALES que le client vient d'envoyer au stockage IBXpress
   * (R2) — uniquement au moment de la confirmation. Vide s'il n'y en a pas.
   */
  newImages: string[] = [],
  edit?: unknown,
): Promise<ExecutionOutcome> {
  const current = await getOwnedAction(ctx, actionId);
  const action = mapAction(current);

  if (action.status === "executed" || action.status === "approved") {
    throw new HttpError(409, "Cette action a déjà été traitée.", { code: "already_executed" });
  }
  if (action.status !== "prepared") {
    throw new HttpError(409, "Cette action n'est plus exécutable.", { code: "action_closed" });
  }
  if (action.expiresAt && Date.parse(action.expiresAt) < Date.now()) {
    await ctx.supabase
      .from("ibx_ai_actions")
      .update({ status: "expired" })
      .eq("id", actionId)
      .eq("status", "prepared");
    await logEvent(ctx.supabase, actionId, ctx.userId, "expired");
    throw new HttpError(410, "Cette action a expiré : demandez-la de nouveau à IBX AI.", {
      code: "action_expired",
    });
  }
  if(action.tool==="chat.send"&&(!expectedHash||hashPayload(action.payload)!==action.payloadHash||newImages.length))throw new HttpError(409,"Vérifiez le destinataire et le contenu avant envoi.");
  if (expectedHash && expectedHash !== action.payloadHash) {
    throw new HttpError(
      409,
      "Le contenu de l'action a changé depuis l'aperçu : relisez-la avant de confirmer.",
      { code: "payload_changed" },
    );
  }
  if (!WRITE_TOOLS.includes(action.tool)) {
    throw new HttpError(409, "Cette action n'est pas autorisée.", { code: "action_not_allowed" });
  }

  /*
   * DÉFENSE EN PROFONDEUR : la permission accordée par la personne est
   * revérifiée AU MOMENT DE L'EXÉCUTION (elle a pu être retirée entre la
   * préparation et la confirmation). Une modification de fiche relève de
   * `update_product`, une création de `publish_product`.
   */
  const isUpdate = action.tool === "products.publish" && Boolean(action.payload?.productId);
  const capability = isUpdate ? "update_product" : capabilityForTool(action.tool);
  if(action.tool===draftTool){
    await guardCampaign(ctx);
    if(!expectedHash||hashPayload(action.payload)!==action.payloadHash||newImages.length||edit!==undefined)
      throw new HttpError(409,"La proposition a changé. Préparez une nouvelle version.");
    decodeProposal(action.payload);
  } else if (capability) {
    assertCapability(ctx.permissions, capability, "write");
  } else {
    assertCapability(ctx.permissions, "publish_product", "write");
  }

  /*
   * IMAGES LOCALES → R2 À LA CONFIRMATION (contrôle AVANT toute validation).
   *
   * Le payload préparé ne contient AUCUNE URL locale : uniquement les images
   * déjà hébergées et `localImageCount`. Le client a envoyé les nouvelles photos
   * au stockage IBXpress (R2) juste avant cet appel et transmet leurs URLs.
   *
   * Ce contrôle est fait AVANT de consommer l'action : une confirmation
   * incomplète ne doit pas « griller » le brouillon — le vendeur doit pouvoir
   * ajouter les photos manquantes puis confirmer de nouveau.
   */
  const confirmedFields: Record<string,number> = {};
  let editedBody:string|undefined;
  if(edit!==undefined&&action.tool==="chat.send"){
    const body=(edit as {body?:unknown})?.body
    if(!expectedHash||typeof body!=="string"||Object.keys(edit as object).length!==1||!body.trim()||body.length>2000||safeText(body)!==body)throw new HttpError(400,"Message à confirmer invalide.")
    editedBody=body.trim()
  }else if(edit!==undefined){
    if(!expectedHash||!isUpdate||!edit||typeof edit!=="object"||Array.isArray(edit)) throw new HttpError(400,"Changement de confirmation invalide.");
    for(const [key,value] of Object.entries(edit)){
      if(!["price","stock_add"].includes(key)||typeof action.payload?.[key]!=="number"||typeof value!=="number"||!Number.isSafeInteger(value)||value<1||value>1_000_000_000) throw new HttpError(400,"Montant ou quantité invalide.");
      confirmedFields[key]=value;
    }
  }
  const pendingCount = Math.max(0, Math.trunc(Number(action.payload?.localImageCount ?? 0)));
  const uploaded = (Array.isArray(newImages) ? newImages : [])
    .filter((url): url is string => typeof url === "string")
    .map((url) => url.trim())
    .filter((url) => /^https?:\/\//i.test(url))
    .slice(0, 8);

  if (pendingCount > 0 && uploaded.length !== pendingCount) {
    throw new HttpError(
      409,
      `${pendingCount} photo(s) doivent être envoyées au stockage avant la confirmation ` +
        `(${uploaded.length} reçue(s)). Vos photos restent sur votre appareil : réessayez.`,
      { code: "images_pending", expected: pendingCount, received: uploaded.length },
    );
  }

  const { data: claimed, error: claimError } = await ctx.supabase
    .from("ibx_ai_actions")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", actionId)
    .eq("user_id", ctx.userId)
    .eq("status", "prepared")
    .select("*")
    .maybeSingle();

  if (claimError) throw new HttpError(500, `Approbation impossible : ${claimError.message}`);
  if (!claimed) throw new HttpError(409, "Cette action a déjà été traitée.", { code: "already_executed" });

  await logEvent(ctx.supabase, actionId, ctx.userId, "approved", {
    hash: action.payloadHash, confirmedFields,...(editedBody?{confirmedHash:hashPayload({...action.payload,body:editedBody})}:{}),
  });

  const credits = Math.max(0, action.creditEstimate);

  const existingImages = Array.isArray(action.payload?.images)
    ? (action.payload.images as unknown[]).filter(
        (entry): entry is string => typeof entry === "string",
      )
    : [];

  const finalPayload: Record<string, unknown> = { ...action.payload, ...confirmedFields,...(editedBody?{body:editedBody}:{}) };
  delete finalPayload.localImageCount;
  if (pendingCount > 0 || existingImages.length > 0) {
    finalPayload.images = [...existingImages, ...uploaded];
  }

  try {
  if (credits > 0) {
    await reserveCredits(ctx.supabase, {
      userId: ctx.userId,
      credits,
      tool: action.tool,
      conversationId: (current.conversation_id as string | null) ?? null,
    });
  }

  }catch(error){
    await ctx.supabase.from("ibx_ai_actions").update({status:"prepared",approved_at:null}).eq("id",actionId).eq("user_id",ctx.userId).eq("status","approved");
    throw error;
  }

  try {
    const execution = await executeApprovedAction(ctx, action.tool, finalPayload);

    if (credits > 0) {
      await commitCredits(ctx.supabase, {
        userId: ctx.userId,
        credits,
        tool: action.tool,
        conversationId: (current.conversation_id as string | null) ?? null,
      });
    }

    const { data: updated } = await ctx.supabase
      .from("ibx_ai_actions")
      .update({
        status: "executed",
        executed_at: new Date().toISOString(),
        /* Payload RÉELLEMENT exécuté (avec les URLs finales) : traçabilité. */
        payload: finalPayload,
        result: execution.payload,
      })
      .eq("id", actionId)
      .select("*")
      .maybeSingle();

    await logEvent(ctx.supabase, actionId, ctx.userId, "executed", execution.payload);

    return {
      action: mapAction((updated ?? current) as Record<string, unknown>),
      message: execution.message,
      result: execution.payload,
    };
  } catch (error) {
    if (credits > 0) {
      await releaseCredits(ctx.supabase, {
        userId: ctx.userId,
        credits,
        tool: action.tool,
        conversationId: (current.conversation_id as string | null) ?? null,
        note: "Échec d'exécution : crédits rendus",
      }).catch(() => undefined);
    }

    const message = error instanceof Error ? error.message : "Exécution impossible.";
    await ctx.supabase
      .from("ibx_ai_actions")
      .update({ status: "failed", error: message.slice(0, 400) })
      .eq("id", actionId);
    await logEvent(ctx.supabase, actionId, ctx.userId, "failed", { message });
    throw error;
  }
}

