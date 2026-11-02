"use client";

/**
 * IBXpress – Live shopping : la SCÈNE d'un live (plein écran, portrait).
 *
 * Composant unique réutilisé par :
 *   - `/live/[id]` : un live ouvert directement ;
 *   - `/live`      : le fil vertical (on glisse d'un live à l'autre).
 *
 * Mise en page « type TikTok » : vidéo qui remplit un cadre PORTRAIT centré,
 * surimpressions compactes (badges, produit carré + Acheter, chat, commentaire)
 * pour laisser respirer l'image et voir le vendeur.
 *
 * CÔTÉ VENDEUR (propriétaire du live), des commandes apparaissent :
 *   - « Produit » : recherche dans SA boutique pour mettre en avant un article ;
 *   - dans le chat : Épingler / Supprimer / Bloquer.
 *
 * Aucune décision d'autorisation n'est prise ici : le rôle vient du jeton signé
 * par le serveur, et le chat est éphémère (rien n'est écrit en base).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import FeaturedProductBar from "./FeaturedProductBar";
import LiveChat from "./LiveChat";
import LiveFollowButton from "./LiveFollowButton";
import LiveVideo from "./LiveVideo";
import ReportLiveButton from "./ReportLiveButton";
import { useAuth } from "../../lib/AuthContext";
import { startPolling } from "../../lib/client/polling";
import {
  blockLiveViewer,
  featureLiveProduct,
  loadLive,
  loadLiveCoupon,
  loadLiveLikes,
  loadSellerProducts,
  requestLiveToken,
  sendLiveLike,
} from "../../lib/live/client";
import { getLiveGuestId } from "../../lib/live/guest";
import { remainingLabel } from "../../lib/live/countdown";
import { useLiveRoom } from "../../lib/live/useLiveRoom";
import { useScreenWakeLock } from "../../lib/live/useScreenWakeLock";

export default function LiveStage({ liveId, backHref = "/live", backLabel = "Retour aux lives" }) {
  const { user } = useAuth() || {};

  /*
   * L'ÉCRAN RESTE ALLUMÉ pendant le direct : un live se regarde sans toucher
   * l'écran, et sans verrou le téléphone s'éteint au bout de quelques secondes.
   * Le verrou est posé ici (haut du composant) pour rester valable malgré les
   * rendus et n'être relâché qu'en quittant le live.
   */
  useScreenWakeLock(Boolean(liveId));

  const [live, setLive] = useState(null);
  const [product, setProduct] = useState(null);
  /** Annonce mobile du vendeur (texte déplaçable sur la vidéo). */
  const [overlay, setOverlay] = useState(null);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [lowData, setLowData] = useState(false);
  const [pushedMessage, setPushedMessage] = useState(null);
  const [deletedMessageId, setDeletedMessageId] = useState(null);
  const [pushedPinned, setPushedPinned] = useState(null);
  const [shareStatus, setShareStatus] = useState("");
  /** Photo du produit présenté, affichée en grand. */
  const [imageOpen, setImageOpen] = useState(false);
  /** Index de la photo affichée dans la galerie plein écran. */
  const [imageIndex, setImageIndex] = useState(0);
  /** Lecture MANUELLE du clip depuis la galerie (aucune lecture automatique). */
  const [clipInGallery, setClipInGallery] = useState(false);
  /** Tiroir « spectateurs » du vendeur (liste + blocage). */
  const [audienceOpen, setAudienceOpen] = useState(false);
  /** Tableau de tailles ouvert/fermé. */
  const [sizeOpen, setSizeOpen] = useState(false);
  /** Galerie du produit présenté (images + clip) et état du clip. */
  const [media, setMedia] = useState({ images: [], videoUrl: null });
  const [clipClosed, setClipClosed] = useState(false);
  /** Coupon du live : code et remise, copiables par le spectateur (Phase 4). */
  const [coupon, setCoupon] = useState(null);
  const [couponCopied, setCouponCopied] = useState(false);
  /** « J'aime » : total partagé par la salle (compteur serveur). */
  const [likes, setLikes] = useState(0);
  const [liked, setLiked] = useState(false);
  /** Horloge du compte à rebours du coupon (1 s, seulement s'il expire). */
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [tokenAuthRequired, setTokenAuthRequired] = useState(false);

  /* Sélecteur de produit du vendeur. */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const [sellerProducts, setSellerProducts] = useState([]);

  /** Un seul essai de jeton par live : évite de marteler une route en erreur. */
  const tokenRequestedRef = useRef("");

  const refresh = useCallback(async () => {
    if (!liveId) return;
    const result = await loadLive(liveId);
    if (!result.ok) {
      setPageError(result.reason || "Ce live est introuvable.");
      setLoading(false);
      return;
    }
    setLive(result.data.live);
    setProduct(result.data.product);
    setOverlay(result.data.live.overlay ?? null);
    setMedia(result.data.media ?? { images: [], videoUrl: null });
    setPageError("");
    setLoading(false);
  }, [liveId]);

  useEffect(() => {
    setLoading(true);
    // Chargement initial UNIQUE : le temps réel prend ensuite le relais.
    void refresh();
  }, [refresh]);

  /*
   * COUPON DU LIVE (Phase 4) : code + remise, relus côté serveur (jamais calculés
   * ici). Rafraîchi toutes les 30 s : le vendeur peut en créer un en direct, et
   * le compteur d'utilisations restantes doit rester juste.
   */
  useEffect(() => {
    if (!liveId) return;

    let cancelled = false;

    const load = async () => {
      const result = await loadLiveCoupon(liveId);
      if (cancelled) return;
      setCoupon(result.ok ? result.data.coupon : null);
    };

    void load();
    const timer = setInterval(() => void load(), 30000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [liveId]);

  /** Compte à rebours du coupon : une seconde de rafraîchissement, pas plus. */
  useEffect(() => {
    if (!coupon?.expiresAt) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [coupon?.expiresAt]);

  /** Total initial des « j'aime » + mise à jour par le canal LiveKit. */
  useEffect(() => {
    if (!liveId) return;

    let cancelled = false;

    (async () => {
      const result = await loadLiveLikes(liveId);
      if (!cancelled && result.ok) setLikes(Number(result.data.total) || 0);
    })();

    return () => {
      cancelled = true;
    };
  }, [liveId]);

  /** Ajoute un « j'aime » : une seule fois par personne. */
  const sendLike = useCallback(async () => {
    if (!liveId || liked) return;
    setLiked(true);
    const result = await sendLiveLike(liveId, user ? null : getLiveGuestId());
    if (result.ok) {
      setLikes(Number(result.data.total) || 0);
    }
  }, [liveId, user, liked]);

  const copyCoupon = useCallback(async () => {
    if (!coupon?.code) return;
    try {
      await navigator.clipboard.writeText(coupon.code);
      setCouponCopied(true);
      setTimeout(() => setCouponCopied(false), 2000);
    } catch {
      setCouponCopied(false);
    }
  }, [coupon]);

  // Jeton SPECTATEUR : jamais de publication, même pour le vendeur propriétaire.
  useEffect(() => {
    if (!live || live.status !== "live" || tokenInfo) return;
    if (tokenRequestedRef.current === live.id) return;
    tokenRequestedRef.current = live.id;

    let cancelled = false;

    (async () => {
      const result = await requestLiveToken(live.id, "viewer");
      if (cancelled) return;
      if (!result.ok) {
        // 401 = seuil de spectateurs anonymes atteint : on propose de se connecter.
        if (result.status === 401) {
          setTokenAuthRequired(true);
          setPageError("");
          return;
        }
        setPageError(result.reason || "Impossible de rejoindre ce live.");
        return;
      }
      setTokenInfo(result.data);
    })();

    return () => {
      cancelled = true;
    };
  }, [live, tokenInfo]);

  const handleEvent = useCallback(
    (event) => {
      if (event.type === "featured") void refresh();
      else if (event.type === "chat") setPushedMessage(event.message);
      else if (event.type === "chat-deleted") setDeletedMessageId(event.messageId);
      else if (event.type === "pinned") setPushedPinned(event.message ?? null);
      else if (event.type === "overlay") setOverlay(event.overlay ?? null);
      else if (event.type === "like") setLikes(Number(event.total) || 0);
      else if (event.type === "presentation")
        setLive((current) =>
          current
            ? {
                ...current,
                sizeGuide: event.sizeGuide,
                labels: event.labels,
                productImageUrl: event.productImageUrl,
                clipUrl: event.clipUrl,
              }
            : current,
        );
      else if (event.type === "ended") void refresh();
    },
    [refresh],
  );

  const room = useLiveRoom({
    liveId: tokenInfo?.live?.id ?? null,
    token: tokenInfo?.token ?? null,
    url: tokenInfo?.url ?? null,
    role: "viewer",
    identity: tokenInfo?.identity ?? null,
    onEvent: handleEvent,
    // La vidéo REMPLIT le cadre (recadrage centré) au lieu d'être en 16/9.
    videoFit: "cover",
  });

  /*
   * REPLI HTTP — SEULEMENT SI LE CANAL DE DONNÉES ÉCHOUE.
   * Intervalle 8 s (fourchette 5–10 s) ; le reste du temps : zéro appel.
   */
  useEffect(() => {
    if (!room.fallbackPolling) return;
    const handle = startPolling(refresh, { intervalMs: 8000 });
    return () => handle.stop();
  }, [room.fallbackPolling, refresh]);

  // Après une coupure, on resynchronise une fois dès le retour de la connexion.
  useEffect(() => {
    if (room.status === "connected") void refresh();
  }, [room.status, refresh]);

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (navigator.share) {
        await navigator.share({ title: live?.title ?? "Live IBXpress", url });
        setShareStatus("Lien partagé.");
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareStatus("Lien copié.");
    } catch {
      setShareStatus("Copiez le lien de la page pour partager.");
    }
  };

  /** Ouvre la liste des produits DU VENDEUR (chargée une seule fois). */
  const openPicker = async () => {
    setPickerOpen(true);
    setPickerError("");
    if (sellerProducts.length > 0) return;

    setPickerBusy(true);
    const result = await loadSellerProducts();
    setPickerBusy(false);
    if (!result.ok) {
      setPickerError(result.reason || "Impossible de charger vos produits.");
      return;
    }
    setSellerProducts(result.data?.products ?? []);
  };

  /** Met en avant un produit (ou le retire avec `null`). */
  const pickProduct = async (productId) => {
    setPickerBusy(true);
    setPickerError("");
    const result = await featureLiveProduct(liveId, productId);
    setPickerBusy(false);
    if (!result.ok) {
      setPickerError(result.reason || "Produit non publié.");
      return;
    }
    setProduct(result.data?.product ?? null);
    setPickerOpen(false);
  };

  const filteredProducts = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    const list = sellerProducts ?? [];
    if (!query) return list.slice(0, 60);
    return list.filter((item) => String(item.name ?? "").toLowerCase().includes(query)).slice(0, 60);
  }, [sellerProducts, pickerQuery]);

  useEffect(() => {
    setClipClosed(false);
  }, [live?.clipUrl]);

  const ended = live ? live.status !== "live" : false;
  /** Direct en cours (utilisé par les surimpressions : clip, coupon, qualité). */
  const isLive = Boolean(live) && live.status === "live" && !ended;

  /**
   * GALERIE DU PRODUIT : photo du direct d'abord, puis TOUTES les images du
   * produit (galerie `product_media` + colonnes historiques), sans doublon.
   * Le serveur ne renvoie que des URL publiques (https).
   */
  const galleryImages = useMemo(() => {
    const list = [];
    const push = (url) => {
      if (typeof url === "string" && url.startsWith("https://") && !list.includes(url)) {
        list.push(url);
      }
    };
    push(live?.productImageUrl);
    for (const url of media.images ?? []) push(url);
    push(product?.imageUrl);
    return list;
  }, [live?.productImageUrl, media.images, product?.imageUrl]);
  const disconnected = room.status === "disconnected";
  const isOwner = Boolean(tokenInfo?.isOwner) && !ended;
  const initial = (live?.seller?.shopName ?? "IB").trim().charAt(0).toUpperCase() || "I";
  /** Spectateurs affichables (ceux qui ont accepté d'apparaître). */
  const visibleAudience = room.audience.filter((viewer) => viewer.visible);
  const recentViewers = visibleAudience.slice(-3);

  /** Choix de qualité du SPECTATEUR (auto par défaut, borné par le serveur). */
  const viewerQualityOptions = [
    { value: "auto", label: "Auto" },
    { value: "360p", label: "360" },
    { value: "720p", label: "720" },
    { value: "1080p", label: "1080" },
  ];

  /** Bloque un spectateur (vendeur propriétaire uniquement, vérifié serveur). */
  const blockViewer = async (userId) => {
    if (!live) return;
    const result = await blockLiveViewer(live.id, userId, "Comportement contraire aux règles");
    if (!result.ok) setPageError(result.reason || "Blocage impossible.");
  };

  if (loading && !live) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-black">
        <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      </div>
    );
  }

  if (!live) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-6 text-center text-white">
        <span className="material-icons text-4xl text-zinc-600">live_off</span>
        <p className="text-sm font-bold">Live indisponible</p>
        <p className="text-xs text-white/60">{pageError}</p>
        <Link href="/live" className="mt-1 rounded-xl bg-orange-500 px-3 py-2 text-xs font-bold">
          Voir les lives
        </Link>
      </div>
    );
  }

  if (tokenAuthRequired) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-6 text-center text-white">
        <span className="material-icons text-3xl text-orange-400">lock</span>
        <p className="text-sm font-extrabold">Ce live est très suivi</p>
        <p className="max-w-xs text-xs text-white/65">
          Connectez-vous pour continuer à le regarder et participer au chat.
        </p>
        <Link href="/login" className="mt-1 rounded-xl bg-orange-500 px-3 py-2 text-xs font-bold">
          Se connecter
        </Link>
      </div>
    );
  }

  const videoStatus =
    live.status !== "live" ? "ended" : room.status === "idle" ? "connecting" : room.status;
  const videoError = room.error || (!tokenInfo && live.status === "live" ? pageError : null);

  return (
    <div className="relative h-full w-full overflow-hidden bg-black text-white">
      {/* Cadre PLEIN ÉCRAN : la vidéo remplit toute la page (recadrage centré),
          comme sur un live de vente ; les surimpressions se posent dessus. */}
      <div className="relative mx-auto h-full w-full overflow-hidden bg-black">
        <LiveVideo
          variant="fullscreen"
          showChrome={false}
          title={live.title}
          status={videoStatus}
          error={videoError}
          isPublisher={false}
          remoteContainerRef={room.remoteContainerRef}
          viewerCount={room.viewerCount}
          audioBlocked={room.audioBlocked}
          onResumeAudio={room.resumeAudio}
          lowData={lowData}
          productPhoto={product?.imageUrl ?? null}
          onRetry={() => window.location.reload()}
        />

        {/* Annonce mobile du vendeur : texte posé où il l'a placé. */}
        {overlay && overlay.visible && !ended ? (
          <div className="pointer-events-none absolute inset-0 z-10">
            <div
              style={{ left: `${overlay.x * 100}%`, top: `${overlay.y * 100}%` }}
              className="absolute max-w-[78%] rounded-xl bg-black/55 px-3 py-2 text-center text-[13px] font-extrabold leading-snug text-white shadow-lg backdrop-blur-sm [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]"
            >
              {overlay.text}
            </div>
          </div>
        ) : null}

        {/* ── Barre haute compacte ─────────────────────────────────────── */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-1.5 bg-gradient-to-b from-black/80 to-transparent p-2">
          <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            <Link
              href={backHref}
              aria-label={backLabel}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/45 backdrop-blur"
            >
              <span className="material-icons text-lg text-white">arrow_back</span>
            </Link>

            <span
              className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
                ended || disconnected ? "bg-zinc-600/90" : "bg-red-600"
              }`}
            >
              <span className="h-1 w-1 animate-pulse rounded-full bg-white" />
              {ended ? "TERMINÉ" : disconnected ? "HORS LIGNE" : "EN DIRECT"}
            </span>

            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-semibold backdrop-blur">
              <span className="material-icons text-[12px]">visibility</span>
              {room.viewerCount}
            </span>

            {/* 3 derniers spectateurs visibles (photo ou initiale). */}
            {recentViewers.length > 0 ? (
              <span className="flex shrink-0 items-center -space-x-1.5" aria-label="Spectateurs récents">
                {recentViewers.map((viewer) => (
                  <span
                    key={viewer.identity}
                    title={viewer.name}
                    className="flex h-5 w-5 items-center justify-center overflow-hidden rounded-full border border-white/60 bg-white/20 text-[8px] font-bold text-white"
                  >
                    {viewer.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={viewer.avatarUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      viewer.name.charAt(0).toUpperCase()
                    )}
                  </span>
                ))}
              </span>
            ) : null}

            {/*
              Repère pour qui découvre le direct : ce n'est ni une story ni une
              réunion, c'est une VENTE en direct. Le détail complet est dans
              l'infobulle, sans encombrer l'image.
            */}
            <span
              title="Live shopping : le vendeur présente un produit en direct. Touchez « Acheter » sur la carte du produit pour le commander pendant la diffusion."
              className="flex shrink-0 items-center gap-0.5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-semibold backdrop-blur"
            >
              <span className="material-icons text-[12px]">info</span>
              Live shopping
            </span>
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {isOwner ? (
              <button
                type="button"
                onClick={() => setAudienceOpen(true)}
                aria-label="Voir les spectateurs connectés"
                title="Spectateurs connectés"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"
              >
                <span className="material-icons text-base">groups</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setLowData((value) => !value)}
              aria-pressed={lowData}
              aria-label="Économiser ma data : le son continue, la vidéo est remplacée par la photo du produit"
              title="Économiser ma data : le son continue, la vidéo est remplacée par la photo du produit"
              className={`flex h-8 w-8 items-center justify-center rounded-full backdrop-blur ${
                lowData ? "bg-orange-500 text-white" : "bg-black/45 text-white"
              }`}
            >
              <span className="material-icons text-base">data_saver_on</span>
            </button>

            <button
              type="button"
              onClick={share}
              aria-label="Partager ce live"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"
            >
              <span className="material-icons text-base">share</span>
            </button>

            {!ended && <ReportLiveButton liveId={live.id} variant="icon" />}
          </div>
        </div>

        {/* Clip court du produit : lancé par le vendeur, arrêtable. */}
        {live.clipUrl && isLive && !clipClosed ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/75">
            <video
              key={live.clipUrl}
              src={live.clipUrl}
              controls
              playsInline
              muted
              autoPlay={!lowData}
              className="max-h-[70%] max-w-full"
            />
            <button
              type="button"
              onClick={() => setClipClosed(true)}
              aria-label="Fermer le clip"
              className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <span className="material-icons text-base">close</span>
            </button>
          </div>
        ) : null}

        {/* Tableau de tailles (si le vendeur en a renseigné un). */}
        {live.sizeGuide ? (
          <div className="absolute left-2 top-24 z-20 max-w-[240px]">
            <button
              type="button"
              onClick={() => setSizeOpen((value) => !value)}
              aria-expanded={sizeOpen}
              className="flex items-center gap-1 rounded-full bg-black/45 px-2 py-1 text-[10px] font-bold text-white backdrop-blur"
            >
              <span className="material-icons text-[13px]">straighten</span>
              Tailles
              <span className="material-icons text-[13px]">
                {sizeOpen ? "expand_less" : "expand_more"}
              </span>
            </button>

            {sizeOpen ? (
              <div className="mt-1 max-h-64 w-[220px] overflow-y-auto rounded-xl bg-white/95 p-2 text-[11px] leading-relaxed text-zinc-800 shadow-lg">
                {live.sizeGuide.split("\n").map((line, index) => (
                  <p key={`${line}-${index}`} className="whitespace-pre-wrap">
                    {line}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Messages d'état (lien partagé, erreur). */}
        {pageError || shareStatus ? (
          <div className="absolute inset-x-2 top-[46px] z-30 flex flex-col gap-1">
            {shareStatus ? (
              <p className="rounded-lg bg-black/65 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur">
                {shareStatus}
              </p>
            ) : null}
            {pageError ? (
              <p className="rounded-lg bg-amber-500/90 px-2 py-1 text-[10px] font-semibold text-white">
                {pageError}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* ── Bloc bas : vendeur + commentaires (gauche), produit (droite) ── */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-3 bg-gradient-to-t from-black/90 via-black/40 to-transparent px-3 pb-3 pt-12">
          <div className="pointer-events-auto flex min-w-0 max-w-[460px] flex-1 flex-col gap-1">
            <div className="flex items-center gap-1.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500 text-[11px] font-extrabold">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-extrabold">{live.seller.shopName}</p>
              <p className="line-clamp-1 text-[10px] text-white/70">{live.title}</p>
            </div>

            {/* S'abonner au vendeur : réservé aux spectateurs (un vendeur ne
                s'abonne pas à lui-même). Un visiteur non connecté est d'abord
                envoyé vers la connexion. */}
            <LiveFollowButton sellerId={live.seller.id} isOwner={isOwner} className="pointer-events-auto" />

            {isOwner ? (
              <>
                <button
                  type="button"
                  onClick={openPicker}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">inventory_2</span>
                  Produit
                </button>
                <Link
                  href="/live/start"
                  className="shrink-0 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  Régie
                </Link>
              </>
            ) : null}
          </div>

          {ended ? (
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg bg-white/10 px-2 py-1.5 text-[10px] font-semibold backdrop-blur">
              <span>{live.endedReason || "Ce live est terminé."}</span>
              <Link href="/live" className="underline">
                Autres lives
              </Link>
            </div>
          ) : null}

            {room.joinNotice ? (
              <p className="w-fit rounded-md bg-black/45 px-2 py-1 text-[10px] font-semibold text-white/90 backdrop-blur">
                {room.joinNotice}
              </p>
            ) : null}

            {/*
              Le chat a une hauteur FIXE (≈1/3 de l'écran, plafonnée) : il
              s'arrête à une ligne nette au-dessus de la zone de commentaire et
              défile au-delà, au lieu de grimper sur la vidéo.
            */}
            <div className="flex h-[min(30vh,210px)] min-w-0 flex-col">
              <LiveChat
                variant="overlay"
                liveId={live.id}
                isSeller={isOwner}
                isAuthenticated={Boolean(user)}
                liveStatus={live.status}
                pushedMessage={pushedMessage}
                deletedMessageId={deletedMessageId}
                pushedPinned={pushedPinned}
                fallbackPolling={room.fallbackPolling}
              />
            </div>
          </div>

          {/* « J'aime » : compteur partagé (serveur), jamais un chiffre local. */}
          <button
            type="button"
            onClick={() => void sendLike()}
            title="J'aime ce live"
            className="pointer-events-auto mb-1 flex w-fit items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur"
          >
            <span className={`material-icons text-sm ${liked ? "text-rose-400" : "text-white/80"}`}>
              favorite
            </span>
            {likes.toLocaleString("fr-FR")}
          </button>

          {/* Choix du spectateur : allège sa data (Jamais affiché au vendeur). */}
          {!isOwner && isLive ? (
            <div className="pointer-events-auto mb-1 flex w-fit items-center gap-0.5 rounded-full bg-black/45 p-0.5 text-[9px] font-extrabold backdrop-blur">
              {viewerQualityOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => void room.setViewerQuality(option.value)}
                  title={`Qualité vidéo : ${option.label}`}
                  className={`rounded-full px-2 py-1 ${
                    room.viewerQuality === option.value
                      ? "bg-orange-500 text-white"
                      : "text-white/70"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}

          {/* Coupon du live : code copiable, remise appliquée au paiement. */}
          {coupon && isLive ? (
            <div className="pointer-events-auto mb-1 flex w-full items-center">
              <button
                type="button"
                onClick={() => void copyCoupon()}
                title="Copiez ce code et saisissez-le au moment du paiement."
                className="flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur"
              >
                <span className="material-icons text-sm text-orange-400">local_offer</span>
                <span>Code {coupon.code}</span>
                <span className="text-orange-300">-{coupon.discount}%</span>
                {remainingLabel(coupon.expiresAt, nowTick) ? (
                  <span className="rounded-full bg-orange-500/25 px-1.5 py-0.5 font-black tabular-nums text-orange-200">
                    {remainingLabel(coupon.expiresAt, nowTick)}
                  </span>
                ) : null}
                {coupon.remaining !== null ? (
                  <span className="font-medium text-white/60">
                    · {coupon.remaining} restant{coupon.remaining > 1 ? "s" : ""}
                  </span>
                ) : null}
                <span className="material-icons text-sm text-white/70">
                  {couponCopied ? "check" : "content_copy"}
                </span>
              </button>
            </div>
          ) : null}

          {product ? (
            <div className="pointer-events-auto shrink-0">
              <FeaturedProductBar
                product={product}
                labels={live.labels ?? []}
                imageUrl={live.productImageUrl || undefined}
                onClear={isOwner ? () => pickProduct(null) : undefined}
                onOpenImage={() => {
                  setImageIndex(0);
                  setClipInGallery(false);
                  setImageOpen(true);
                }}
              />
            </div>
          ) : null}
        </div>

        {/* ── Galerie du produit : TOUTES les photos + clip (lecture manuelle) ── */}
        {imageOpen && product ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={product.name}
            className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/95 px-4 text-center"
            onClick={() => setImageOpen(false)}
          >
            <div
              className="flex w-full items-center justify-center gap-2"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setImageIndex((value) => Math.max(0, value - 1))}
                aria-label="Photo précédente"
                disabled={clipInGallery || imageIndex === 0}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-30"
              >
                <span className="material-icons text-lg">chevron_left</span>
              </button>

              {clipInGallery && live.clipUrl ? (
                <video
                  key={`gallery-clip-${live.clipUrl}`}
                  src={live.clipUrl}
                  controls
                  playsInline
                  muted
                  className="max-h-[62vh] max-w-full object-contain"
                />
              ) : galleryImages.length > 0 ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={galleryImages[Math.min(imageIndex, galleryImages.length - 1)]}
                  alt={product.name}
                  className="max-h-[62vh] max-w-full object-contain"
                />
              ) : (
                <span className="material-icons text-5xl text-zinc-600">image</span>
              )}

              <button
                type="button"
                onClick={() =>
                  setImageIndex((value) => Math.min(galleryImages.length - 1, value + 1))
                }
                aria-label="Photo suivante"
                disabled={clipInGallery || imageIndex >= galleryImages.length - 1}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-30"
              >
                <span className="material-icons text-lg">chevron_right</span>
              </button>
            </div>

            {/* Points : on voit tout de suite qu'il y a plusieurs photos. */}
            {!clipInGallery && galleryImages.length > 1 ? (
              <div
                className="flex items-center gap-1.5"
                onClick={(event) => event.stopPropagation()}
              >
                {galleryImages.map((url, index) => (
                  <button
                    key={`dot-${url}`}
                    type="button"
                    onClick={() => setImageIndex(index)}
                    aria-label={`Photo ${index + 1}`}
                    className={`h-1.5 rounded-full ${
                      index === Math.min(imageIndex, galleryImages.length - 1)
                        ? "w-4 bg-orange-400"
                        : "w-1.5 bg-white/35"
                    }`}
                  />
                ))}
              </div>
            ) : null}

            <p className="text-base font-extrabold">{product.name}</p>
            <p className="text-lg font-black text-orange-400">
              {Number(product.price ?? 0).toLocaleString("fr-FR")} FCFA
            </p>
            {!clipInGallery && galleryImages.length > 1 ? (
              <p className="text-[10px] text-white/60">
                Photo {Math.min(imageIndex + 1, galleryImages.length)} / {galleryImages.length}
              </p>
            ) : null}

            <div
              className="flex flex-wrap items-center justify-center gap-2"
              onClick={(event) => event.stopPropagation()}
            >
              <Link
                href={`/marketplace/product/${product.id}`}
                className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-bold"
              >
                Acheter
              </Link>
              {/* Clip : lecture MANUELLE (aucune lecture automatique, économe en data). */}
              {live.clipUrl ? (
                <button
                  type="button"
                  onClick={() => setClipInGallery((value) => !value)}
                  className="flex items-center gap-1 rounded-xl bg-white/15 px-4 py-2 text-sm font-bold"
                >
                  <span className="material-icons text-base">
                    {clipInGallery ? "photo_library" : "play_circle"}
                  </span>
                  {clipInGallery ? "Photos" : "Voir le clip"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setImageOpen(false)}
                className="rounded-xl bg-white/15 px-4 py-2 text-sm font-bold"
              >
                Fermer
              </button>
            </div>
            <p className="text-[10px] text-white/50">Touchez le fond pour fermer</p>
          </div>
        ) : null}

        {/* ── Tiroir spectateurs (vendeur) : liste + blocage ───────────── */}
        {audienceOpen ? (
          <div
            className="absolute inset-0 z-[55] flex flex-col justify-end bg-black/60 p-2"
            onClick={() => setAudienceOpen(false)}
          >
            <div
              className="max-h-[70%] overflow-hidden rounded-2xl bg-white text-zinc-900"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                <p className="text-xs font-extrabold">
                  Spectateurs connectés ({room.viewerCount})
                </p>
                <button
                  type="button"
                  onClick={() => setAudienceOpen(false)}
                  aria-label="Fermer"
                >
                  <span className="material-icons text-lg text-zinc-400">close</span>
                </button>
              </div>

              <div className="max-h-[50vh] overflow-y-auto p-2">
                {visibleAudience.length === 0 ? (
                  <p className="px-2 py-4 text-center text-[11px] text-zinc-500">
                    Aucun spectateur affichable pour le moment.
                  </p>
                ) : (
                  visibleAudience.map((viewer) => (
                    <div key={viewer.identity} className="flex items-center gap-2 rounded-xl px-2 py-1.5">
                      <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-orange-100 text-[10px] font-bold text-orange-700">
                        {viewer.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={viewer.avatarUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          viewer.name.charAt(0).toUpperCase()
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">
                        {viewer.name}
                      </span>
                      {viewer.userId && viewer.userId !== user?.id ? (
                        <button
                          type="button"
                          onClick={() => void blockViewer(viewer.userId)}
                          className="rounded-lg border border-zinc-200 px-2 py-1 text-[10px] font-bold text-zinc-600"
                        >
                          Bloquer
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* ── Sélecteur de produit (vendeur propriétaire) ──────────────── */}
        {pickerOpen ? (
          <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
            <div className="max-h-[78%] overflow-hidden rounded-2xl bg-white text-zinc-900">
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                <p className="text-xs font-extrabold">Présenter un produit</p>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Fermer"
                  className="text-zinc-400"
                >
                  <span className="material-icons text-lg">close</span>
                </button>
              </div>

              <div className="p-2">
                <input
                  value={pickerQuery}
                  onChange={(event) => setPickerQuery(event.target.value)}
                  placeholder="Rechercher dans ma boutique…"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs outline-none focus:border-orange-400"
                />
              </div>

              {pickerError ? (
                <p className="px-3 pb-2 text-[11px] font-semibold text-red-600">{pickerError}</p>
              ) : null}

              <ul className="max-h-[46vh] overflow-y-auto px-2 pb-2">
                {pickerBusy && filteredProducts.length === 0 ? (
                  <li className="py-6 text-center text-xs text-zinc-400">Chargement…</li>
                ) : null}
                {!pickerBusy && filteredProducts.length === 0 ? (
                  <li className="py-6 text-center text-xs text-zinc-400">Aucun produit trouvé.</li>
                ) : null}

                {filteredProducts.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => pickProduct(item.id)}
                      className="flex w-full items-center gap-2 rounded-xl px-1 py-1.5 text-left hover:bg-zinc-50"
                    >
                      <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-zinc-100">
                        {item.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.image_url} alt="" className="h-full w-full object-cover" />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-bold text-zinc-900">
                          {item.name}
                        </span>
                        <span className="block text-[10px] text-zinc-500">
                          {Number(item.price ?? 0).toLocaleString("fr-FR")} FCFA ·{" "}
                          {item.stock ?? 0} en stock
                        </span>
                      </span>
                      {product?.id === item.id ? (
                        <span className="material-icons text-sm text-orange-500">
                          check_circle
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>

              {product ? (
                <div className="border-t border-zinc-100 p-2">
                  <button
                    type="button"
                    onClick={() => pickProduct(null)}
                    className="w-full rounded-xl border border-zinc-200 py-2 text-[11px] font-bold text-zinc-600"
                  >
                    Retirer le produit présenté
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
