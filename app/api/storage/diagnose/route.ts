/**
 * IBXpress – Diagnostic du stockage (§33).
 *
 * GET /api/storage/diagnose
 *
 * Répond à la question « pourquoi une image ne s'affiche-t-elle plus après
 * rechargement ? » SANS exposer le moindre secret :
 *
 *  - la configuration est-elle exploitable (bucket public, URL publique) ?
 *  - l'URL publique configurée est-elle réellement publique (jamais un point
 *    d'accès S3, jamais une signature) ?
 *  - l'URL stockée en base est-elle PERMANENTE ou SIGNÉE (donc expirante) ?
 *  - cette URL répond-elle réellement (code HTTP) ?
 *
 * Réponse : { configuration, urls, probes, verdict, solutions[] }.
 */

import { getQueryParam, handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, getRequestUser } from "../../../lib/supabaseServer";
import { STORAGE_BUCKETS } from "../../../lib/storage/config";
import {
  analyzeStoredUrl,
  headObjectInBucket,
  publicUrlFor,
  readR2Settings,
} from "../../../lib/storage";

export const dynamic = "force-dynamic";

/** Vérifie qu'une URL répond réellement (HEAD, puis GET partiel en secours). */
async function probe(url: string): Promise<{ status: number | null; note: string }> {
  try {
    const head = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (head.status !== 405 && head.status !== 501) {
      return { status: head.status, note: head.statusText || "" };
    }
  } catch {
    // Certains hébergeurs refusent HEAD : on tente une requête partielle.
  }

  try {
    const ranged = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      cache: "no-store",
    });
    return { status: ranged.status, note: ranged.statusText || "" };
  } catch (error) {
    return {
      status: null,
      note: error instanceof Error ? error.message : "requête impossible",
    };
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const settings = readR2Settings();
    const base = settings.publicBaseUrl;
    const endpoint = settings.accountId
      ? `https://${settings.accountId}.r2.cloudflarestorage.com`
      : null;

    const configuration = {
      provider: "cloudflare-r2",
      publicBucket: settings.publicBucket,
      privateBucket: settings.privateBucket,
      publicUrlConfigured: Boolean(base),
      publicUrlLooksLikeS3Endpoint: Boolean(base && base.includes("r2.cloudflarestorage.com")),
      publicUrlContainsSignature: Boolean(
        base && /[?&](x-amz-signature|signature|token)=/i.test(base),
      ),
      credentialsPresent: Boolean(settings.accessKeyId && settings.secretAccessKey && endpoint),
    };

    // URL analysée : celle d'un utilisateur connecté, ou celle passée en paramètre.
    const user = await getRequestUser(request);
    const explicitUrl = getQueryParam(request, "url");
    let storedUrl: string | null = explicitUrl;
    let source: string | null = explicitUrl ? "parametre_url" : null;

    if (!explicitUrl && user) {
      const supabase = createServiceClient();
      const { data } = await supabase
        .from("profiles")
        .select("avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      storedUrl = typeof data?.avatar_url === "string" ? data.avatar_url : null;
      source = "profiles.avatar_url";
    }

    const analysis = storedUrl ? analyzeStoredUrl(storedUrl) : null;

    // URL canonique recalculée depuis la clé d'objet (chemin attendu).
    const canonical =
      analysis?.objectKey && base ? publicUrlFor(STORAGE_BUCKETS.PUBLIC, analysis.objectKey) : null;

    const urls = {
      source,
      stored: storedUrl,
      kind: analysis?.kind ?? null,
      objectKey: analysis?.objectKey ?? null,
      expiresAt: analysis?.expiresAt ?? null,
      canonical,
      needsRepair: Boolean(analysis && analysis.kind !== "public_permanent"),
    };

    const probes: Record<string, { status: number | null; note: string }> = {};
    if (storedUrl && analysis?.kind !== "invalid") {
      probes.storedUrl = await probe(storedUrl);
    }
    if (canonical && canonical !== storedUrl) {
      probes.canonicalUrl = await probe(canonical);
    }

    /**
     * VÉRIFICATION DIRECTE DANS LE STOCKAGE.
     *
     * C'est le contrôle décisif : un fichier peut exister dans Cloudflare et son
     * URL publique ne rien renvoyer, soit parce que l'accès public n'est pas
     * activé sur CE bucket, soit parce que le fichier a été rangé dans un AUTRE
     * bucket que celui du domaine public.
     */
    const objectKey = getQueryParam(request, "objectKey") ?? analysis?.objectKey ?? null;
    const askedBucket = getQueryParam(request, "bucket") ?? settings.publicBucket;
    const alsoCheck = getQueryParam(request, "alsoCheck");

    const bucketsToCheck = [askedBucket, alsoCheck].filter(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );

    const objectChecks: Record<string, { found: boolean; sizeBytes: number | null }> = {};

    if (objectKey && bucketsToCheck.length > 0) {
      for (const bucketName of [...new Set(bucketsToCheck)]) {
        try {
          const head = await headObjectInBucket(bucketName, objectKey);
          objectChecks[bucketName] = {
            found: head !== null,
            sizeBytes: head?.sizeBytes ?? null,
          };
        } catch (checkError) {
          objectChecks[bucketName] = { found: false, sizeBytes: null };
          console.error(
            "[storage] diagnose head:",
            checkError instanceof Error ? checkError.message : checkError,
          );
        }
      }
    }

    const urlHost = base ? new URL(base).host : null;
    const foundIn = Object.entries(objectChecks)
      .filter(([, result]) => result.found)
      .map(([name]) => name);

    const publicUrlBucket = {
      configuredBucket: settings.publicBucket,
      publicUrlHost: urlHost,
      /** Domaine r2.dev : il appartient à UN SEUL bucket. */
      isDevDomain: Boolean(urlHost && /\.r2\.dev$/i.test(urlHost)),
      objectKey,
      checked: objectChecks,
      foundIn,
      /** Le fichier manque dans le bucket utilisé par l'URL publique. */
      missingInConfiguredBucket: Boolean(
        objectKey && objectChecks[askedBucket ?? ""] && !objectChecks[askedBucket ?? ""].found,
      ),
    };

    const solutions: string[] = [];

    if (!configuration.publicUrlConfigured) {
      solutions.push(
        "CLOUDFLARE_R2_PUBLIC_URL est vide : l'URL publique ne peut pas être calculée. Renseignez le domaine public du bucket (Public Development URL r2.dev ou domaine personnalisé cdn.ibxpress.com).",
      );
    }
    if (configuration.publicUrlLooksLikeS3Endpoint) {
      solutions.push(
        "CLOUDFLARE_R2_PUBLIC_URL pointe vers le point d'accès S3 (r2.cloudflarestorage.com) : cet accès exige une signature et n'est PAS public. Utilisez le domaine public du bucket.",
      );
    }
    if (configuration.publicUrlContainsSignature) {
      solutions.push(
        "CLOUDFLARE_R2_PUBLIC_URL contient une signature : elle expire. Une base publique ne doit contenir aucune signature.",
      );
    }
    if (analysis?.kind === "signed") {
      solutions.push(
        "L'URL stockée est SIGNÉE : elle expire, donc l'image disparaît après quelques minutes. En base, stockez l'URL publique PERMANENTE ; l'URL signée ne sert qu'à consulter un fichier privé, à la demande.",
      );
    }
    if (analysis?.kind === "s3_endpoint") {
      solutions.push(
        "L'URL stockée pointe vers le point d'accès S3 : elle est refusée par le navigateur sans signature. Corrigez CLOUDFLARE_R2_PUBLIC_URL puis relisez la valeur (elle sera réparée automatiquement).",
      );
    }
    if (probes.storedUrl?.status === 403) {
      solutions.push(
        "Le stockage répond 403 : le bucket PUBLIC n'est pas réellement public. Activez une Public Development URL (r2.dev) ou un domaine personnalisé sur le bucket IBXpress Storage.",
      );
    }
    if (probes.storedUrl?.status === 404) {
      solutions.push(
        "Le stockage répond 404 : l'objet n'existe pas à cette clé (fichier jamais envoyé ou clé erronée).",
      );
    }
    if (probes.canonicalUrl?.status === 200 && probes.storedUrl?.status !== 200) {
      solutions.push(
        "L'URL canonique recalculée fonctionne : elle remplacera automatiquement la valeur stockée à la prochaine lecture du profil.",
      );
    }
    if (foundIn.length > 0 && !foundIn.includes(publicUrlBucket.configuredBucket ?? "")) {
      solutions.push(
        `Le fichier existe dans le bucket « ${foundIn.join(", ")} » mais l'URL publique utilise le bucket « ${publicUrlBucket.configuredBucket} » : le domaine r2.dev appartient à UN SEUL bucket. Corrigez CLOUDFLARE_R2_BUCKET_NAME (ou le domaine public) pour qu'ils correspondent, ou recopiez le fichier dans le bon bucket.`,
      );
    }
    if (publicUrlBucket.missingInConfiguredBucket) {
      solutions.push(
        `Le fichier est INTROUVABLE dans le bucket « ${publicUrlBucket.configuredBucket} » : il a probablement été envoyé dans un autre bucket (ancien nom). Comparez avec ?alsoCheck=<autre-bucket>.`,
      );
    }
    if (foundIn.length > 0 && probes.storedUrl?.status === 403) {
      solutions.push(
        "Le fichier est bien présent, mais l'URL publique répond 403 : activez l'accès public du bucket (Cloudflare → R2 → bucket → Settings → Public Development URL → « Allow Access ») ou utilisez un domaine personnalisé.",
      );
    }
    if (foundIn.length > 0 && probes.storedUrl?.status === 404) {
      solutions.push(
        "Le fichier est présent dans le stockage mais l'URL publique répond 404 : le domaine public ne correspond pas à ce bucket. Vérifiez CLOUDFLARE_R2_PUBLIC_URL.",
      );
    }
    if (solutions.length === 0) {
      solutions.push("Aucun problème détecté : le stockage public répond correctement.");
    }

    return jsonOk({
      configuration,
      urls,
      probes,
      publicUrlBucket,
      verdict:
        analysis?.kind === "public_permanent" && probes.storedUrl?.status === 200
          ? "ok"
          : "a_corriger",
      solutions,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
