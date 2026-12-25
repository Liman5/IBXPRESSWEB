/**
 * IBXpress – IBX AI : CONVERSATIONS (serveur).
 *
 * Chaque conversation appartient à UN compte. Toute lecture vérifie
 * `user_id = session` : un identifiant deviné ne donne accès à rien.
 *
 * Le contexte envoyé au modèle est BORNÉ (résumé + 8 derniers messages) : on ne
 * renvoie jamais tout l'historique, ce qui garde le coût et la latence maîtrisés.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";
import { isMissingTable } from "./credits/creditsService";

export interface ConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  lastMessageAt: string | null;
  createdAt: string | null;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  payload: Record<string, unknown> | null;
  tool: string | null;
  credits: number;
  createdAt: string | null;
}

export const CONVERSATIONS_MIGRATION_MESSAGE =
  "L'historique IBX AI n'est pas encore activé (migration 119 à exécuter).";

function missing(): never {
  throw new HttpError(503, CONVERSATIONS_MIGRATION_MESSAGE, { code: "conversations_not_installed" });
}

export async function listConversations(
  supabase: SupabaseClient,
  userId: string,
  limit = 30,
): Promise<ConversationSummary[]> {
  const { data, error } = await supabase
    .from("ibx_ai_conversations")
    .select("id, title, message_count, last_message_at, created_at")
    .eq("user_id", userId)
    .eq("archived", false)
    .order("last_message_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 60));

  if (error) {
    if (isMissingTable(error)) return [];
    throw new HttpError(500, `Conversations illisibles : ${error.message}`);
  }

  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    title: String(row.title ?? "Conversation"),
    messageCount: Number(row.message_count ?? 0),
    lastMessageAt: (row.last_message_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
  }));
}

/** Conversation de la session ou 404 (jamais celle d'un autre compte). */
export async function getOwnedConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase
    .from("ibx_ai_conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) missing();
    throw new HttpError(500, `Conversation illisible : ${error.message}`);
  }
  if (!data) throw new HttpError(404, "Conversation introuvable.");

  return data as Record<string, unknown>;
}

export async function createConversation(
  supabase: SupabaseClient,
  userId: string,
  title = "Nouvelle conversation",
): Promise<ConversationSummary> {
  const { data, error } = await supabase
    .from("ibx_ai_conversations")
    .insert({ user_id: userId, title: title.slice(0, 120) })
    .select("id, title, message_count, last_message_at, created_at")
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) missing();
    throw new HttpError(500, `Création de conversation impossible : ${error.message}`);
  }
  if (!data) throw new HttpError(500, "La conversation n'a pas pu être créée.");

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    title: String(row.title ?? title),
    messageCount: 0,
    lastMessageAt: (row.last_message_at as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export async function renameConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  title: string,
): Promise<void> {
  await getOwnedConversation(supabase, userId, conversationId);

  const clean = title.trim().slice(0, 120);
  if (clean.length < 1) throw new HttpError(400, "Le titre ne peut pas être vide.");

  const { error } = await supabase
    .from("ibx_ai_conversations")
    .update({ title: clean })
    .eq("id", conversationId)
    .eq("user_id", userId);

  if (error) throw new HttpError(500, `Renommage impossible : ${error.message}`);
}

export async function deleteConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<void> {
  await getOwnedConversation(supabase, userId, conversationId);

  const { error } = await supabase
    .from("ibx_ai_conversations")
    .delete()
    .eq("id", conversationId)
    .eq("user_id", userId);

  if (error) throw new HttpError(500, `Suppression impossible : ${error.message}`);
}

export async function listMessages(
  supabase: SupabaseClient,
  conversationId: string,
  limit = 50,
  includeCampaigns = false,
): Promise<StoredMessage[]> {
  const { data, error } = await supabase
    .from("ibx_ai_messages")
    .select("id, role, content, payload, tool, credits, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) {
    if (isMissingTable(error)) return [];
    throw new HttpError(500, `Messages illisibles : ${error.message}`);
  }

  return ((data ?? []) as Array<Record<string, unknown>>)
    .filter(row=>includeCampaigns||row.tool!=="campaigns.prepare")
    .reverse()
    .map((row) => ({
      id: String(row.id),
      role: String(row.role ?? "assistant") as StoredMessage["role"],
      content: String(row.content ?? ""),
      payload: (row.payload as Record<string, unknown> | null) ?? null,
      tool: (row.tool as string | null) ?? null,
      credits: Number(row.credits ?? 0),
      createdAt: (row.created_at as string | null) ?? null,
    }));
}

export async function appendMessage(
  supabase: SupabaseClient,
  input: {
    conversationId: string;
    userId: string;
    role: StoredMessage["role"];
    content: string;
    payload?: Record<string, unknown> | null;
    tool?: string | null;
    credits?: number;
    tokensIn?: number | null;
    tokensOut?: number | null;
  },
): Promise<void> {
  const { error } = await supabase.from("ibx_ai_messages").insert({
    conversation_id: input.conversationId,
    user_id: input.userId,
    role: input.role,
    content: input.content.slice(0, 8000),
    payload: input.payload ?? null,
    tool: input.tool ?? null,
    credits: Math.max(0, Math.trunc(input.credits ?? 0)),
    tokens_in: input.tokensIn ?? null,
    tokens_out: input.tokensOut ?? null,
  });

  if (error) throw new HttpError(500, `Enregistrement du message impossible : ${error.message}`);

  const { data: conversation } = await supabase
    .from("ibx_ai_conversations")
    .select("message_count")
    .eq("id", input.conversationId)
    .maybeSingle();

  const count = Number((conversation as { message_count?: number } | null)?.message_count ?? 0);

  await supabase
    .from("ibx_ai_conversations")
    .update({ message_count: count + 1, last_message_at: new Date().toISOString() })
    .eq("id", input.conversationId);
}

/**
 * Contexte borné envoyé au modèle : résumé éventuel + les N derniers messages.
 * Aucune donnée d'une autre conversation n'est jamais incluse.
 */
export function buildPromptContext(
  summary: string | null,
  messages: StoredMessage[],
  maxMessages = 8,
  maxChars = 5000,
): string {
  const recent = messages.slice(-maxMessages);
  const lines: string[] = [];

  if (summary && summary.trim().length > 0) {
    lines.push(`Résumé des échanges précédents : ${summary.trim().slice(0, 900)}`);
  }

  let budget = maxChars;
  const parts: string[] = [];
  for (const message of [...recent].reverse()) {
    const label = message.role === "user" ? "Utilisateur" : "IBX AI";
    const content = message.content.trim();
    if (!content) continue;
    const line = `${label} : ${content.slice(0, 700)}`;
    if (line.length > budget) break;
    parts.unshift(line);
    budget -= line.length;
  }

  lines.push(...parts);
  return lines.join("\n");
}

