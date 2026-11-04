/**
 * IBXpress – Live shopping : delivrance des jetons d'acces (SERVEUR).
 *
 * c'est LE point de securite du live :
 *   - le role (diffuseur / spectateur) est DECIDE ICI, a partir de la base ;
 *   - le navigateur ne fournit que l'identifiant du live, jamais un role ;
 *   - un spectateur obtient un jeton qui ne permet NI de publier une piste,
 *     NI d'envoyer des messages de donnees ;
 *   - une personne non connectee peut regarder (jeton « invite »), mais ce
 *     jeton ne donne aucun droit d'ecriture.
 */

import { randomUUID } from "node:crypto";

import { HttpError } from "../http";
import { createServiceClient, getRequestUser } from "../supabaseServer";
import { LIVE_NOT_CONFIGURED_MESSAGE, assertLiveEnabled } from "./config";
import { getInfrastructureForLive } from "./infrastructure";
import {
  countLiveAnonymousViewers,
  countLiveParticipants,
  countLiveViewers,
  createLiveToken,
  ensureLiveRoom,
} from "./livekit";
import {
  identityForGuest,
  identityForUser,
  resolveLiveAccess,
  sanitizeAuthorName,
  sanitizeAvatarUrl,
  type LiveRole,
} from "./policy";
import { getLiveDetail, loadLiveSeller, type LiveSessionView } from "./service";

export interface IssuedLiveToken {
  token: string;
  url: string;
  role: LiveRole;
  identity: string;
  displayName: string;
  expiresIn: number;
  /** true = la personne connectee est le vendeur proprietaire du live. */
  isOwner: boolean;
  live: LiveSessionView;
}

export async function issueLiveToken(
  request: Request,
  liveId: string,
  options: { preferViewer?: boolean } = {},
): Promise<IssuedLiveToken> {
  assertLiveEnabled();

  const supabase = createServiceClient();
  const { live } = await getLiveDetail(supabase, liveId);

  /*
   * INFRASTRUCTURE (migration 98) : le jeton est signé avec la configuration du
   * CLUSTER attribué au live. Sans cluster attribué, on retombe exactement sur
   * la configuration d'environnement (comportement historique).
   */
  const infrastructure = await getInfrastructureForLive(supabase, live.clusterId);
  const liveKit = infrastructure.config;
  if (!liveKit) {
    throw new HttpError(503, LIVE_NOT_CONFIGURED_MESSAGE);
  }

  const user = await getRequestUser(request);
  const seller = user ? await loadLiveSeller(supabase, user.id) : null;

  let banned = false;
  if (user) {
    const { data, error } = await supabase
      .from("live_bans")
      .select("user_id")
      .eq("live_id", liveId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      throw new HttpError(500, "Impossible de vérifier l'accès à ce live.");
    }
    banned = Boolean(data?.user_id);
  }

  const isOwner = Boolean(seller) && seller?.sellerId === live.seller.id;
  const computedAccess = resolveLiveAccess({
    authenticated: Boolean(user),
    isOwner,
    isVerifiedSeller: seller?.isVerified === true,
    liveStatus: live.status,
    banned,
  });
  /*
   * Un vendeur qui OUVRE SA PROPRE PAGE PUBLIQUE ne doit pas allumer sa camera
   * par surprise : l'interface demande explicitement un jeton spectateur, et le
   * serveur accepte cette REDUCTION de droits (jamais l'inverse).
   */
  const access =
    options.preferViewer === true && computedAccess === "publisher" ? "viewer" : computedAccess;

  if (access === "blocked") {
    if (banned) {
      throw new HttpError(403, "Vous ne pouvez plus participer à ce live.");
    }
    throw new HttpError(
      410,
      live.status === "blocked"
        ? "Ce live a été interrompu par l'administration IBXpress."
        : "Ce live est terminé. Retrouvez les autres lives en cours.",
    );
  }

  /*
   * PLAFOND DE LA SALLE
   * La salle est creee AVANT le premier participant avec `maxParticipants` :
   * LiveKit refuse alors lui-meme les personnes en trop (pas seulement notre
   * compteur). Le comptage ci-dessous donne en plus un message clair.
   */
  await ensureLiveRoom(live.roomName, liveKit.maxParticipants, liveKit);

  /*
   * SEUIL D'INVITES
   * `LIVE_ANONYMOUS_VIEWER_LIMIT` (0 = desactive) : au-dela de ce nombre de
   * spectateurs anonymes connectes, une CONNEXION est exigee pour entrer.
   * Le comptage se fait sur les identites `guest:` creees par ce module.
   */
  if (!user && liveKit.anonymousViewerLimit > 0) {
    const anonymousViewers = await countLiveAnonymousViewers(live.roomName, liveKit);
    if (anonymousViewers !== null && anonymousViewers >= liveKit.anonymousViewerLimit) {
      throw new HttpError(
        401,
        "Ce live est très suivi : connectez-vous pour continuer à le regarder.",
        { code: "login_required" },
      );
    }
  }

  if (access === "viewer") {
    const participants = await countLiveParticipants(live.roomName, liveKit);
    if (participants !== null && participants >= liveKit.maxParticipants) {
      throw new HttpError(
        429,
        "La salle de ce live est complète. Réessayez dans un instant.",
        { code: "room_full" },
      );
    }
  }

  /*
   * PIC DE SPECTATEURS (statistique).
   *
   * Best-effort : on relève le nombre de spectateurs au moment où une personne
   * entre, et on ne met à jour que si le pic augmente. Un échec ici ne doit
   * jamais empêcher quelqu'un d'entrer dans le live.
   */
  try {
    const viewers = await countLiveViewers(live.roomName, liveKit);
    if (viewers !== null) {
      const projected = viewers + (access === "viewer" ? 1 : 0);
      if (projected > live.viewerPeak) {
        await supabase
          .from("live_sessions")
          .update({ viewer_peak: projected })
          .eq("id", live.id);
      }
    }
  } catch {
    /* statistique uniquement : aucune conséquence sur l'accès */
  }

  let displayName: string;
  let identity: string;
  /** Nom et photo ne partent QUE si la personne accepte d'apparaître. */
  let avatarUrl: string | null = null;
  let showInLive = false;

  if (user) {
    identity = identityForUser(user.id);

    if (access === "publisher") {
      displayName = sanitizeAuthorName(seller?.shopName, "Vendeur IBXpress");
      avatarUrl = sanitizeAvatarUrl(seller?.logoUrl);
      showInLive = true;
    } else {
      /*
       * `show_in_live` arrive avec la migration 94 : si elle n'est pas encore
       * jouée, on retombe proprement sur le nom seul (jamais d'erreur visible).
       */
      const first = await supabase
        .from("profiles")
        .select("full_name, avatar_url, show_in_live")
        .eq("id", user.id)
        .maybeSingle();

      const profile = (
        first.error
          ? (
              await supabase
                .from("profiles")
                .select("full_name")
                .eq("id", user.id)
                .maybeSingle()
            ).data
          : first.data
      ) as { full_name?: unknown; avatar_url?: unknown; show_in_live?: unknown } | null;

      // Jamais l'e-mail (même tronqué) comme nom public du participant.
      displayName = sanitizeAuthorName(profile?.full_name, "Spectateur");
      showInLive = first.error ? true : profile?.show_in_live !== false;
      avatarUrl = showInLive ? sanitizeAvatarUrl(profile?.avatar_url) : null;
    }
  } else {
    identity = identityForGuest(randomUUID().replace(/-/g, ""));
    displayName = `Invité ${Math.floor(1000 + Math.random() * 9000)}`;
    showInLive = false;
  }

  const signed = await createLiveToken(
    {
      identity,
      displayName,
      roomName: live.roomName,
      canPublish: access === "publisher",
      metadata: {
        liveId,
        role: access,
        // `null` = la personne ne souhaite pas apparaître (compteur seulement).
        displayName: showInLive ? displayName : null,
        avatarUrl,
        showInLive,
      },
    },
    /* Clés du CLUSTER attribué au live (jamais transmises au client). */
    liveKit,
  );

  return {
    token: signed.token,
    url: signed.url,
    role: access,
    identity,
    displayName,
    expiresIn: signed.expiresIn,
    isOwner,
    live,
  };
}
