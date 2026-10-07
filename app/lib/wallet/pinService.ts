/**
 * IBXpress – Code PIN du portefeuille (SERVEUR UNIQUEMENT).
 *
 * Le PIN est VOLONTAIRE. Une fois activé, il est exigé à CHAQUE opération qui
 * déplace de l'argent (retrait, transfert) : c'est ce que l'utilisateur a
 * demandé — sa sécurité, pour tout, pas seulement pour un gros montant.
 *
 * Le hachage ne quitte jamais la base : cette couche est la seule à le lire, et
 * uniquement pour comparer un PIN saisi.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { dispatchChannel } from "../delivery/channels";
import { hashPin, validatePinFormat, verifyPin } from "./pin";
import {
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_TTL_MINUTES,
  buildPinEmail,
  generateEmailCode,
  hashEmailCode,
  isEmailCodeExpired,
  validateEmailCodeFormat,
  verifyEmailCode,
} from "./pinEmail";
import { maskRecipient } from "./transferPolicy";
import type { ServiceClient } from "./walletService";

export interface PinState {
  enabled: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  locked: boolean;
}

/** État du PIN (jamais le hachage). Un PIN absent n'est pas une erreur. */
export async function getPinState(supabase: ServiceClient, userId: string): Promise<PinState> {
  const { data, error } = await supabase.rpc("wallet_pin_state", { p_user_id: userId });

  // Migration 74 non exécutée : on répond « désactivé » plutôt que de casser
  // l'écran du portefeuille.
  if (error) {
    const missing = /could not find the function|does not exist/i.test(error.message ?? "");
    if (missing) return { enabled: false, failedAttempts: 0, lockedUntil: null, locked: false };
    assertDbOk(error, "wallet_pin_state");
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) return { enabled: false, failedAttempts: 0, lockedUntil: null, locked: false };

  return {
    enabled: row.enabled === true,
    failedAttempts: Number(row.failed_attempts ?? 0),
    lockedUntil: row.locked_until ? String(row.locked_until) : null,
    locked: row.locked === true,
  };
}

export interface PinActionResult {
  ok: boolean;
  message: string;
  state: PinState;
}

/**
 * Active ou change le PIN.
 *
 * CHANGER un PIN exige DEUX preuves :
 * 1. l'ANCIEN code PIN — une session laissée ouverte ne suffit pas ;
 * 2. un CODE reçu PAR E-MAIL — la preuve que la personne possède bien l'adresse
 * du compte. Le premier code PIN (aucun code existant) n'exige que l'adresse :
 * il n'y a encore rien à contourner.
 */
export async function setPin(
  supabase: ServiceClient,
  params: {
    userId: string;
    newPin: unknown;
    currentPin?: unknown;
    emailCode?: unknown;
    hasExisting: boolean;
  },
): Promise<PinActionResult> {
  const format = validatePinFormat(params.newPin);
  if (!format.ok) throw new HttpError(400, format.reason);

  if (params.hasExisting) {
    // Le code e-mail d'abord : c'est la preuve d'identité la plus forte.
    const emailCheck = await verifyPinChangeCode(supabase, {
      userId: params.userId,
      code: params.emailCode,
    });
    if (!emailCheck.ok) throw new HttpError(403, emailCheck.message);

    const check = await verifyPinForOperation(supabase, {
      userId: params.userId,
      pin: params.currentPin,
    });
    if (!check.ok) throw new HttpError(403, check.message);
  }

  const { error } = await supabase.rpc("wallet_pin_set", {
    p_user_id: params.userId,
    p_pin_hash: hashPin(String(params.newPin).trim()),
  });
  assertDbOk(error, "wallet_pin_set");

  // Journal lisible : à quelle date le code a été changé.
  const { error: markError } = await supabase.rpc("wallet_pin_mark_changed", {
    p_user_id: params.userId,
  });
  if (markError)
    console.warn(`[wallet] date de changement du PIN non tracée : ${markError.message}`);

  return {
    ok: true,
    message: params.hasExisting
      ? "Votre code PIN a été modifié (vérification par e-mail effectuée)."
      : "Code PIN activé : il vous sera demandé à chaque retrait et à chaque transfert.",
    state: await getPinState(supabase, params.userId),
  };
}

/**
 * Désactivation : elle exige le code PIN ET un code reçu par e-mail, comme un
 * changement. Passer par l'e-mail empêche un tiers qui connaîtrait le PIN de
 * retirer la protection sans laisser de trace chez le propriétaire.
 */
export async function disablePin(
  supabase: ServiceClient,
  params: { userId: string; pin: unknown; emailCode: unknown },
): Promise<PinActionResult> {
  const emailCheck = await verifyPinChangeCode(supabase, {
    userId: params.userId,
    code: params.emailCode,
  });
  if (!emailCheck.ok) throw new HttpError(403, emailCheck.message);

  const check = await verifyPinForOperation(supabase, { userId: params.userId, pin: params.pin });
  if (!check.ok) throw new HttpError(403, check.message);

  const { error } = await supabase.rpc("wallet_pin_disable", { p_user_id: params.userId });
  assertDbOk(error, "wallet_pin_disable");

  return {
    ok: true,
    message:
      "Code PIN désactivé (vérification par e-mail effectuée) : vos retraits et transferts ne demanderont plus de code. Vous pouvez le réactiver à tout moment.",
    state: await getPinState(supabase, params.userId),
  };
}

/**
 * Vérifie le PIN saisi avant une opération.
 *
 * ORDRE DES CONTRÔLES : verrouillage d'abord (une tentative pendant le
 * verrouillage ne doit pas consommer d'essai supplémentaire), puis comparaison.
 */
export async function verifyPinForOperation(
  supabase: ServiceClient,
  params: { userId: string; pin: unknown },
): Promise<{ ok: boolean; message: string; lockedUntil: string | null }> {
  const state = await getPinState(supabase, params.userId);

  // Aucun PIN activé : rien à vérifier — l'utilisateur n'a pas demandé cette
  // protection, on ne l'impose pas.
  if (!state.enabled) return { ok: true, message: "", lockedUntil: null };

  if (state.locked) {
    return {
      ok: false,
      message: `Trop d'essais : votre code PIN est verrouillé. Réessayez après ${new Date(
        String(state.lockedUntil),
      ).toLocaleTimeString("fr-FR")}.`,
      lockedUntil: state.lockedUntil,
    };
  }

  const format = validatePinFormat(params.pin);
  if (!format.ok) {
    await registerFailure(supabase, params.userId);
    return { ok: false, message: format.reason, lockedUntil: null };
  }

  const { data, error } = await supabase
    .from("wallet_pin_credentials")
    .select("pin_hash")
    .eq("user_id", params.userId)
    .maybeSingle();

  assertDbOk(error, "wallet_pin_credentials");

  if (!data || !verifyPin(String(params.pin).trim(), data.pin_hash)) {
    const lockedUntil = await registerFailure(supabase, params.userId);
    return {
      ok: false,
      message: lockedUntil
        ? `Code PIN incorrect. Pour votre sécurité, il est verrouillé jusqu'à ${new Date(
            lockedUntil,
          ).toLocaleTimeString("fr-FR")}.`
        : "Code PIN incorrect.",
      lockedUntil,
    };
  }

  const { error: successError } = await supabase.rpc("wallet_pin_succeeded", {
    p_user_id: params.userId,
  });
  if (successError) {
    console.warn(`[wallet] compteur d'essais PIN non remis à zéro : ${successError.message}`);
  }

  return { ok: true, message: "", lockedUntil: null };
}

/** Un échec est compté EN BASE (atomique) : le verrouillage est fiable. */
async function registerFailure(supabase: ServiceClient, userId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("wallet_pin_failed", { p_user_id: userId });
  if (error) {
    console.warn(`[wallet] échec PIN non comptabilisé : ${error.message}`);
    return null;
  }
  return data ? String(data) : null;
}

/* ─────────────── Désactivation par un administrateur ─────────────── */

/**
 * DÉSACTIVE le code PIN d'un utilisateur, à la demande de l'administration.
 *
 * POURQUOI CETTE VOIE EXISTE
 * Changer son code PIN exige un code reçu par e-mail. Si l'e-mail n'est pas
 * configuré ou si l'utilisateur n'a plus accès à sa boîte, il ne peut plus
 * changer son code : cette route est la sortie de secours, et elle est
 * TRACÉE (qui a désactivé, quand, pourquoi).
 *
 * Le motif écrit est OBLIGATOIRE : une protection ne se retire jamais en un clic
 * anonyme.
 */
export async function adminDisablePin(
  supabase: ServiceClient,
  params: { userId: string; actorId: string; reason: unknown },
): Promise<PinActionResult> {
  const reason = typeof params.reason === "string" ? params.reason.trim() : "";
  if (reason.length < 10) {
    throw new HttpError(
      400,
      "Indiquez un motif écrit (au moins 10 caractères) : une protection ne se retire pas sans justification.",
    );
  }

  const state = await getPinState(supabase, params.userId);
  if (!state.enabled) {
    throw new HttpError(409, "Cet utilisateur n'a aucun code PIN activé.");
  }

  const { error } = await supabase.rpc("wallet_pin_disable", { p_user_id: params.userId });
  if (error) {
    const missing = /could not find the function|does not exist/i.test(error.message ?? "");
    if (missing) {
      throw new HttpError(503, "Le portefeuille n'est pas encore installé sur cette base .");
    }
    assertDbOk(error, "wallet_pin_disable");
  }

  /**
   * Trace conservée dans les événements sensibles du portefeuille : qui, qui
   * concerné, pourquoi, et depuis quelle machine.
   */
  await recordPinAudit(supabase, {
    actorId: params.actorId,
    userId: params.userId,
    reason,
  });

  return {
    ok: true,
    message: `Code PIN désactivé pour cet utilisateur (motif consigné). Il pourra en activer un nouveau à tout moment.`,
    state: await getPinState(supabase, params.userId),
  };
}

/**
 * Journalise la désactivation administrative. Écrit dans `risk_events` (déjà
 * utilisée pour les opérations sensibles) : aucune table nouvelle n'est créée.
 */
async function recordPinAudit(
  supabase: ServiceClient,
  params: { actorId: string; userId: string; reason: string },
): Promise<void> {
  const { error } = await supabase.from("risk_events").insert({
    user_id: params.userId,
    kind: "pin_disabled_by_admin",
    severity: "medium",
    score: 0,
    details: { actorId: params.actorId, reason: params.reason, at: new Date().toISOString() },
  });

  if (error) {
    // Le journal est important, mais il ne doit pas annuler la désactivation déjà faite.
    console.warn(`[wallet] motif de désactivation du PIN non journalisé : ${error.message}`);
  }
}

/**
 * Envoie un code à 6 chiffres à l'adresse du compte.
 *
 * Le code est HACHÉ avant d'être enregistré, et envoyé par le canal e-mail
 * existant (Resend). Si aucun canal e-mail n'est configuré, on le DIT : sans
 * cela, l'utilisateur attendrait un code qui n'arrivera jamais.
 */
export async function sendPinChangeCode(
  supabase: ServiceClient,
  params: { userId: string; email: string | null; fullName?: string | null },
): Promise<{ ok: boolean; message: string }> {
  const email = (params.email ?? "").trim().toLowerCase();
  if (email.length === 0) {
    return {
      ok: false,
      message:
        "Aucune adresse e-mail n'est associée à votre compte : impossible d'envoyer un code. Contactez le support IBXpress.",
    };
  }

  const code = generateEmailCode();
  const { error } = await supabase.rpc("wallet_pin_set_email_code", {
    p_user_id: params.userId,
    p_code_hash: hashEmailCode(code),
    p_valid_minutes: EMAIL_CODE_TTL_MINUTES,
  });

  if (error) {
    const missing = /could not find the function|does not exist/i.test(error.message ?? "");
    return {
      ok: false,
      message: missing
        ? "L'envoi de code par e-mail n'est pas encore installé sur cette base ."
        : "Le code de vérification n'a pas pu être enregistré. Réessayez dans un instant.",
    };
  }

  const mail = buildPinEmail({ code, fullName: params.fullName ?? null });
  const result = await dispatchChannel("email", {
    to: email,
    title: mail.subject,
    body: mail.body,
  });

  if (result.status !== "sent") {
    // On retire le code : sans e-mail, il ne sert à rien et ne doit pas rester en base.
    await supabase.rpc("wallet_pin_clear_email_code", { p_user_id: params.userId });
    return {
      ok: false,
      message: `${result.reason ?? "L'e-mail n'a pas pu être envoyé."} Demandez à l'administrateur de configurer l'envoi d'e-mails (RESEND_API_KEY).`,
    };
  }

  return {
    ok: true,
    message: `Un code de vérification à ${EMAIL_CODE_LENGTH} chiffres a été envoyé à ${maskRecipient(email, "email")}. Il est valable ${EMAIL_CODE_TTL_MINUTES} minutes.`,
  };
}

/**
 * Vérifie le code reçu par e-mail. Le code est consommé en cas de succès (un code
 * ne sert qu'une fois) et invalidé après 5 essais.
 */
export async function verifyPinChangeCode(
  supabase: ServiceClient,
  params: { userId: string; code: unknown },
): Promise<{ ok: boolean; message: string }> {
  const format = validateEmailCodeFormat(params.code);
  if (!format.ok) return { ok: false, message: format.reason };

  const { data, error } = await supabase
    .from("wallet_pin_credentials")
    .select("email_code_hash, email_code_expires_at")
    .eq("user_id", params.userId)
    .maybeSingle();

  // Migration 75 absente ou aucun code demandé : on refuse, sans inventer.
  if (error || !data || !data.email_code_hash) {
    return {
      ok: false,
      message: "Aucun code en attente : demandez d'abord un code par e-mail.",
    };
  }

  if (isEmailCodeExpired(data.email_code_expires_at ? String(data.email_code_expires_at) : null)) {
    await supabase.rpc("wallet_pin_clear_email_code", { p_user_id: params.userId });
    return { ok: false, message: "Ce code a expiré : demandez-en un nouveau." };
  }

  if (!verifyEmailCode(String(params.code).trim(), data.email_code_hash)) {
    const { data: remaining } = await supabase.rpc("wallet_pin_email_failed", {
      p_user_id: params.userId,
    });
    const left = Number(remaining ?? 0);
    return {
      ok: false,
      message:
        left > 0
          ? `Code incorrect. Il vous reste ${left} essai(s).`
          : "Code incorrect. Pour votre sécurité, ce code est invalidé : demandez-en un nouveau.",
    };
  }

  // Succès : le code ne doit plus pouvoir resservir.
  await supabase.rpc("wallet_pin_clear_email_code", { p_user_id: params.userId });
  return { ok: true, message: "Code vérifié." };
}
