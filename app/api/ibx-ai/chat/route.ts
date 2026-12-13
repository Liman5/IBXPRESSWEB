/**
 * IBXpress – IBX AI : CONVERSATION (streaming NDJSON).
 *
 * POST /api/ibx-ai/chat
 *   { conversationId?: string, message: string }
 *   → flux NDJSON : { type: "status" }, { type: "done", ... } ou { type: "error" }
 *
 * Sécurité : identité issue de la session (`loadIbxAiSession`), conversation
 * appartenant à l'utilisateur, quota et crédits vérifiés côté serveur AVANT
 * d'appeler un fournisseur. Le flux ne transmet jamais de clé ni de donnée d'un
 * autre compte.
 */

import { HttpError, handleApiError, readJsonBody } from "../../../lib/http";
import { bumpDailyUsage } from "../../../lib/ibx-ai/credits/creditsService";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import {
  appendMessage,
  createConversation,
  getOwnedConversation,
  listMessages,
} from "../../../lib/ibx-ai/conversations";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { notifyIbxAi } from "../../../lib/ibx-ai/notify";
import { mergeOptions } from "../../../lib/ibx-ai/options";
import { readProductReferences } from "../../../lib/ibx-ai/preferences";
import { runTurn } from "../../../lib/ibx-ai/orchestrator";
import { assertIbxAiOperational } from "../../../lib/ibx-ai/settings";
import {
  VISION_MAX_BASE64,
  VISION_MIN_BASE64,
  isRealImageOfMime,
  isVisionMime,
} from "../../../lib/ibx-ai/vision";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function ndjson(payload: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(payload)}\n`);
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();

    const session = await loadIbxAiSession(request);
    const body = await readJsonBody(request);

    /* Coupure d'urgence en base (aucun redéploiement nécessaire). */
    await assertIbxAiOperational(session.supabase, "chat");


    const message = String(body.message ?? "").trim();
    if (message.length < 1) throw new HttpError(400, "Message vide.");
    if (message.length > 2000) throw new HttpError(400, "Message trop long (2000 caractères maximum).");

    /*
     * IMAGES DU BROUILLON : le vendeur a choisi des photos sur SON APPAREIL.
     *
     * Elles ne sont PAS envoyées au stockage ici : on ne transmet au moteur
     * qu'un NOMBRE. L'upload vers R2 (`/api/ibx-ai/attachments`) n'a lieu
     * qu'au moment de la confirmation, avec les seules photos conservées.
     *
     * `attachments` reste toléré (anciens clients) mais n'est plus qu'un
     * décompte : aucune URL fournie par le client n'est utilisée.
     */
    const declared = Number(body.localImages ?? 0);
    const fallback = Array.isArray(body.attachments) ? body.attachments.length : 0;
    const localImages = Math.max(
      0,
      Math.min(8, Math.trunc(Number.isFinite(declared) && declared > 0 ? declared : fallback)),
    );

    /*
     * IMAGES À ANALYSER (vision RÉELLE).
     *
     * Le vendeur a joint des photos : leur CONTENU est transmis au modèle
     * multimodal pour être réellement analysé. Aucun stockage permanent n'est
     * créé ici (pas de R2) : le transfert est temporaire, l'upload définitif
     * reste réservé à la confirmation d'une fiche.
     */
    const rawImages = Array.isArray(body.images) ? body.images.slice(0, 2) : [];
    const images: { mimeType: string; dataBase64: string }[] = [];

    for (const entry of rawImages) {
      const image = (entry ?? {}) as { mimeType?: unknown; dataBase64?: unknown };
      const mimeType = image.mimeType;
      const dataBase64 = typeof image.dataBase64 === "string" ? image.dataBase64 : "";

      if (!isVisionMime(mimeType) || dataBase64.length < VISION_MIN_BASE64) continue;
      if (dataBase64.length > VISION_MAX_BASE64) {
        throw new HttpError(413, "Image trop lourde (4 Mo maximum par image).", {
          code: "image_too_large",
        });
      }
      /* Le type annoncé doit correspondre au CONTENU réel du fichier. */
      if (!isRealImageOfMime(dataBase64, mimeType)) {
        throw new HttpError(400, "Le fichier joint n'est pas une image valide.", {
          code: "invalid_image",
        });
      }
      images.push({ mimeType, dataBase64 });
    }

    /*
     * FICHIERS JOINT (import de produits) : le contenu reste lui aussi local
     * jusqu'à l'envoi — il n'est jamais stocké. Seul le TEXTE extractible est lu
     * (CSV, TXT, JSON, MD), borné et transmis au moteur pour analyse.
     * Un PDF binaire n'est pas déchiffré ici : on le dit franchement.
     */
    const TEXT_MIMES = /^text\/|json|csv|markdown/i;
    const MAX_FILE_CHARS = 12_000;
    let documentText = "";
    let documentName = "";
    let documentNote = "";

    const files = Array.isArray(body.files) ? body.files.slice(0, 2) : [];
    for (const entry of files) {
      const file = (entry ?? {}) as { name?: unknown; mimeType?: unknown; dataBase64?: unknown };
      const name = typeof file.name === "string" ? file.name.slice(0, 120) : "fichier";
      const mimeType = typeof file.mimeType === "string" ? file.mimeType : "";
      const base64 = typeof file.dataBase64 === "string" ? file.dataBase64 : "";
      if (base64.length === 0) continue;

      if (TEXT_MIMES.test(mimeType) && base64.length < 3_000_000) {
        documentText = Buffer.from(base64, "base64").toString("utf8").slice(0, MAX_FILE_CHARS);
        documentName = name;
        break;
      }
      if (!documentNote) {
        documentNote =
          `Le fichier « ${name} » n'a pas pu être lu automatiquement (format non textuel). ` +
          `Demandez-lui un CSV ou un TXT, ou donnez les informations directement.`;
      }
    }

    if (!session.access.hasAccess) {
      throw new HttpError(
        403,
        "Votre abonnement IBX AI n'est pas actif : les fonctionnalités sont fermées jusqu'à la réactivation.",
        { code: "no_subscription" },
      );
    }

    /* Conversation existante (la sienne) ou nouvelle. */
    if(typeof body.requestKey==="string"&&/^[a-z0-9-]{12,64}$/i.test(body.requestKey)){
      const quota=await session.supabase.rpc("consume_rate_limit",{p_key:"lia-turn:"+session.userId+":"+body.requestKey,p_limit:1,p_window_seconds:3600});
      if(quota.error)throw new HttpError(503,"La protection contre les requêtes en double est indisponible.");
      if(quota.data!==true)throw new HttpError(409,"Ce message est déjà en cours ou traité. Ouvrez l’historique avant de le renvoyer.");
    }

    let conversationId = typeof body.conversationId === "string" ? body.conversationId.trim() : "";

    if (conversationId) {
      await getOwnedConversation(session.supabase, session.userId, conversationId);
    } else {
      const created = await createConversation(
        session.supabase,
        session.userId,
        message.slice(0, 60) || "Nouvelle conversation",
      );
      conversationId = created.id;
    }

    /* Quota journalier AVANT tout appel au fournisseur. */
    await bumpDailyUsage(session.supabase, {
      userId: session.userId,
      dailyLimit: session.plan?.dailyRequestLimit ?? 0,
    });

    const preferences = body.useMemory===false ? null : (await session.supabase.from("ibx_ai_preferences")
      .select("enabled,language,writing_style").eq("user_id",session.userId).maybeSingle()).data;
    const conversation = await getOwnedConversation(session.supabase, session.userId, conversationId);
    const history = await listMessages(session.supabase, conversationId, 20);

    const turn = new AbortController();
    const cancel = () => turn.abort();
    request.signal.addEventListener("abort",cancel,{once:true});
    if(request.signal.aborted)cancel();
    const stream = new ReadableStream<Uint8Array>({
      cancel,
      async start(controller) {
        if(turn.signal.aborted){controller.close();return;}
        const send=(event:Record<string,unknown>)=>{if(!turn.signal.aborted)controller.enqueue(ndjson(event));};
        controller.enqueue(
          ndjson({
            type: "status",
            conversationId,
            step: "thinking",
            /* Contexte RÉEL de la session (le mobile affiche le bon rôle). */
            role: session.role,
            shop: session.sellerShopName,
          }),
        );

        try {
          const result = await runTurn(
            session,
            {
              conversationId,
              signal:turn.signal,
              references:body.useMemory!==false&&preferences?.enabled?readProductReferences(conversation.product_references):[],
              language:body.language&&body.language!=="auto"?body.language:preferences?.enabled?preferences.language:"auto",
              writingStyle:preferences?.enabled?preferences.writing_style:undefined,
              history,
              summary: body.useMemory===false?null:(conversation.summary as string | null) ?? null,
              message,
              localImages,
              images: images.length > 0 ? images : undefined,
              documentText: documentText || undefined,
              documentName: documentName || undefined,
              documentNote: documentNote || undefined,
            },
            /* Émission AU FIL DE L'EAU : statut → données → texte progressif. */
            (event) => {
              try {
                send({ ...event, conversationId });
              } catch {
                /* Flux déjà fermé par le client : on ignore silencieusement. */
              }
            },
          );

          /*
           * Identifiant du message assistant qui vient d'être enregistré :
           * il permet « aimer / ne pas aimer » sur la bulle en cours, sans
           * attendre le rechargement de la conversation.
           */
          if(turn.signal.aborted)return;
          if(body.useMemory!==false && preferences?.enabled && result.payload && ["products","inventory","product","comparison"].includes(String(result.payload.kind))){
            const refs=readProductReferences(result.payload.items);
            if(refs.length)await session.supabase.from("ibx_ai_conversations").update({product_references:refs})
              .eq("id",conversationId).eq("user_id",session.userId);
          }
          let assistantMessageId: string | null = null;
          try {
            const { data: lastMessage } = await session.supabase
              .from("ibx_ai_messages")
              .select("id")
              .eq("conversation_id", conversationId)
              .eq("role", "assistant")
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();
            assistantMessageId = (lastMessage as { id?: string } | null)?.id ?? null;
          } catch {
            /* Sans identifiant, l'interface masque simplement les votes. */
          }

          controller.enqueue(
            ndjson({
              type: "done",
              conversationId,
              messageId: assistantMessageId ?? undefined,
              reply: result.reply,
              /* Choix interactifs normalisés CÔTÉ SERVEUR (contrat typé). */
              payload: mergeOptions(
                (result.payload as Record<string, unknown> | null) ?? null,
                result.reply,
                conversationId,
              ),
              tool: result.tool,
              credits: result.credits,
              action: result.action,
              /* Import de fichier : plusieurs fiches à confirmer séparément. */
              actions: result.actions && result.actions.length > 0 ? result.actions : undefined,
            }),
          );
        } catch (error) {
          if(turn.signal.aborted)return;
          const messageText =
            error instanceof HttpError ? error.message : "IBX AI n'a pas pu répondre.";
          const errorCode = error instanceof HttpError
            ? String((error.details as { code?: string } | undefined)?.code ?? "")
            : "";

          /*
           * Informer l'utilisateur (une seule fois par jour) quand il ne peut
           * plus continuer faute de crédits ou à cause du quota quotidien.
           * Envoyé APRÈS l'échec réel, jamais avant.
           */
          if (errorCode === "credits_insufficient") {
            await notifyIbxAi(session.supabase, {
              userId: session.userId,
              role: session.role,
              kind: "credits_exhausted",
            });
          } else if (errorCode === "daily_quota") {
            await notifyIbxAi(session.supabase, {
              userId: session.userId,
              role: session.role,
              kind: "quota_reached",
            });
          }

          controller.enqueue(
            ndjson({
              type: "error",
              conversationId,
              error: messageText,
              details: error instanceof HttpError ? (error.details ?? null) : null,
            }),
          );

          /* Le message de l'utilisateur reste enregistré : il peut réessayer. */
          await appendMessage(session.supabase, {
            conversationId,
            userId: session.userId,
            role: "user",
            content: message,
          }).catch(() => undefined);
        } finally {
          request.signal.removeEventListener("abort",cancel);
          try{controller.close()}catch{/* Le client a déjà fermé le flux. */}
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
