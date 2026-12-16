"use client";

import ChatMission from "../delivery/ChatMission";
import { useEffect, useMemo, useRef, useState } from "react";

import ChatSafetyPanel from "./ChatSafetyPanel";
import ChatBackground from "./ChatBackground";
import Link from "next/link";

import ChatMessageBubble from "./ChatMessageBubble";
import ChatMessageMenu from "./ChatMessageMenu";
import ChatHistoryBanner from "./ChatHistoryBanner";
import ChatAudioRecorder from "./ChatAudioRecorder";
import ChatMediaComposer from "./ChatMediaComposer";
import ChatAvatar from "./ChatAvatar";
import ChatImageLightbox from "./ChatImageLightbox";
import ChatSuggestions from "./ChatSuggestions";
import ChatAiRobot from "./ChatAiRobot";
import InvoiceComposer from "./InvoiceComposer";
import { invoiceAction, sendMediaMessage, syncChatReceipts, uploadChatMedia } from "../../lib/chat/client";
import { readVideoDurationSeconds } from "../../lib/storage/clientUpload";
import { mergeMessages } from "../../lib/chat/validation";
import { replyReferenceFor } from "../../lib/chat/replyPreview";
import { formatPresence } from "../../lib/chat/presence";
import { toDialablePhone } from "../../lib/chat/phoneDial";
import ConversationMenu from "./ConversationMenu";
import {chatThemes,chatThemeStorage,themeFor} from "../../lib/chat/themes";
import { joinConversationPresence } from "../../lib/chat/presenceChannel";
import { playChatSound } from "../../lib/chat/sounds";
import {
  useChatThread,
  useConversationInvoices,
  useConversationList,
} from "../../lib/chat/useChat";

/**
 * IBXpress – Espace de messagerie (acheteur ↔ vendeur), réutilisable.
 *
 * Trois zones sur ordinateur : les fils à gauche, la conversation au centre, les
 * informations (interlocuteur, produit, commande) à droite. Sur téléphone, une
 * seule zone à la fois — la liste, puis le fil avec un bouton retour.
 *
 * Le MÊME composant sert aux deux côtés :
 *   * l'acheteur, depuis la page `/messages` ;
 *   * le vendeur, depuis l'onglet « Messages » de son tableau de bord.
 * Rien n'est dupliqué : une seule interface à corriger, et le serveur décide de
 * ce que chaque côté a le droit de voir (`/api/chat/*`).
 */

/** Horodatage court : heure si aujourd'hui, date sinon. */
function shortStamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();

  return sameDay
    ? date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

/** Séparateur de jour dans le fil. */
function dayLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const same = (a, b) =>
    a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();

  if (same(date, today)) return "Aujourd'hui";
  if (same(date, yesterday)) return "Hier";
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function ChatWorkspace({
  currentUserId,
  initialConversationId = null,
  heightClass = "h-[calc(100dvh-12rem)] lg:h-[calc(100dvh-10.5rem)]",
  emptyListHint = "Aucune conversation. Contactez un vendeur depuis une fiche produit.",
}) {
  const [search, setSearch] = useState("");
  /** Règles de sécurité (bouton du header). */
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [activeId, setActiveId] = useState(initialConversationId ?? null);
  const [text, setText] = useState("");
  const [optionsOpen,setOptionsOpen]=useState(false);
  const [themeKey,setThemeKey]=useState("orange");
  const [preview,setPreview]=useState(null);
  const [filterMode,setFilterMode]=useState("");
  const [threadQuery,setThreadQuery]=useState("");
  const theme=chatThemes[preview??themeKey];
  useEffect(()=>{
    setOptionsOpen(false);setPreview(null);setFilterMode("");setThreadQuery("");
    if (currentUserId && activeId) {
      try {
        const draftKey = "ibx-chat-draft:" + currentUserId + ":" + activeId;
        const draft = sessionStorage.getItem(draftKey);
        if (draft !== null) { setText(draft); sessionStorage.removeItem(draftKey); }
      } catch { /* Stockage de session indisponible. */ }
    }
    if(!currentUserId){setThemeKey("orange");return;}
    try{setThemeKey(themeFor(localStorage.getItem(chatThemeStorage(currentUserId,activeId)),localStorage.getItem(chatThemeStorage(currentUserId))));}catch{setThemeKey("orange")}
  },[activeId,currentUserId]);
  function applyTheme(global){
    const key=preview??themeKey;
    if(currentUserId)try{
      if(global){
        const prefix=chatThemeStorage(currentUserId).slice(0,-6);
        for(let i=localStorage.length-1;i>=0;i--){const item=localStorage.key(i);if(item?.startsWith(prefix))localStorage.removeItem(item)}
      }
      localStorage.setItem(chatThemeStorage(currentUserId,global?null:activeId),key);
    }catch{}
    setThemeKey(key);setPreview(null);setOptionsOpen(false);
  }


  /**
   * Visionneuse d'image DANS le fil : appuyer sur une photo l'agrandit sur
   * place (zoom, déplacement) au lieu d'ouvrir un nouvel onglet.
   */
  const [lightboxUrl, setLightboxUrl] = useState(null);

  /* Facture en cours de traitement + messages d'erreur des actions. */
  const [invoiceBusyId, setInvoiceBusyId] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const list = useConversationList(Boolean(currentUserId));
  const thread = useChatThread(activeId, currentUserId);
  const invoices = useConversationInvoices(activeId);

  /*
   * « En direct » vient des HOOKS : ce sont eux qui ouvrent l'abonnement temps
   * réel (un seul canal partagé) et qui font ralentir le sondage. L'écran n'a donc
   * plus ni canal ni cadence à gérer — deux écrans ouverts ne créent plus deux
   * abonnements.
   */
  const isLive = thread.live === "live" || list.live === "live";

  const bottomRef = useRef(null);
  const fileRef = useRef(null);
  /** Champs masqués du menu d'ajout : appareil photo et médias. */
  const cameraRef = useRef(null);
  const mediaRef = useRef(null);
  /** Enregistreur vocal + menu d'ajout. */
  const [recordOpen, setRecordOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  /** Composition d'un média : aperçu, recadrage, commentaire AVANT envoi. */
  const [composerFiles, setComposerFiles] = useState(null);
  const [mediaNotice, setMediaNotice] = useState("");
  /** Défilement : savoir si la personne lit le bas du fil ou le début. */
  const scrollRef = useRef(null);
  const lastSeenMessageId = useRef(null);
  const [newMessageHint, setNewMessageHint] = useState(false);

  /* ── Actions sur un message (menu contextuel) ────────────────────────── */
  const [menu, setMenu] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null);
  const [editing, setEditing] = useState(null);
  const [translations, setTranslations] = useState({});

  /** Vrai si le bas du fil est visible (marge de 120 px). */
  function isNearBottom() {
    const element = scrollRef.current;
    if (!element) return true;
    return element.scrollHeight - element.scrollTop - element.clientHeight < 120;
  }

  /** Chargement de l'historique : indicateur + ANCRAGE du défilement. */
  const [loadingOlder, setLoadingOlder] = useState(false);

  /**
   * Charge le jour précédent en gardant les yeux au même endroit.
   *
   * Les messages anciens s'ajoutent AU-DESSUS de la liste. Sans recalage, le
   * navigateur conserve le même `scrollTop` : la vue saute brutalement et la
   * personne se retrouve au milieu de l'historique — d'où l'impression que « les
   * anciens messages remplacent les nouveaux ». On rend donc au défilement le
   * décalage exact de hauteur ajoutée.
   */
  async function loadOlderAnchored() {
    const element = scrollRef.current;
    const before = element ? { height: element.scrollHeight, top: element.scrollTop } : null;

    setLoadingOlder(true);
    try {
      await thread.loadOlder();
    } finally {
      setLoadingOlder(false);
    }

    if (element && before) {
      requestAnimationFrame(() => {
        element.scrollTop = element.scrollHeight - before.height + before.top;
      });
    }
  }

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (needle.length === 0) return list.conversations;
    return list.conversations.filter((conversation) =>
      [conversation.counterpartName, conversation.productName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [list.conversations, search]);

  const active = list.conversations.find((conversation) => conversation.id === activeId) ?? null;

  /**
   * Garde-fou d'affichage : jamais deux fois la même clé, même si une source
   * (envoi local, temps réel, rafraîchissement) renvoyait deux fois le même
   * message. Le filtre en amont existe déjà ; celui-ci protège le rendu.
   */
  const visibleMessages = useMemo(() => mergeMessages([], thread.messages), [thread.messages]);
  const [receipts, setReceipts] = useState({});
  const syncReceiptsRef = useRef(null);
  useEffect(() => {
    if (!activeId || !visibleMessages.length) return;
    const recent = visibleMessages.filter((message) => message.conversationId === activeId && message.senderId).slice(-50);
    const incoming = recent.filter((message) => message.senderId !== currentUserId && !message.readAt);
    const check = recent.filter((message) => message.senderId === currentUserId && !message.readAt).map((message) => message.id);
    const delivered = incoming.filter((message) => !message.deliveredAt).map((message) => message.id);
    let unread = incoming.map((message) => message.id);
    let pendingDelivery = delivered;
    let pendingChecks = check;
    let running = false;
    let active = true;
    let scrollTimer;
    let lastChecked = 0;
    async function sync() {
      if (document.hidden || running || (!pendingDelivery.length && !unread.length && !pendingChecks.length)) return;
      const viewport = scrollRef.current?.getBoundingClientRect();
      const read = viewport && !composerOpen ? unread.filter((id) => {
        const box = scrollRef.current?.querySelector(`[data-chat-message="${id}"]`)?.getBoundingClientRect();
        if (!box) return false;
        const overlap = Math.min(box.bottom, viewport.bottom) - Math.max(box.top, viewport.top);
        return overlap >= Math.min(box.height, viewport.height) / 2;
      }) : [];
      const check = Date.now() - lastChecked >= 8000 ? pendingChecks : [];
      if (!pendingDelivery.length && !read.length && !check.length) return;
      if (check.length) lastChecked = Date.now();
      running = true;
      try {
        const result = await syncChatReceipts(activeId, { delivered: pendingDelivery, read, check });
        if (!active || !result.ok || !result.data) return;
        pendingDelivery = [];
        unread = unread.filter((id) => !read.includes(id));
        pendingChecks = pendingChecks.filter((id) => !result.data.receipts[id]?.readAt);
        if (Object.keys(result.data.receipts).length) setReceipts((current) => ({ ...current, ...result.data.receipts }));
      } catch {
        /* Le prochain passage réessaie. */
      } finally {
        running = false;
      }
    }
    syncReceiptsRef.current = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(sync, 350);
    };
    syncReceiptsRef.current();
    const timer = setInterval(sync, 8000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      clearInterval(timer);
      clearTimeout(scrollTimer);
      syncReceiptsRef.current = null;
      document.removeEventListener("visibilitychange", sync);
    };
  }, [activeId, composerOpen, currentUserId, visibleMessages]);

  /* Sélection par défaut : le premier fil sur ordinateur large. */
  useEffect(() => {
    if (activeId || list.conversations.length === 0) return;
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      setActiveId(list.conversations[0].id);
    }
  }, [activeId, list.conversations]);

  /* Le fil sélectionné est lu : la liste doit perdre son compteur. */
  useEffect(() => {
    if (activeId) void list.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  /**
   * DÉFILEMENT INTELLIGENT + SON DE RÉCEPTION.
   *
   * - premier chargement : on se place en bas, sans bruit ;
   * - nouveau message et bas du fil visible : défilement + son ;
   * - nouveau message alors que la personne lit plus haut : AUCUN défilement
   *   forcé, un repère « Nouveau message » apparaît, et le son prévient.
   */
  useEffect(() => {
    const last = thread.messages[thread.messages.length - 1] ?? null;
    if (!last) return;
    if (lastSeenMessageId.current === last.id) return;

    const firstLoad = lastSeenMessageId.current === null;
    lastSeenMessageId.current = last.id;

    if (firstLoad) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }

    if (isNearBottom()) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      setNewMessageHint(false);
      if (last.senderId !== currentUserId) playChatSound("receive");
      return;
    }

    if (last.senderId !== currentUserId) {
      setNewMessageHint(true);
      playChatSound("receive");
    }
  }, [thread.messages, currentUserId]);

  /** Le fil change : on repart d'un état propre (pas de repère fantôme). */
  useEffect(() => {
    lastSeenMessageId.current = null;
    setNewMessageHint(false);
  }, [activeId]);

  /**
   * Chaque nouveau message peut accompagner un changement d'état de facture
   * (annonce de paiement, confirmation, annulation) : on relit donc les factures.
   *
   * Quand le canal TEMPS RÉEL est en direct, `useConversationInvoices` s'en charge
   * déjà (et sans délai) : le doublon est évité. Ce contrôle sert donc uniquement
   * au mode dégradé (Realtime indisponible) — la correction reste garantie.
   */
  useEffect(() => {
    if (!activeId || thread.messages.length === 0) return;
    if (thread.live === "live") return;
    void invoices.reload();
  }, [activeId, thread.messages.length, thread.live, invoices.reload]);

  async function handleSend(event) {
    event.preventDefault();

    /* MODIFICATION : on enregistre par PATCH, sans créer de nouveau message. */
    if (editing) {
      const ok = await thread.editMessageText(editing.id, text);
      if (ok) {
        setEditing(null);
        setText("");
        playChatSound("send");
      }
      return;
    }

    const sent = await thread.send(
      text,
      replyTarget ? replyReferenceFor(replyTarget, replyTarget.senderId === currentUserId ? "Vous" : (active?.counterpartName ?? null)) : null,
    );

    if (sent) {
      setText("");
      setReplyTarget(null);
      /* Son d'envoi : discret, joué après confirmation du serveur. */
      playChatSound("send");
      void list.reload();
    }
  }

  /** Suppression : confirmation explicite, puis remplacement par « supprimé ». */
  async function deleteFromMenu(message) {
    if (typeof window !== "undefined" && !window.confirm("Supprimer ce message ?")) return;
    await thread.deleteMessageById(message.id);
  }

  /**
   * ENVOI D'UN VOCAL enregistré dans le navigateur.
   * Le fichier monte DIRECTEMENT vers R2 (autorisation signée), puis le message
   * `audio` est créé avec sa durée. Une erreur est REMONTÉE (la barre l'affiche).
   */
  async function sendRecordedAudio(file, durationSeconds, waveform) {
    const id = activeId;
    if (!id) throw new Error("Choisissez une conversation.");

    const uploaded = await uploadChatMedia(id, file);
    if (!uploaded.ok || !uploaded.attachment) {
      throw new Error(uploaded.reason ?? "Envoi du vocal impossible.");
    }

    const sent = await sendMediaMessage(id, {
      kind: "audio",
      attachment: { ...uploaded.attachment, waveform },
      durationSeconds: Math.max(1, Math.round(durationSeconds)),
    });

    if (!sent.ok) throw new Error(sent.error ?? "Message vocal refusé.");
    await thread.refresh();
    void list.reload();
  }

  /**
   * ENVOI D'UN EXTRAIT VIDÉO choisi dans la galerie.
   * Contrôles AVANT envoi : 60 s et 25 Mo (mêmes limites que le serveur).
   */
  async function sendRecordedVideo(file, caption = "") {
    const id = activeId;
    if (!id) return;

    if (file.size > 25 * 1024 * 1024) {
      setMediaNotice("Extrait vidéo trop lourd : 25 Mo maximum.");
      return;
    }

    const duration = await readVideoDurationSeconds(file);
    if (duration !== null && duration > 60) {
      setMediaNotice("Extrait vidéo trop long : 60 secondes maximum.");
      return;
    }

    setMediaNotice("");
    const uploaded = await uploadChatMedia(id, file);
    if (!uploaded.ok || !uploaded.attachment) {
      setMediaNotice(uploaded.reason ?? "Envoi de la vidéo impossible.");
      return;
    }

    const sent = await sendMediaMessage(id, {
      kind: "video",
      attachment: uploaded.attachment,
      durationSeconds: duration === null ? null : Math.round(duration),
      body: caption.trim().length > 0 ? caption.trim() : null,
    });

    if (!sent.ok) {
      setMediaNotice(sent.error ?? "Vidéo refusée.");
      return;
    }
    await thread.refresh();
    void list.reload();
  }

  /** Envoie une action de facture, puis relit l'état réel depuis le serveur. */
  async function runInvoiceAction(invoiceId, action) {
    setInvoiceBusyId(invoiceId);
    setInvoiceNotice("");

    const result = await action();
    setInvoiceBusyId(null);

    if (!result.ok) {
      setInvoiceNotice(result.error ?? "Action impossible sur cette facture.");
      return;
    }

    await invoices.reload();
    void thread.refresh();
    void list.reload();
  }

  function handleDeclare(invoiceId, options) {
    void runInvoiceAction(invoiceId, () => invoiceAction(invoiceId, "wallet", options));
  }

  function handleConfirm(invoiceId) {
    void runInvoiceAction(invoiceId, () => invoiceAction(invoiceId, "confirm"));
  }

  function handleCancel(invoiceId) {
    void runInvoiceAction(invoiceId, () => invoiceAction(invoiceId, "cancel"));
  }

  function handleInvoiceSent() {
    setComposerOpen(false);
    setInvoiceNotice("");
    void invoices.reload();
    void thread.refresh();
    void list.reload();
  }

  const viewerSide = active?.side === "seller" ? "seller" : "buyer";
  /** Présence RÉELLE (Realtime) de l'interlocuteur dans ce fil. */
  const [counterpartOnline, setCounterpartOnline] = useState(false);
  const [activity, setActivity] = useState(null);
  const presenceRef = useRef(null);
  const otherUserId = active?.counterpartUserId;
  useEffect(() => {
    if (!activeId || !currentUserId || !otherUserId) return;
    function connect() {
      presenceRef.current?.close();
      presenceRef.current = document.hidden ? null : joinConversationPresence(activeId, currentUserId, otherUserId, (online, kind) => {
        setCounterpartOnline(online);
        setActivity(kind);
      });
      if (document.hidden) setActivity(null);
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    return () => {
      document.removeEventListener("visibilitychange", connect);
      presenceRef.current?.close();
      presenceRef.current = null;
    };
  }, [activeId, currentUserId, otherUserId]);

  useEffect(() => {
    const kind = recordOpen ? "recording" : text.trim() ? "typing" : null;
    presenceRef.current?.activity(kind);
    if (kind !== "recording") return;
    const timer = setInterval(() => presenceRef.current?.activity("recording"), 2500);
    return () => clearInterval(timer);
  }, [activeId, recordOpen, text]);

  /** « En ligne » (présence réelle) ou sa dernière activité connue. */
  const presence = counterpartOnline
    ? { online: true, label: "En ligne" }
    : formatPresence(active?.counterpartLastReadAt ?? null);
  const suggestionContext = {
    side: viewerSide,
    productName: active?.productName ?? null,
    hasMessages: thread.messages.length > 0,
    hasInvoice: Object.keys(invoices.byId).length > 0,
    hasOrder: Boolean(active?.orderId),
  };

  return (
    <div style={{"--chat-sent":theme.sent,"--chat-ink":theme.ink,"--chat-surface":theme.surface,"--chat-border":theme.border}} className={`relative grid grid-cols-1 lg:grid-cols-[320px_1fr_280px] gap-3 ${heightClass}`}>
      {/* ── Liste des conversations ── */}
      <aside
        className={`bg-white rounded-2xl border border-gray-100 flex-col overflow-hidden ${
          activeId ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="p-3 border-b border-gray-100">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher une conversation…"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          {list.error && (
            <p className="m-3 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              {list.error}
            </p>
          )}

          {list.loading && <p className="text-xs text-gray-400 p-4">Chargement…</p>}

          {!list.loading && filtered.length === 0 && (
            <div className="p-6 text-center text-gray-400">
              <span className="material-icons text-3xl" aria-hidden="true">
                chat_bubble_outline
              </span>
              <p className="text-xs mt-2">
                {list.conversations.length === 0 ? emptyListHint : "Aucun résultat pour cette recherche."}
              </p>
            </div>
          )}

          {filtered.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              onClick={() => setActiveId(conversation.id)}
              className={`w-full text-left px-3 py-3 border-b border-gray-50 transition-colors ${
                conversation.id === activeId ? "bg-orange-50" : "hover:bg-gray-50"
              }`}
            >
              <div className="flex items-center gap-2">
                <ChatAvatar
                  url={conversation.counterpartAvatarUrl ?? null}
                  name={conversation.counterpartName}
                  kind={conversation.side === "buyer" ? "shop" : "client"}
                  size={30}
                />
                <p className="flex-1 min-w-0 text-sm font-bold text-gray-800 truncate">
                  {conversation.counterpartName}
                </p>
                <span className="text-[10px] text-gray-400 shrink-0">
                  {shortStamp(conversation.lastMessageAt)}
                </span>
              </div>

              {conversation.productName && (
                <p className="text-[11px] text-gray-500 truncate mt-0.5 flex items-center gap-1">
                  <span className="material-icons" style={{ fontSize: "13px" }} aria-hidden="true">
                    inventory_2
                  </span>
                  {conversation.productName}
                </p>
              )}

              <div className="flex items-center gap-2 mt-0.5">
                <p className="flex-1 min-w-0 text-xs text-gray-500 truncate">
                  {conversation.lastMessage
                    ? `${conversation.lastMessage.mine ? "Vous : " : ""}${conversation.lastMessage.body ?? ""}`
                    : "Nouvelle conversation"}
                </p>
                {conversation.unreadCount > 0 && (
                  <span className="shrink-0 min-w-5 h-5 px-1.5 bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                    {conversation.unreadCount}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* ── Conversation ── */}
      <section
        className={`bg-white rounded-2xl border border-gray-100 flex-col overflow-hidden ${
          activeId ? "flex" : "hidden lg:flex"
        }`}
      >
        {!activeId && (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-8">
            <span className="material-icons text-4xl" aria-hidden="true">
              forum
            </span>
            <p className="text-sm mt-2">Choisissez une conversation.</p>
          </div>
        )}

        {activeId && (
          <>
            <div className="flex items-center gap-2 px-3 py-2.5 bg-[var(--chat-sent)] text-white">
              <button
                type="button"
                onClick={() => setActiveId(null)}
                className="lg:hidden p-1.5 rounded-lg hover:bg-white/15 text-white"
                aria-label="Retour aux conversations"
              >
                <span className="material-icons text-xl" aria-hidden="true">
                  arrow_back
                </span>
              </button>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {/* Logo de la boutique : un clic ouvre sa fiche (produits, lieu,
                    description, note, contact). Côté vendeur : aucune action. */}
                <button
                  type="button"
                  disabled={viewerSide !== "buyer" || !active?.sellerId}
                  onClick={() => {
                    if (active?.sellerId) {
                      try { sessionStorage.setItem("ibx-chat-draft:" + currentUserId + ":" + activeId, text); }
                      catch { /* Stockage de session indisponible. */ }
                      const returnUrl = new URL(window.location.href);
                      returnUrl.searchParams.set("c", activeId);
                      window.history.replaceState(window.history.state, "", returnUrl);
                      window.location.assign(`/boutique/${active.sellerId}`);
                    }
                  }}
                  className="shrink-0 rounded-full disabled:cursor-default"
                  aria-label="Informations sur la boutique"
                  title="Informations sur la boutique"
                >
                  <ChatAvatar
                    url={active?.counterpartAvatarUrl ?? null}
                    name={active?.counterpartName}
                    kind={active?.side === "buyer" ? "shop" : "client"}
                    size={38}
                  />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-white truncate">
                    {active?.counterpartName ?? "Conversation"}
                  </p>
                  <p className="text-[11px] text-white/85 truncate flex items-center gap-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${presence.online ? "bg-green-300" : "bg-white/50"}`}
                      aria-hidden="true"
                    />
                    {activity ? (activity === "typing" ? "Écrit" : "Enregistre un vocal") : presence.label}
                    {activity && <span className="ml-0.5 inline-flex" aria-hidden="true">{[0, 180, 360].map((delay) => <span key={delay} className="motion-safe:animate-pulse" style={{ animationDelay: delay + "ms" }}>.</span>)}</span>}
                    {active?.productName ? ` · À propos : ${active.productName}` : ""}
                  </p>
                </div>
              </div>

              {/*
                Le badge technique « En direct » est REMPLACÉ par la présence
                réelle de l'interlocuteur (demande produit) : l'utilisateur veut
                savoir si la personne est là, pas si un canal est ouvert.
              */}
              <span className="hidden sm:flex items-center gap-1 text-[10px] font-semibold text-white/80 shrink-0">
                <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-green-300" : "bg-white/40"}`} aria-hidden="true" />
                {isLive ? "Temps réel" : "Actualisation"}
              </span>

              {/* BOUTON BOUTIQUE en haut à droite : icône « market » (SVG
                  Material) — l'icône d'information a été retirée (demande
                  produit). Ouvre la fiche de la boutique. */}
              {viewerSide === "buyer" && active?.sellerId && (
                <button
                  type="button"
                  onClick={() => window.open(`/boutique/${active.sellerId}`, "_blank", "noopener")}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
                  aria-label="Informations sur la boutique"
                  title="Informations sur la boutique"
                >
                  <span className="material-icons text-xl" aria-hidden="true">
                    storefront
                  </span>
                </button>
              )}

              {/* BOUTON SÉCURITÉ : règles IBXpress accessibles à tout moment,
                  à côté de l'appel et de la boutique. */}
              <button
                type="button"
                onClick={() => setSafetyOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
                aria-label="Règles de sécurité IBXpress"
                title="Règles de sécurité IBXpress"
              >
                <span className="material-icons text-xl" aria-hidden="true">
                  verified_user
                </span>
              </button>
              <button type="button" aria-label="Options de conversation" className="h-8 w-8 rounded-full bg-white/20 text-white" onClick={()=>{setOptionsOpen(!optionsOpen);setPreview(null)}}>⋮</button>
              {optionsOpen&&<ConversationMenu theme={themeKey} preview={preview} onPreview={setPreview} onApply={applyTheme} onClose={()=>{setOptionsOpen(false);setPreview(null)}} onMode={mode=>{setFilterMode(mode);setOptionsOpen(false)}} shop={viewerSide==="buyer"&&active?.sellerId?"/boutique/"+active.sellerId:null} contact={active?.counterpartName} onSafety={()=>{setOptionsOpen(false);setSafetyOpen(true)}}/>}
            </div>

            <div
              ref={scrollRef}
              onScroll={() => {
                if (newMessageHint && isNearBottom()) setNewMessageHint(false);
              }}
              className="relative flex-1 overflow-y-auto px-4 py-4 space-y-3"
            >
              {/* FOND DE CONVERSATION : motif discret derrière les bulles. */}
              <ChatBackground theme={theme} />
              {filterMode&&<div className="relative z-10 flex gap-2 bg-white p-2"><button type="button" onClick={()=>{setFilterMode("");setThreadQuery("")}} aria-label="Fermer le filtre">✕</button>{filterMode==="search"?<input className="w-full rounded-lg border p-1.5 text-sm" value={threadQuery} onChange={event=>setThreadQuery(event.target.value)} placeholder="Rechercher dans les messages chargés"/>:<strong className="text-sm">{filterMode==="media"?"Médias et documents chargés":"Produits et factures chargés"}</strong>}</div>}
              {/* RÈGLES DE SÉCURITÉ + rappel du premier contact (une fois). */}
              <ChatSafetyPanel open={safetyOpen} variant="rules" onClose={() => setSafetyOpen(false)} />
              {viewerSide === "buyer" && active?.sellerId ? (
                <ChatSafetyPanel variant="notice" sellerId={active.sellerId} />
              ) : null}
              {activeId===initialConversationId && active?.sellerId && <ChatMission key={activeId+active.sellerId} sellerId={active.sellerId}/>}
              <ChatHistoryBanner key={activeId} conversationId={activeId} canOpenOrder={viewerSide === "buyer"} />
              {thread.loading && <p className="text-xs text-gray-400">Chargement…</p>}
              {thread.error && (
                <div className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                  {thread.error}
                </div>
              )}
              {/* Historique : chargé UNIQUEMENT sur action de la personne. */}
              {thread.hasOlder && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => void loadOlderAnchored()}
                    disabled={loadingOlder}
                    className="text-[11px] font-semibold text-orange-600 bg-white border border-gray-100 rounded-full px-3 py-1.5 disabled:opacity-60"
                  >
                    {loadingOlder ? "Chargement…" : "Afficher les anciens messages"}
                  </button>
                </div>
              )}

              {!thread.loading && thread.messages.length === 0 && (
                <p className="text-center text-xs text-gray-400 py-8">
                  Aucun message pour l&apos;instant. Écrivez le premier.
                </p>
              )}

              {visibleMessages.filter(message=>filterMode==="search"?String(message.body??"").toLowerCase().includes(threadQuery.trim().toLowerCase()):filterMode==="media"?Boolean(message.metadata?.attachments?.length)||["image","audio","video"].includes(message.type):filterMode==="commerce"?Boolean(message.metadata?.productCard||message.metadata?.invoice)||message.type==="invoice":true).map((message, index) => {
                const previous = index > 0 ? visibleMessages[index - 1] : null;
                const newDay =
                  !previous ||
                  new Date(previous.createdAt).toDateString() !==
                    new Date(message.createdAt).toDateString();

                return (
                  <div key={message.id} data-chat-message={message.id} className="space-y-3">
                    {newDay && (
                      <p className="text-center text-[10px] font-semibold text-gray-400 uppercase">
                        {dayLabel(message.createdAt)}
                      </p>
                    )}
                    <ChatMessageBubble
                      message={message}
                      mine={message.senderId === currentUserId}
                      read={Boolean(message.readAt || receipts[message.id]?.readAt)}
                      delivered={Boolean(message.deliveredAt || receipts[message.id]?.deliveredAt)}
                      onOpenImage={(url) => setLightboxUrl(url)}
                      /* Glisser pour répondre : geste de messagerie, à la souris. */
                      onSwipeReply={(target) => setReplyTarget(target)}
                      /* Photo de l'auteur : visible à gauche des vocaux reçus. */
                      authorAvatarUrl={active?.counterpartAvatarUrl ?? null}
                      authorName={active?.counterpartName ?? null}
                      translatedText={translations[message.id] ?? null}
                      onContextMenu={(event, target) =>
                        setMenu({
                          message: target,
                          x: event.clientX,
                          y: event.clientY,
                          readByCounterpart: Boolean(target.readAt || receipts[target.id]?.readAt),
                        })
                      }
                      side={viewerSide}
                      invoicesById={invoices.byId}
                      busyInvoiceId={invoiceBusyId}
                      onDeclare={handleDeclare}
                      onConfirm={handleConfirm}
                      onCancel={handleCancel}
                    />
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Repère « nouveau message » : la personne lit plus haut, on ne la
                déplace pas de force — on l'invite à descendre. */}
            {newMessageHint && (
              <button
                type="button"
                onClick={() => {
                  bottomRef.current?.scrollIntoView({ behavior: "smooth" });
                  setNewMessageHint(false);
                }}
                className="mx-auto -mt-9 mb-1 relative z-10 flex items-center gap-1 rounded-full bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg"
              >
                <span className="material-icons text-sm" aria-hidden="true">
                  arrow_downward
                </span>
                Nouveau message
              </button>
            )}

            {thread.pending.length > 0 && (
              <div className="flex gap-2 px-3 py-2 border-t border-gray-100 overflow-x-auto">
                {thread.pending.map((item, index) => (
                  <div key={item.previewUrl} className="relative shrink-0">
                    {item.file.type === "application/pdf" ? (
                      /* PDF : pas d'aperçu visuel possible — carte nommée. */
                      <div className="w-28 h-16 rounded-lg border border-gray-200 bg-white flex flex-col items-center justify-center px-1">
                        <span className="material-icons text-red-500" aria-hidden="true">
                          picture_as_pdf
                        </span>
                        <span className="text-[9px] text-gray-600 truncate w-full text-center">
                          {item.file.name}
                        </span>
                      </div>
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="w-16 h-16 object-cover rounded-lg border border-gray-200"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => thread.removePending(index)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-gray-900/80 text-white rounded-full flex items-center justify-center"
                      aria-label={`Retirer ${item.file.name}`}
                    >
                      <span className="material-icons" style={{ fontSize: "13px" }} aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {invoiceNotice.length > 0 && (
              <p className="mx-3 mb-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                {invoiceNotice}
              </p>
            )}

            <ChatSuggestions
              context={suggestionContext}
              onPick={(value) => setText(value)}
              disabled={thread.sending}
            />

            {viewerSide === "seller" && (
              <div hidden={!composerOpen} role="dialog" aria-modal={composerOpen || undefined} aria-label="Nouvelle facture"
                className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/45 p-2 sm:p-8"
                onKeyDown={(event) => { if (event.key === "Escape") setComposerOpen(false); }}>
              <div className="mx-auto mt-[5dvh] max-h-[90dvh] max-w-2xl overflow-y-auto rounded-2xl bg-white p-2 shadow-lg">
              <p className="px-4 pt-3 text-xs font-semibold text-slate-600">{active?.counterpartName}</p>
              <InvoiceComposer key={activeId}
                conversationId={activeId}
                onSent={handleInvoiceSent}
                onClose={() => setComposerOpen(false)}
              />
              </div>
              </div>
            )}

            <ChatAiRobot
              text={text}
              onDraft={(value) => setText(value)}
              disabled={thread.sending}
            />

            {/* Réponse / modification en cours : bandeau au-dessus du champ. */}
            {(replyTarget || editing) && (
              <div className="mx-3 mb-1 flex items-center gap-2 rounded-lg border-l-2 border-orange-500 bg-orange-50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold text-orange-700">
                    {editing
                      ? "Modification du message"
                      : `Réponse à ${replyTarget?.senderId === currentUserId ? "vous" : (active?.counterpartName ?? "ce message")}`}
                  </p>
                  <p className="truncate text-[11px] text-gray-600">
                    {editing
                      ? String(editing.body ?? "").replace(/\s+/g, " ")
                      : replyTarget
                        ? replyReferenceFor(replyTarget, null).preview
                        : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (editing) {
                      setEditing(null);
                      setText("");
                    } else {
                      setReplyTarget(null);
                    }
                  }}
                  className="text-gray-400 hover:text-red-500"
                  aria-label="Annuler"
                >
                  <span className="material-icons text-base" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            )}

            {/* Message d'erreur d'un média (vidéo refusée, taille, etc.). */}
            {mediaNotice && (
              <p className="mx-3 mb-1 rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-600" role="alert">
                {mediaNotice}
              </p>
            )}

            {/* ENREGISTREMENT VOCAL : prend la place de la zone de saisie. */}
            <ChatAudioRecorder
              visible={recordOpen}
              onClose={() => setRecordOpen(false)}
              onSend={(file, duration) => sendRecordedAudio(file, duration)}
            />

            <form
              onSubmit={handleSend}
              className={`${recordOpen ? "hidden" : "flex"} items-center gap-2 px-3 py-3 border-t border-gray-100`}
            >
              {/* UN SEUL bouton d'ajout : photo, image/vidéo, fichier. */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAttachOpen((open) => !open)}
                  disabled={thread.sending || thread.pending.length >= 4}
                  className="p-2.5 text-gray-500 hover:text-orange-500 transition-colors disabled:opacity-40"
                  aria-label="Ajouter une pièce jointe"
                  title="Ajouter une pièce jointe"
                >
                  <span className="material-icons text-xl" aria-hidden="true">
                    add_circle_outline
                  </span>
                </button>

                {attachOpen && (
                  <div className="absolute bottom-12 left-0 z-20 w-56 rounded-xl border border-gray-100 bg-white py-1 shadow-xl">
                    {[
                      { key: "camera", icon: "photo_camera", label: "Prendre une photo", input: cameraRef },
                      { key: "media", icon: "perm_media", label: "Image ou vidéo", input: mediaRef },
                      { key: "pdf", icon: "attach_file", label: "Fichier PDF", input: fileRef },
                    ].map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setAttachOpen(false);
                          item.input.current?.click();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        <span className="material-icons text-base" aria-hidden="true">
                          {item.icon}
                        </span>
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Champs masqués : appareil photo, médias, PDF. */}
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(event) => {
                  const [file] = event.target.files ?? [];
                  if (file) setComposerFiles([file]);
                  event.target.value = "";
                }}
                className="hidden"
              />
              <input
                ref={mediaRef}
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";
                  /* Aperçu + recadrage + commentaire AVANT envoi (demande produit). */
                  if (files.length > 0) setComposerFiles(files);
                }}
                className="hidden"
              />
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                multiple
                onChange={(event) => thread.addFiles([...(event.target.files ?? [])])}
                className="hidden"
              />

              {/* Facture : réservée au vendeur du fil. */}
              {viewerSide === "seller" && (
                <button
                  type="button"
                  onClick={() => setComposerOpen((open) => !open)}
                  className={`p-2.5 transition-colors ${
                    composerOpen ? "text-orange-500" : "text-gray-500 hover:text-orange-500"
                  }`}
                  aria-label="Envoyer une facture"
                  title="Envoyer une facture au client"
                >
                  <span className="material-icons text-xl" aria-hidden="true">
                    receipt_long
                  </span>
                </button>
              )}
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Écrire un message…"
                className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                maxLength={4000}
              />

              {/* MICRO : enregistre un vocal (120 s max), écoutable avant envoi. */}
              <button
                type="button"
                onClick={() => setRecordOpen(true)}
                disabled={thread.sending}
                className="p-2.5 text-gray-500 hover:text-orange-500 transition-colors disabled:opacity-40"
                aria-label="Enregistrer un message vocal"
                title="Enregistrer un message vocal"
              >
                <span className="material-icons text-xl" aria-hidden="true">
                  mic
                </span>
              </button>
              <button
                type="submit"
                disabled={(!text.trim() && thread.pending.length === 0) || thread.sending}
                className="p-2.5 bg-[var(--chat-sent)] text-white rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50"
                aria-label="Envoyer"
              >
                <span className="material-icons text-xl" aria-hidden="true">
                  {thread.sending ? "hourglass_empty" : "send"}
                </span>
              </button>
            </form>
          </>
        )}
      </section>

      {/* ── Informations ── */}
      <aside className={`bg-white rounded-2xl border border-gray-100 p-4 ${active ? "block" : "hidden lg:block"}`}>
        {active ? (
          <div className="space-y-3">
            <p className="text-xs font-bold text-gray-500 uppercase">Conversation</p>

            <div className="flex items-center gap-2">
              <ChatAvatar
                url={active.counterpartAvatarUrl ?? null}
                name={active.counterpartName}
                kind={active.side === "buyer" ? "shop" : "client"}
                size={40}
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900 truncate">{active.counterpartName}</p>
                <p className="text-[11px] text-gray-500">
                  {active.side === "buyer" ? "Vendeur" : "Client"}
                </p>
              </div>
            </div>

            {/*
              APPEL DIRECT : le numéro de l'interlocuteur AVEC son indicatif.
              Aucun numéro n'est inventé : sans téléphone enregistré, on le dit.
            */}
            {(() => {
              const target = toDialablePhone(
                active.counterpartPhone,
                active.counterpartCountry,
              );
              if (!target) {
                return (
                  <p className="text-[11px] text-gray-400">
                    Aucun numéro renseigné pour cette personne.
                  </p>
                );
              }
              return (
                <a
                  href={`tel:${target.dialable}`}
                  className="flex items-center gap-2 rounded-xl border border-green-100 bg-green-50 px-3 py-2 text-xs font-bold text-green-700 hover:bg-green-100 transition-colors"
                >
                  <span className="material-icons text-base" aria-hidden="true">
                    call
                  </span>
                  Appeler {target.display}
                </a>
              );
            })()}

            {active.productId && (
              <Link
                href={`/marketplace/product/${active.productId}`}
                className="flex items-center gap-2 border border-gray-100 rounded-xl p-2 hover:border-orange-200 transition-colors"
              >
                {active.productImageUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={active.productImageUrl}
                    alt={active.productName ?? "Produit"}
                    className="w-12 h-12 rounded-lg object-cover"
                  />
                ) : (
                  <span className="w-12 h-12 rounded-lg bg-gray-100 flex items-center justify-center">
                    <span className="material-icons text-gray-400" aria-hidden="true">
                      inventory_2
                    </span>
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-gray-800 truncate">
                    {active.productName ?? "Produit"}
                  </span>
                  <span className="block text-[11px] text-orange-600 font-semibold">Voir la fiche</span>
                </span>
              </Link>
            )}

            {active.orderId && (
              <Link
                href={`/orders/${active.orderId}`}
                className="flex items-center gap-2 text-xs font-semibold text-gray-700 hover:text-orange-600"
              >
                <span className="material-icons text-base" aria-hidden="true">
                  local_shipping
                </span>
                Commande liée
              </Link>
            )}

            <p className="text-[11px] text-gray-400">
              Les factures et le paiement arriveront dans une prochaine version.
            </p>
          </div>
        ) : (
          <p className="text-xs text-gray-400">
            Sélectionnez une conversation pour voir le produit concerné.
          </p>
        )}
      </aside>

      {/* Visionneuse d'image : s'ouvre PAR-DESSUS le fil, sans changer de page. */}
      <ChatImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />

      {/* Aperçu AVANT ENVOI : recadrage + commentaire pour une photo/vidéo. */}
      <ChatMediaComposer
        open={Boolean(composerFiles)}
        files={composerFiles ?? []}
        onCancel={() => setComposerFiles(null)}
        onConfirm={({ files: prepared, caption }) => {
          const images = prepared.filter((file) => !file.type.startsWith("video/"));
          const videos = prepared.filter((file) => file.type.startsWith("video/"));
          setComposerFiles(null);

          void (async () => {
            if (images.length > 0) {
              const sent = await thread.sendFiles(images, caption, replyTarget ? replyReferenceFor(replyTarget, replyTarget.senderId === currentUserId ? "Vous" : (active?.counterpartName ?? null)) : null);
              if (sent) {
                setReplyTarget(null);
                playChatSound("send");
                void list.reload();
              }
              return;
            }

            /* Vidéo : limite 60 s / 25 Mo vérifiée dans le tunnel média. */
            if (videos.length > 0) await sendRecordedVideo(videos[0], caption);
          })();
        }}
      />

      {/* Menu d'actions : clic droit / appui long sur un message. */}
      <ChatMessageMenu
        state={menu}
        currentUserId={currentUserId}
        onClose={() => setMenu(null)}
        onReply={() => setReplyTarget(menu?.message ?? null)}
        onEdit={() => {
          if (!menu?.message) return;
          setEditing(menu.message);
          setText(menu.message.body ?? "");
          setReplyTarget(null);
        }}
        onDelete={() => {
          if (menu?.message) void deleteFromMenu(menu.message);
        }}
        onTranslated={(id, value) => setTranslations((current) => ({ ...current, [id]: value }))}
      />
    </div>
  );
}
