/**
 * IBXpress – IA : point d'entrée UNIQUE des agents (hors traduction, qui a sa route).
 *
 * POST /api/ai/search            { query, image? }        → produits RÉELS du catalogue
 * POST /api/ai/listing           { text }                 → fiche PROPOSÉE au vendeur
 * POST /api/ai/chat              { text, mode, targetLanguage? } → message retravaillé
 * POST /api/ai/seller-assistant  { question }             → réponse sur SES données
 * POST /api/ai/product-image     { productName, mode }    → visuel marketing (généré)
 *
 * RÈGLES TENUES ICI
 *   * aucune clé d'API ne sort de ce serveur ;
 *   * l'identité vient TOUJOURS de la session (`requireUser`) ;
 *   * le vendeur est résolu depuis la session, jamais depuis le corps ;
 *   * une image est reçue en base64 et bornée : jamais d'URL publique tierce.
 */

import { draftChatMessage, isChatMode, CHAT_MODES } from "../../../lib/ai/agents/chatAgent";
import { draftListing } from "../../../lib/ai/agents/listingAgent";
import {
  generateMarketingImage,
  improveProductPhoto,
  isPhotoBackground,
  PHOTO_BACKGROUNDS,
} from "../../../lib/ai/agents/productImageAgent";
import { searchProductsWithAi } from "../../../lib/ai/agents/searchAgent";
import { askSellerAssistant } from "../../../lib/ai/agents/sellerAgent";
import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { applyAiProposal, deleteAiProposal } from "../../../lib/products/productMediaService";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

/** Types d'image acceptés (et taille maximale, en caractères base64). */
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const MAX_IMAGE_BASE64_CHARS = 8_000_000;

interface IncomingImage {
  mimeType: string;
  dataBase64: string;
}

/** Valide une image reçue : type réel et taille bornée (jamais une URL). */
function readImage(raw: unknown): IncomingImage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as { mimeType?: unknown; dataBase64?: unknown };
  const mimeType = typeof candidate.mimeType === "string" ? candidate.mimeType.toLowerCase() : "";
  const dataBase64 = typeof candidate.dataBase64 === "string" ? candidate.dataBase64 : "";

  if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    throw new HttpError(400, "Format d'image non pris en charge (JPEG, PNG ou WebP).");
  }
  if (dataBase64.length === 0) throw new HttpError(400, "Image vide.");
  if (dataBase64.length > MAX_IMAGE_BASE64_CHARS) {
    throw new HttpError(413, "Image trop volumineuse pour être analysée (4 Mo maximum).");
  }

  return { mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType, dataBase64 };
}

function readSurface(raw: unknown): "web" | "mobile" {
  return raw === "mobile" ? "mobile" : "web";
}

/**
 * Boutique du compte connecté, ou erreur EXPLICITE.
 *
 * Le vendeur est déduit de la SESSION : un compte ne peut jamais viser la boutique
 * d'un autre, même en fournissant un identifiant dans le corps de la requête.
 */
async function resolveSellerId(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<string> {
  const { data: seller } = await supabase
    .from("seller_profiles")
    .select("id, application_status, is_banned")
    .eq("user_id", userId)
    .maybeSingle();

  if (!seller?.id) throw new HttpError(403, "Cette fonction est réservée aux comptes vendeurs.");
  if (seller.is_banned === true || seller.application_status === "rejected") {
    throw new HttpError(403, "Votre boutique n'est pas active : cette fonction est indisponible.");
  }

  return String(seller.id);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ task: string }> },
): Promise<Response> {
  try {
    const { task } = await context.params;
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();
    const surface = readSurface(body.surface);

    if (task === "search") {
      const result = await searchProductsWithAi({
        supabase,
        query: typeof body.query === "string" ? body.query : "",
        image: readImage(body.image),
        userId: user.id,
        surface,
      });
      return jsonOk(result);
    }

    if (task === "listing") {
      const result = await draftListing({
        supabase,
        text: typeof body.text === "string" ? body.text : "",
        userId: user.id,
        surface,
      });
      return jsonOk(result);
    }

    if (task === "chat") {
      const mode = isChatMode(body.mode) ? body.mode : CHAT_MODES.REWRITE;
      const result = await draftChatMessage({
        supabase,
        text: typeof body.text === "string" ? body.text : "",
        mode,
        targetLanguage: typeof body.targetLanguage === "string" ? body.targetLanguage : null,
        sourceLanguage: typeof body.sourceLanguage === "string" ? body.sourceLanguage : null,
        userId: user.id,
        surface,
      });
      return jsonOk(result);
    }

    if (task === "seller-assistant") {
      // La boutique est déduite de la SESSION : un vendeur ne peut pas interroger
      // les chiffres d'une autre boutique.
      const sellerId = await resolveSellerId(supabase, user.id);

      const result = await askSellerAssistant({
        supabase,
        sellerId,
        question: typeof body.question === "string" ? body.question : "",
        userId: user.id,
        surface,
      });
      return jsonOk(result);
    }

    if (task === "product-image") {
      const mode = body.mode === "generate" ? "generate" : "improve";

      if (mode === "improve") {
        /*
         * RETOUCHE d'une photo réelle (fond blanc ou noir).
         *
         * Le vendeur envoie SA photo, choisit le fond, et reçoit une PROPOSITION :
         * elle est enregistrée dans le stockage, mais reste invisible au public
         * tant qu'il ne l'a pas gardée. L'original n'est jamais modifié.
         */
        const productId = typeof body.productId === "string" ? body.productId.trim() : "";
        if (productId.length === 0) throw new HttpError(400, "Indiquez le produit concerné.");

        const image = readImage(body.image);
        if (!image) {
          throw new HttpError(400, "Envoyez la photo du produit à améliorer (JPEG, PNG ou WebP).");
        }

        const sellerId = await resolveSellerId(supabase, user.id);
        const improved = await improveProductPhoto({
          supabase,
          productId,
          sellerId,
          background: isPhotoBackground(body.background) ? body.background : PHOTO_BACKGROUNDS.WHITE,
          image,
          instructions: typeof body.instructions === "string" ? body.instructions : null,
          userId: user.id,
          surface,
        });

        return jsonOk(improved);
      }

      /*
       * CRÉATION d'un visuel marketing.
       *
       * Le visuel est STOCKÉ dans R2 et enregistré comme proposition : la réponse
       * ne contient qu'une URL — jamais de base64, jamais de données d'image. Le
       * vendeur décide ensuite de le garder (product-image-apply).
       */
      const productId = typeof body.productId === "string" ? body.productId.trim() : "";
      if (productId.length === 0) {
        throw new HttpError(400, "Indiquez le produit auquel ce visuel est destiné.");
      }

      const productName = typeof body.productName === "string" ? body.productName.trim() : "";
      if (productName.length === 0) throw new HttpError(400, "Indiquez le nom du produit.");

      const sellerId = await resolveSellerId(supabase, user.id);

      const result = await generateMarketingImage({
        supabase,
        productId,
        sellerId,
        productName,
        category: typeof body.category === "string" ? body.category : null,
        instructions: typeof body.instructions === "string" ? body.instructions : null,
        userId: user.id,
        surface,
      });

      return jsonOk(result);
    }

    if (task === "product-image-apply") {
      /*
       * DÉCISION DU VENDEUR sur une proposition.
       *
       * `keep`    → la proposition devient une vraie image du produit (elle rejoint la
       *             galerie ; `makeMain` la place en première position).
       * `discard` → elle est retirée de la base ET du stockage.
       *
       * Dans les deux cas, la photo d'origine reste intacte : l'IA n'a jamais rien
       * écrasé, et le vendeur peut revenir en arrière.
       */
      const mediaId = typeof body.mediaId === "string" ? body.mediaId.trim() : "";
      if (mediaId.length === 0) throw new HttpError(400, "Indiquez le visuel concerné.");

      const sellerId = await resolveSellerId(supabase, user.id);

      if (body.action === "discard") {
        const discarded = await deleteAiProposal(supabase, { mediaId, sellerId });
        return jsonOk({
          ...discarded,
          message: "Proposition écartée. Votre photo d'origine est inchangée.",
        });
      }

      const applied = await applyAiProposal(supabase, {
        mediaId,
        sellerId,
        makeMain: body.makeMain !== false,
      });

      return jsonOk({
        media: applied,
        message:
          body.makeMain === false
            ? "Visuel ajouté à la galerie du produit."
            : "Visuel retenu et placé en image principale. Votre photo d'origine est conservée.",
      });
    }

    return jsonError(404, "Fonction IA inconnue.");
  } catch (error) {
    return handleApiError(error);
  }
}
