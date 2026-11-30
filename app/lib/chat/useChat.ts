"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  deleteChatMessage,
  editChatMessage,
  fetchConversations,
  fetchInvoices,
  fetchMessages,
  markConversationRead,
  sendChatMessage,
  uploadChatImage,
} from "./client";
import { startPolling } from "../client/polling";
import { notifyBellChanged } from "../notifications/bellBus";
import {
  subscribeToConversation,
  subscribeToUserConversations,
  type RealtimeStatus,
} from "./realtime";
import { mergeMessages, totalUnread } from "./validation";
import type {
  ChatAttachment,
  ChatInvoiceView,
  ChatMessage,
  ConversationSummary,
} from "./types";

/**
 * IBXpress – Chat marketplace : état partagé de l'interface.
 *
 * Deux hooks, un seul endroit pour la logique :
 *   * `useChatThread`      → un fil (messages, envoi, images, lecture) ;
 *   * `useConversationList` → la liste des fils (recherche à l'écran, compteurs).
 *
 * La fenêtre flottante et la page « Messages » s'appuient dessus : le
 * comportement (polling, états, envoi d'images) est donc identique partout.
 *
 * TEMPS RÉEL (Supabase Realtime) : les changements arrivent par le canal — voir
 * `realtime.ts`. Ces hooks sont la SOURCE UNIQUE de l'abonnement : un seul canal
 * par sujet, quelle que soit l'interface (page Messages, fenêtre flottante,
 * pastilles du bandeau). Le sondage ne subsiste que comme FILET DE SÉCURITÉ et
 * passe au battement lent dès que le canal est « live ».
 *
 * Repli : sans Realtime (projet non configuré, migration 81 non exécutée, réseau,
 * onglet rouvert), rien ne casse — la cadence de repli s'applique telle quelle.
 */

/**
 * Repli quand le temps réel n'est PAS disponible.
 *
 * 15 s et non 5 s : le canal Realtime pousse les nouveaux messages
 * instantanément ; ce sondage n'est qu'un filet de sécurité. À 5 s, un onglet de
 * conversation laissé ouvert produisait ~720 requêtes par heure — de quoi épuiser
 * un plan Supabase gratuit avec deux ou trois comptes.
 */
export const CHAT_POLL_INTERVAL_MS = 15000;

/**
 * Fenêtre affichée à l'ouverture d'un fil : les DERNIÈRES 24 HEURES.
 *
 * Avant, c'était « les 30 derniers messages », quel que soit leur âge : sur un
 * fil ancien, le premier écran téléchargeait donc des semaines d'historique, et
 * les anciens messages se retrouvaient mêlés aux nouveaux. L'ouverture se limite
 * désormais aux DEUX derniers jours ; le reste arrive UNIQUEMENT sur action de la
 * personne (« Afficher les anciens messages »), jamais au défilement.
 */
export const CHAT_WINDOW_DAYS = 2;

/**
 * Messages chargés au maximum dans la fenêtre d'ouverture.
 * Borne de sécurité pour un fil exceptionnellement bavard : le reste du jour
 * arrive par « Messages plus anciens ».
 */
export const INITIAL_PAGE = 50;

/**
 * Cadence des pastilles d'en-tête : bien plus lente que le fil. Le bandeau est
 * présent sur toutes les pages — inutile d'interroger le serveur aussi souvent
 * qu'une conversation ouverte.
 */
export const CHAT_UNREAD_POLL_INTERVAL_MS = 60000;

/**
 * Cadence de sécurité quand le temps réel est actif : le canal Realtime pousse
 * les changements, ce battement ne sert qu'à rattraper un événement manqué.
 */
export const CHAT_LIVE_HEARTBEAT_MS = 30000;

/**
 * Battement quand le temps réel est actif : le canal pousse les changements, ce
 * sondage ne sert qu'à rattraper un événement manqué. 5 min suffisent — la
 * pastille est mise à jour à la seconde par le canal.
 */
export const CHAT_UNREAD_LIVE_HEARTBEAT_MS = 300000;

/* ────────────────── Temps réel : source UNIQUE de l'abonnement ────────────────── */

/**
 * S'abonne à UN fil et renvoie l'état du canal.
 *
 * Les rappels sont lus par référence : changer de fonction ne réabonne pas (sinon
 * un canal serait recréé à chaque rendu). À chaque (re)connexion, on RATTRAPE une
 * fois : les événements survenus pendant la coupure ne sont jamais perdus.
 */
function useConversationChannel(
  conversationId: string | null,
  onMessagesChanged: () => void,
  onInvoiceChanged?: () => void,
): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const callbacks = useRef({ onMessagesChanged, onInvoiceChanged });
  callbacks.current = { onMessagesChanged, onInvoiceChanged };

  useEffect(() => {
    if (!conversationId) {
      setStatus("unavailable");
      return undefined;
    }

    const subscription = subscribeToConversation(conversationId, {
      onMessagesChanged: () => callbacks.current.onMessagesChanged(),
      onInvoiceChanged: () => callbacks.current.onInvoiceChanged?.(),
      onStatus: (next) => {
        setStatus(next);
        if (next === "live") callbacks.current.onMessagesChanged();
      },
    });

    return () => subscription.close();
  }, [conversationId]);

  return status;
}

/** S'abonne à TOUS les fils de la personne connectée (liste, pastille). */
function useConversationsChannel(enabled: boolean, onChanged: () => void): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const callback = useRef(onChanged);
  callback.current = onChanged;

  useEffect(() => {
    if (!enabled) {
      setStatus("unavailable");
      return undefined;
    }

    const subscription = subscribeToUserConversations({
      onConversationsChanged: () => callback.current(),
      onStatus: (next) => {
        setStatus(next);
        if (next === "live") callback.current();
      },
    });

    return () => subscription.close();
  }, [enabled]);

  return status;
}

/* ─────────────────────── Pastille « Messages » ─────────────────────── */

/**
 * Nombre de messages non lus de l'utilisateur connecté (acheteur OU vendeur :
 * le serveur renvoie les deux côtés). Sert aux pastilles de la barre de
 * navigation et du tableau de bord vendeur.
 */
export function useChatUnread(enabled: boolean): number {
  const [unread, setUnread] = useState(0);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const result = await fetchConversations();
    if (!alive.current || !result.ok) return;
    setUnread(totalUnread(result.data?.conversations ?? []));
  }, []);

  // Temps réel : la pastille devient INSTANTANÉE. Avant, chaque page interrogeait
  // le serveur toutes les 60 s pour un compteur qui bouge rarement.
  const live = useConversationsChannel(enabled, load);

  useEffect(() => {
    if (!enabled) {
      // Déconnecté : aucune pastille d'une session précédente ne doit subsister.
      alive.current = false;
      setUnread(0);
      return undefined;
    }

    alive.current = true;
    void load();

    // En direct : simple battement de sécurité (5 min). Sinon : repli à 60 s.
    const intervalMs =
      live === "live" ? CHAT_UNREAD_LIVE_HEARTBEAT_MS : CHAT_UNREAD_POLL_INTERVAL_MS;
    const polling = startPolling(load, { intervalMs, runImmediately: false });

    return () => {
      alive.current = false;
      polling.stop();
    };
  }, [enabled, live, load]);

  // Déconnecté : aucune pastille ne doit subsister d'une session précédente.
  return enabled ? unread : 0;
}

/* ───────────────────────────── La liste ───────────────────────────── */

export function useConversationList(
  enabled: boolean,
  pollIntervalMs: number = CHAT_POLL_INTERVAL_MS,
) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await fetchConversations();
    if (!result.ok) {
      setError(result.error ?? "Lecture des conversations impossible.");
      setLoading(false);
      return;
    }
    setConversations(result.data?.conversations ?? []);
    setError("");
    setLoading(false);
  }, []);

  // Un seul canal partagé pour la liste et les pastilles (voir `realtime.ts`).
  const live = useConversationsChannel(enabled, load);

  useEffect(() => {
    if (!enabled) return undefined;

    let active = true;
    void (async () => {
      await load();
      if (!active) return;
    })();

    // Filet de sécurité : battement LENT si le canal est en direct, cadence de
    // repli sinon. Toujours en pause quand l'onglet est masqué.
    const intervalMs = live === "live" ? CHAT_LIVE_HEARTBEAT_MS : pollIntervalMs;
    const polling = startPolling(load, { intervalMs, runImmediately: false });

    return () => {
      active = false;
      polling.stop();
    };
  }, [enabled, live, load, pollIntervalMs]);

  return { conversations, loading, error, live, reload: load };
}

/* ───────────────────────────── Un fil ───────────────────────────── */

export interface PendingImage {
  file: File;
  previewUrl: string;
}

export function useChatThread(
  conversationId: string | null,
  currentUserId: string | null,
  pollIntervalMs: number = CHAT_POLL_INTERVAL_MS,
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<PendingImage[]>([]);

  /** Fil courant lu dans les rappels (évite les mises à jour d'un fil quitté). */
  const threadRef = useRef<string | null>(null);
  const lastAtRef = useRef<string | null>(null);
  /** Curseur des messages PLUS ANCIENS (chargement à la demande). */
  const olderCursorRef = useRef<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);

  useEffect(() => {
    threadRef.current = conversationId;
    lastAtRef.current = null;
    olderCursorRef.current = null;

    if (!conversationId) {
      return undefined;
    }

    let active = true;

    void (async () => {
      /*
       * OUVERTURE ALLÉGÉE : les DEUX derniers jours. L'historique plus ancien
       * n'est chargé QUE sur action de la personne (« Afficher les anciens
       * messages ») — rien ne se déclenche au défilement, pour ne pas appeler
       * la base à chaque remontée dans le fil.
       *
       * Si ces deux jours sont vides (fil calme depuis plusieurs jours), on
       * élargit une fois (30 jours), puis on demande la page précédant
       * maintenant : les DERNIERS messages s'affichent toujours.
       */
      let result = await fetchMessages(conversationId, {
        limit: INITIAL_PAGE,
        days: CHAT_WINDOW_DAYS,
      });

      if (result.ok && (result.data?.messages ?? []).length === 0) {
        result = await fetchMessages(conversationId, { limit: INITIAL_PAGE, days: 30 });
      }
      if (result.ok && (result.data?.messages ?? []).length === 0) {
        result = await fetchMessages(conversationId, {
          limit: INITIAL_PAGE,
          before: new Date().toISOString(),
        });
      }

      if (!active || threadRef.current !== conversationId) return;

      if (!result.ok) {
        setMessages([]);
        setError(result.error ?? "Lecture des messages impossible.");
        setLoading(false);
        return;
      }

      const received = result.data?.messages ?? [];
      setMessages(received);
      olderCursorRef.current = result.data?.nextCursor ?? null;
      /* Le serveur sait s'il existe réellement de l'historique (pas la taille). */
      setHasOlder(result.data?.hasMore === true);
      lastAtRef.current = received.length > 0 ? received[received.length - 1].createdAt : null;
      setError("");
      setLoading(false);

      await markConversationRead(conversationId);
      /* La pastille de l'en-tête se remet à jour immédiatement. */
      notifyBellChanged();
    })();

    return () => {
      active = false;
    };
  }, [conversationId]);

  /** Récupère uniquement ce qui est arrivé depuis le dernier message connu. */
  const refresh = useCallback(async () => {
    const id = threadRef.current;
    if (!id) return;

    const result = await fetchMessages(id, { after: lastAtRef.current });
    if (!result.ok || threadRef.current !== id) return;

    const received = result.data?.messages ?? [];
    if (received.length === 0) return;

    lastAtRef.current = received[received.length - 1].createdAt;
    // Fusion sans doublon : l'envoi local a pu déjà ajouter ce message.
    setMessages((current) => mergeMessages(current, received));
    await markConversationRead(id);
    notifyBellChanged();
  }, []);

  // Abonnement du fil — SOURCE UNIQUE : la page Messages et la fenêtre flottante
  // partagent ce canal au lieu d'en ouvrir chacune un.
  const live = useConversationChannel(conversationId, refresh);

  useEffect(() => {
    if (!conversationId) return undefined;

    // Filet de sécurité : 30 s en direct (le canal pousse l'essentiel), cadence de
    // repli sinon.
    const intervalMs = live === "live" ? CHAT_LIVE_HEARTBEAT_MS : pollIntervalMs;
    const polling = startPolling(refresh, { intervalMs, runImmediately: false });

    return () => polling.stop();
  }, [conversationId, refresh, live, pollIntervalMs]);

  /** Libère les aperçus locaux quand on quitte le fil. */
  useEffect(
    () => () => {
      setPending((current) => {
        current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return [];
      });
    },
    [conversationId],
  );

  const addFiles = useCallback((files: readonly File[]) => {
    /**
     * Images, VIDÉOS et PDF : demande produit explicite (un acheteur doit
     * pouvoir envoyer une photo, un court extrait vidéo, un devis ou une
     * facture). L'ancien filtre ignorait `video/*` : la sélection vidéo ne
     * produisait rien, en silence. La politique de stockage `chat_attachment`
     * accepte exactement ces familles — le serveur reste seul juge.
     */
    const allowed = [...files].filter(
      (file) =>
        file.type.startsWith("image/") ||
        file.type.startsWith("video/") ||
        file.type === "application/pdf",
    );
    if (allowed.length === 0) return;

    setPending((current) => {
      const room = Math.max(0, 4 - current.length);
      return [
        ...current,
        ...allowed.slice(0, room).map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
      ];
    });
  }, []);

  const removePending = useCallback((index: number) => {
    setPending((current) => {
      const target = current[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((_, position) => position !== index);
    });
  }, []);

  /** Envoie le texte et/ou les images en attente. Renvoie false si refusé. */
  const send = useCallback(
    async (
      text: string,
      replyTo?: { id: string; author: string | null; preview: string; kind?: string } | null,
    ): Promise<boolean> => {
      const id = threadRef.current;
      if (!id || sending) return false;

      const body = text.trim();
      if (body.length === 0 && pending.length === 0) return false;

      setSending(true);
      setError("");

      try {
        const attachments: ChatAttachment[] = [];
        for (const item of pending) {
          const uploaded = await uploadChatImage(id, item.file);
          if (!uploaded.ok || !uploaded.attachment) {
            setError(uploaded.reason ?? "Envoi de l'image impossible.");
            return false;
          }
          attachments.push(uploaded.attachment);
        }

        const payload =
          attachments.length > 0
            ? { type: "image" as const, attachments, body: body || null, replyTo: replyTo ?? undefined }
            : { type: "text" as const, body, replyTo: replyTo ?? undefined };

        const sent = await sendChatMessage(id, payload);
        if (!sent.ok) {
          setError(sent.error ?? "Envoi impossible.");
          return false;
        }

        const message = sent.data?.message;
        if (message) {
          lastAtRef.current = message.createdAt;
          // Le temps réel a pu déjà faire apparaître ce message : on fusionne
          // au lieu d'ajouter à l'aveugle (sinon : deux fois la même clé).
          setMessages((current) => mergeMessages(current, [message]));
        }

        pending.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        setPending([]);
        return true;
      } finally {
        setSending(false);
      }
    },
    [pending, sending],
  );

  /**
   * Charge UN jour de messages plus anciens (curseur `before`) et l'insère en
   * tête. L'ancien et le nouveau ne se mélangent jamais : la fusion TRIE sur
   * `created_at` puis `id`, donc la position d'un message ne dépend plus de
   * l'ordre d'arrivée des requêtes.
   */
  const loadOlder = useCallback(async () => {
    const id = threadRef.current;
    if (!id || !olderCursorRef.current) return;

    const result = await fetchMessages(id, {
      limit: INITIAL_PAGE,
      before: olderCursorRef.current,
    });
    if (!result.ok || threadRef.current !== id) return;

    const received = result.data?.messages ?? [];
    setMessages((current) => mergeMessages(received, current));
    olderCursorRef.current = result.data?.nextCursor ?? null;
    setHasOlder(result.data?.hasMore === true);
  }, []);

  /**
   * Envoi DIRECT d'une sélection de médias + légende.
   *
   * Utilisé par la fenêtre de composition (« Aperçu avant envoi ») : l'envoi
   * doit partir dans la même action que le clic sur « Envoyer », donc les
   * fichiers sont passés explicitement plutôt que lus dans l'état `pending`
   * (qui n'est pas encore à jour au moment de l'appel).
   */
  const sendFiles = useCallback(
    async (
      files: readonly File[],
      caption: string,
      replyTo?: { id: string; author: string | null; preview: string; kind?: string } | null,
    ): Promise<boolean> => {
      const id = threadRef.current;
      if (!id || sending) return false;
      if (files.length === 0 && caption.trim().length === 0) return false;

      setSending(true);
      setError("");

      try {
        const attachments: ChatAttachment[] = [];
        for (const file of files) {
          const uploaded = await uploadChatImage(id, file);
          if (!uploaded.ok || !uploaded.attachment) {
            setError(uploaded.reason ?? "Envoi du média impossible.");
            return false;
          }
          attachments.push(uploaded.attachment);
        }

        const body = caption.trim();
        const payload =
          attachments.length > 0
            ? { type: "image" as const, attachments, body: body || null, replyTo: replyTo ?? undefined }
            : { type: "text" as const, body, replyTo: replyTo ?? undefined };

        const sent = await sendChatMessage(id, payload);
        if (!sent.ok) {
          setError(sent.error ?? "Envoi impossible.");
          return false;
        }

        const message = sent.data?.message;
        if (message) {
          lastAtRef.current = message.createdAt;
          setMessages((current) => mergeMessages(current, [message]));
        }
        return true;
      } finally {
        setSending(false);
      }
    },
    [sending],
  );

  /**
   * MODIFIE un de mes messages puis remplace la bulle concernée.
   * Le serveur reste l'autorité (auteur uniquement, texte non supprimé).
   */
  const editMessageText = useCallback(async (messageId: string, body: string) => {
    const id = threadRef.current;
    if (!id) return false;

    const result = await editChatMessage(id, messageId, body);
    const updated = result.data?.message ?? null;
    if (!result.ok || !updated) return false;

    setMessages((current) => mergeMessages(current.filter((item) => item.id !== messageId), [updated]));
    return true;
  }, []);

  /** SUPPRIME (logiquement) un de mes messages ; la bulle devient « supprimé ». */
  const deleteMessageById = useCallback(async (messageId: string) => {
    const id = threadRef.current;
    if (!id) return false;

    const result = await deleteChatMessage(id, messageId);
    const updated = result.data?.message ?? null;
    if (!result.ok || !updated) return false;

    setMessages((current) => mergeMessages(current.filter((item) => item.id !== messageId), [updated]));
    return true;
  }, []);

  return {
    messages,
    loading,
    error,
    sending,
    pending,
    addFiles,
    removePending,
    sendFiles,
    send,
    /** Rafraîchissement immédiat (utilisé par le temps réel). */
    refresh,
    /** État du canal : « live » = le canal pousse, le sondage ralentit. */
    live,
    currentUserId,
    /** Historique : chargement à la demande. */
    loadOlder,
    hasOlder,
    /** Actions sur un message (menu contextuel). */
    editMessageText,
    deleteMessageById,
  };
}

/* ───────────────────────────── Factures ───────────────────────────── */

/**
 * Factures d'un fil, indexées par identifiant.
 *
 * L'état d'une facture ne se lit JAMAIS dans le message : la carte affichée
 * s'appuie sur cette table, relue à l'ouverture du fil puis après chaque action.
 * Le temps réel déclenche la même relecture quand l'autre côté agit.
 */
export function useConversationInvoices(conversationId: string | null) {
  const [byId, setById] = useState<Record<string, ChatInvoiceView>>({});
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!conversationId) return;
    const result = await fetchInvoices(conversationId);
    if (!result.ok) {
      setError(result.error ?? "Factures illisibles.");
      return;
    }

    const list = result.data?.invoices ?? [];
    setById(Object.fromEntries(list.map((invoice) => [invoice.invoice_id, invoice])));
    setError("");
  }, [conversationId]);

  /*
   * Temps réel : une facture change d'état (annonce de paiement, confirmation,
   * annulation), ou un message arrive — il peut accompagner une facture. Dans les
   * deux cas on relit l'état RÉEL depuis le serveur.
   *
   * L'abonnement est ouvert ICI, pas dans chaque écran : la fenêtre flottante et
   * la page Messages en profitent, avec un seul canal partagé.
   */
  const live = useConversationChannel(conversationId, reload, reload);

  useEffect(() => {
    if (!conversationId) {
      setById({});
      return undefined;
    }

    let active = true;
    void (async () => {
      await reload();
      if (!active) return;
    })();

    return () => {
      active = false;
    };
  }, [conversationId, reload]);

  return { byId, error, live, reload };
}
