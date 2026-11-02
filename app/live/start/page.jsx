"use client";

/**
 * IBXpress – Live shopping : régie du vendeur (« Démarrer mon live »).
 *
 * 1. apercu camera AVANT de diffuser (permission demandee une seule fois) ;
 * 2. au demarrage : le serveur verifie que le compte est un VENDEUR VERIFIE et
 *    cree la session ; le jeton diffuseur est demande ensuite ;
 * 3. pendant le live : micro on/off, camera on/off, avant/arriere, 360p/720p/1080p,
 *    choix du produit presente (les spectateurs le voient instantanement) ;
 * 4. « Terminer » ferme la salle : plus personne ne recoit la video.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import MainLayout from "../../components/layout/MainLayout";
import FeaturedProductBar from "../../components/live/FeaturedProductBar";
import LiveChat from "../../components/live/LiveChat";
import LiveVideo from "../../components/live/LiveVideo";
import { useAuth } from "../../lib/AuthContext";
import { qualityAdvisory, availableQualities, DEFAULT_MAX_VIDEO_HEIGHT } from "../../lib/live/quality";
import {
  createLiveCoupon,
  disableLiveCoupon,
  endLiveSession,
  featureLiveProduct,
  liveApi,
  loadLive,
  loadLiveOrders,
  loadMyLiveCoupons,
  loadSellerProducts,
  requestLiveToken,
  setLiveOverlay,
  setLivePresentation,
  startLiveSession,
} from "../../lib/live/client";
import { friendlyMediaError, useLiveRoom } from "../../lib/live/useLiveRoom";
import { useScreenWakeLock } from "../../lib/live/useScreenWakeLock";
import { LIVE_LABELS } from "../../lib/live/policy";

/** Prix d'un produit dans la liste de sélection (même affichage que le catalogue). */
function priceLabel(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString("fr-FR")} FCFA` : "";
}

export default function LiveStudioPage() {
  const { user, loading: authLoading } = useAuth() || {};

  const [title, setTitle] = useState("");
  const [live, setLive] = useState(null);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [starting, setStarting] = useState(false);
  /** Acceptation explicite des conditions du live avant de diffuser. */
  const [accepted, setAccepted] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [products, setProducts] = useState([]);
  const [productsError, setProductsError] = useState("");
  const [seller, setSeller] = useState(null);
  const [sellerChecked, setSellerChecked] = useState(false);
  const [featured, setFeatured] = useState(null);
  const [pushedMessage, setPushedMessage] = useState(null);
  const [deletedMessageId, setDeletedMessageId] = useState(null);
  /** Message épinglé (annonce) poussé par le serveur ou posé par le vendeur. */
  const [pushedPinned, setPushedPinned] = useState(null);
  /** Feuille de sélection du produit (recherche dans la boutique). */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  /** Annonce épinglée : texte court visible par tous les spectateurs. */
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [announceText, setAnnounceText] = useState("");
  const [announceBusy, setAnnounceBusy] = useState(false);
  const [announceError, setAnnounceError] = useState("");
  /** Annonce mobile affichée sur la vidéo (position relative 0..1). */
  const [overlay, setOverlay] = useState(null);
  /** Zone vidéo : sert à convertir un glissement en position relative. */
  const stageRef = useRef(null);
  const draggingRef = useRef(false);
  /** Fiche produit du live : tailles + étiquettes. */
  const [presentOpen, setPresentOpen] = useState(false);
  /** Coupons du live : création + liste avec compteurs (Phase 4). */
  const [couponOpen, setCouponOpen] = useState(false);
  const [coupons, setCoupons] = useState([]);
  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState("10");
  const [couponMaxUses, setCouponMaxUses] = useState("20");
  const [couponMinOrder, setCouponMinOrder] = useState("0");
  /** Validité en minutes : alimente le compte à rebours chez les spectateurs. */
  const [couponDuration, setCouponDuration] = useState("30");
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState("");
  /** Commandes passées pendant ce live (Phase 5). */
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [liveOrders, setLiveOrders] = useState({ orders: [], summary: null });
  const [ordersBusy, setOrdersBusy] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  /**
   * Qualités proposées : décidées par le SERVEUR (`LIVE_MAX_VIDEO_HEIGHT`).
   * Par défaut 360/720/1080 ; 2K/4K seulement si l'infrastructure l'autorise.
   */
  const [qualityOptions, setQualityOptions] = useState(() =>
    availableQualities(DEFAULT_MAX_VIDEO_HEIGHT),
  );
  const [sizeGuideText, setSizeGuideText] = useState("");
  const [selectedLabels, setSelectedLabels] = useState([]);
  const [presentBusy, setPresentBusy] = useState(false);
  const [presentError, setPresentError] = useState("");
  /** Galerie du produit présenté + choix du vendeur. */
  const [media, setMedia] = useState({ images: [], videoUrl: null });
  const [selectedImage, setSelectedImage] = useState(null);
  const [clipOn, setClipOn] = useState(false);

  const previewRef = useRef(null);
  const previewStreamRef = useRef(null);

  const isLive = live?.status === "live";

  /*
   * L'ÉCRAN RESTE ALLUMÉ pendant la diffusion : sans ce verrou, la mise en veille
   * couperait la caméra et le live s'arrêterait tout seul.
   */
  useScreenWakeLock(isLive);

  /* ─────────────── Statut vendeur (vérifié ? suspendu ?) ─────────────── */

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      // Route existante de candidature vendeur : source unique du statut.
      const result = await liveApi("/api/seller/apply", { auth: true });
      if (cancelled) return;
      setSeller(result.ok ? result.data?.application ?? null : null);
      setSellerChecked(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  /**
   * Motif de blocage AVANT toute demande de camera : inutile d'ouvrir la
   * permission si le compte ne peut pas diffuser.
   */
  const sellerBlockedReason = !sellerChecked
    ? null
    : !seller
      ? "Vous n'avez pas encore de boutique IBXpress. Créez votre compte vendeur, puis attendez la vérification."
      : seller.isBanned
        ? "Votre compte vendeur est suspendu : la diffusion est désactivée."
        : seller.isVerified !== true
          ? "Votre candidature vendeur est en attente de vérification. Vous pourrez diffuser dès qu'elle sera approuvée."
          : null;

  /* ─────────────────────── Produits du vendeur ─────────────────────── */

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    (async () => {
      const result = await loadSellerProducts();
      if (cancelled) return;
      if (!result.ok) {
        setProductsError(result.reason || "Impossible de charger vos produits.");
        return;
      }
      setProductsError("");
      setProducts((result.data?.products ?? []).filter((item) => item.is_active !== false));
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  /* ─────────────────── Apercu camera avant le live ─────────────────── */

  const stopPreview = useCallback(() => {
    const stream = previewStreamRef.current;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    previewStreamRef.current = null;
    if (previewRef.current) previewRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    if (!user || isLive || !sellerChecked || sellerBlockedReason) return;
    let cancelled = false;

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError(
            "Ce navigateur ne prend pas en charge la caméra. Essayez Chrome ou Safari à jour.",
          );
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 360 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        previewStreamRef.current = stream;
        if (previewRef.current) previewRef.current.srcObject = stream;
      } catch (mediaError) {
        setError(friendlyMediaError(mediaError));
      }
    })();

    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [user, isLive, sellerChecked, sellerBlockedReason, stopPreview]);

  /* ───────────────────────── Connexion salle ───────────────────────── */

  const handleEvent = useCallback(
    async (event) => {
      if (event.type === "featured") {
        const result = await loadLive(live?.id ?? "");
        if (result.ok) {
          setFeatured(result.data.product);
          setLive(result.data.live);
        }
      } else if (event.type === "chat") {
        setPushedMessage(event.message);
      } else if (event.type === "chat-deleted") {
        setDeletedMessageId(event.messageId);
      } else if (event.type === "pinned") {
        setPushedPinned(event.message ?? null);
      } else if (event.type === "overlay") {
        setOverlay(event.overlay ?? null);
      } else if (event.type === "presentation") {
        setLive((current) =>
          current ? { ...current, sizeGuide: event.sizeGuide, labels: event.labels } : current,
        );
      } else if (event.type === "ended" && live) {
        setLive({ ...live, status: "ended" });
      }
    },
    [live],
  );

  const room = useLiveRoom({
    liveId: live?.id ?? null,
    token: tokenInfo?.token ?? null,
    url: tokenInfo?.url ?? null,
    role: tokenInfo?.role === "publisher" ? "publisher" : "viewer",
    identity: tokenInfo?.identity ?? null,
    onEvent: handleEvent,
  });

  /* ─────────────────────────── Actions ─────────────────────────────── */

  const handleStart = async () => {
    if (starting) return;
    if (!accepted) {
      setError("Acceptez les conditions du live pour démarrer.");
      return;
    }
    setStarting(true);
    setError("");
    setNotice("");

    const started = await startLiveSession(title);
    if (!started.ok) {
      setStarting(false);
      setError(started.reason || "Impossible de démarrer le live.");
      return;
    }

    const created = started.data.live;
    setLive(created);
    setFeatured(created.featured ?? null);
    setOverlay(created.overlay ?? null);
    if (started.data.resumed) {
      setNotice("Un live était déjà en cours sur votre boutique : nous l'avons repris.");
    }

    const kept = await loadLive(created.id);
    if (kept.ok) {
      setLive(kept.data.live);
      setMedia(kept.data.media ?? { images: [], videoUrl: null });
    }

    const token = await requestLiveToken(created.id, "publisher");
    setStarting(false);

    if (!token.ok) {
      setError(token.reason || "Impossible de rejoindre votre salle de live.");
      return;
    }
    if (token.data.role !== "publisher") {
      setError("Votre compte n'est pas autorisé à diffuser (vendeur vérifié requis).");
      return;
    }

    stopPreview();
    setTokenInfo(token.data);
  };

  const handleEnd = async () => {
    if (!live || ending) return;
    setEnding(true);
    const result = await endLiveSession(live.id);
    setEnding(false);

    if (!result.ok) {
      setError(result.reason || "Impossible de terminer le live.");
      return;
    }

    await room.disconnect();
    setLive(result.data.live);
    setTokenInfo(null);
    setOverlay(null);
  };

  const handleFeature = async (productId) => {
    if (!live) return;
    setError("");
    const result = await featureLiveProduct(live.id, productId);
    if (!result.ok) {
      setError(result.reason || "Impossible de mettre ce produit en avant.");
      return;
    }
    setFeatured(result.data.product);
    const refreshed = await loadLive(live.id);
    if (refreshed.ok) {
      setLive(refreshed.data.live);
      setMedia(refreshed.data.media ?? { images: [], videoUrl: null });
    }
  };

  /**
   * ANNONCE MOBILE (texte sur la vidéo, déplaçable).
   *
   * Le texte et sa position RELATIVE (0..1) partent au serveur, qui vérifie que
   * l'appelant est bien le vendeur du live, borne la position et diffuse
   * l'annonce à tous les spectateurs. `null` retire l'annonce.
   */
  const publishOverlay = async (next) => {
    if (!live) return false;
    const result = await setLiveOverlay(live.id, next);
    if (!result.ok) {
      setAnnounceError(result.reason || "Annonce non publiée.");
      return false;
    }
    setOverlay(result.data?.overlay ?? null);
    return true;
  };

  /** Valide le texte saisi puis affiche l'annonce au centre de la vidéo. */
  /* ── Coupons du live (Phase 4) ─────────────────────────────────────────── */

  const openCoupons = async () => {
    setCouponError("");
    setCouponOpen(true);
    if (!live) return;

    setCouponBusy(true);
    const result = await loadMyLiveCoupons(live.id);
    setCouponBusy(false);

    if (result.ok) setCoupons(result.data.coupons ?? []);
    else setCouponError(result.reason || "Impossible de charger les coupons.");
  };

  const submitCoupon = async () => {
    if (!live) return;

    setCouponBusy(true);
    setCouponError("");

    const result = await createLiveCoupon(live.id, {
      code: couponCode,
      discount: Number(couponDiscount),
      maxUses: couponMaxUses.trim() === "" ? null : Number(couponMaxUses),
      minOrder: Number(couponMinOrder) || 0,
      durationMinutes: couponDuration.trim() === "" ? null : Number(couponDuration),
    });

    setCouponBusy(false);

    if (!result.ok) {
      setCouponError(result.reason || "Coupon non créé.");
      return;
    }

    setCoupons((current) => [result.data.coupon, ...current]);
    setCouponCode("");
  };

  const removeCoupon = async (couponId) => {
    if (!live) return;
    const result = await disableLiveCoupon(live.id, couponId);
    if (!result.ok) {
      setCouponError(result.reason || "Désactivation impossible.");
      return;
    }
    setCoupons((current) =>
      current.map((item) => (item.id === couponId ? { ...item, isActive: false } : item)),
    );
  };

  /* ── Commandes du live (Phase 5) ───────────────────────────────────────── */

  const refreshOrders = useCallback(async () => {
    if (!live) return;
    const result = await loadLiveOrders(live.id);
    if (result.ok) {
      setLiveOrders({
        orders: result.data.orders ?? [],
        summary: result.data.summary ?? null,
      });
      setOrdersError("");
    } else {
      setOrdersError(result.reason || "Impossible de charger les commandes.");
    }
  }, [live]);

  const openOrders = async () => {
    setOrdersOpen(true);
    setOrdersBusy(true);
    await refreshOrders();
    setOrdersBusy(false);
  };

  useEffect(() => {
    if (!ordersOpen) return;
    const timer = setInterval(() => void refreshOrders(), 15000);
    return () => clearInterval(timer);
  }, [ordersOpen, refreshOrders]);

  const showAnnouncement = async () => {
    if (!live || announceBusy) return;
    const text = announceText.trim();
    if (text.length < 3) {
      setAnnounceError("Écrivez au moins quelques mots (3 caractères).");
      return;
    }

    setAnnounceBusy(true);
    setAnnounceError("");
    const saved = await publishOverlay({
      text,
      x: overlay?.x ?? 0.5,
      y: overlay?.y ?? 0.25,
      visible: true,
    });
    setAnnounceBusy(false);

    if (saved) {
      setAnnounceText("");
      setAnnounceOpen(false);
    }
  };

  /** Glissement de l'annonce sur la vidéo (souris ou doigt). */
  const startOverlayDrag = (event) => {
    if (!isLive || !overlay) return;
    draggingRef.current = true;
    event.preventDefault();
  };

  const moveOverlay = (event) => {
    if (!draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const x = Math.min(0.9, Math.max(0.1, (event.clientX - rect.left) / rect.width));
    const y = Math.min(0.88, Math.max(0.06, (event.clientY - rect.top) / rect.height));
    setOverlay((current) => (current ? { ...current, x, y } : current));
  };

  const endOverlayDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (overlay) void publishOverlay({ ...overlay, visible: true });
  };

  /** Capacités serveur : plafond vidéo et qualités réellement proposables. */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const result = await liveApi("/api/live/config");
      if (cancelled || !result.ok) return;
      const max = Number(result.data.maxVideoHeight) || DEFAULT_MAX_VIDEO_HEIGHT;
      setQualityOptions(availableQualities(max).filter((value) => value !== "360p"));
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /** Ouvre la fiche produit du live (tailles + étiquettes). */
  const openPresentation = () => {
    setSizeGuideText(live?.sizeGuide ?? "");
    setSelectedLabels(live?.labels ?? []);
    setSelectedImage(live?.productImageUrl ?? null);
    setClipOn(Boolean(live?.clipUrl));
    setPresentError("");
    setPresentOpen(true);
  };

  const toggleLabel = (label) => {
    setSelectedLabels((current) =>
      current.includes(label) ? current.filter((value) => value !== label) : [...current, label],
    );
  };

  const savePresentation = async () => {
    if (!live) return;
    setPresentBusy(true);
    setPresentError("");

    const result = await setLivePresentation(live.id, {
      sizeGuide: sizeGuideText,
      labels: selectedLabels,
      productImageUrl: selectedImage,
      clipUrl: clipOn ? media.videoUrl : null,
    });
    setPresentBusy(false);

    if (!result.ok) {
      setPresentError(result.reason || "Enregistrement impossible.");
      return;
    }

    setLive((current) =>
      current
        ? {
            ...current,
            sizeGuide: result.data?.sizeGuide ?? "",
            labels: result.data?.labels ?? [],
          }
        : current,
    );
    setPresentOpen(false);
  };

  /* ─────────────────────────── Rendu ───────────────────────────────── */

  if (authLoading) {
    return (
      <MainLayout>
        <div className="mx-auto max-w-4xl px-4 py-10">
          <div className="h-40 animate-pulse rounded-2xl bg-zinc-100" />
        </div>
      </MainLayout>
    );
  }

  if (!user) {
    return (
      <MainLayout>
        <div className="mx-auto max-w-lg px-4 py-16 text-center">
          <span className="material-icons text-5xl text-zinc-300">videocam_off</span>
          <h1 className="mt-3 text-xl font-bold text-zinc-900">Connectez-vous pour diffuser</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Un compte vendeur vérifié est nécessaire pour ouvrir un live.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-block rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-600"
          >
            Se connecter
          </Link>
        </div>
      </MainLayout>
    );
  }

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-black text-white">
      {/*
        RÉGIE PLEIN ÉCRAN : la caméra remplit tout l'écran (cadre portrait,
        comme pour le spectateur) et les commandes sont POSÉES par-dessus :
        micro, caméra, face avant/arrière, qualité, produit, chat, terminer.
      */}
      <div
        ref={stageRef}
        onPointerMove={moveOverlay}
        onPointerUp={endOverlayDrag}
        onPointerLeave={endOverlayDrag}
        className="relative mx-auto flex h-full w-full flex-col overflow-hidden bg-black"
      >
        {/* Barre haute */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent p-2">
          <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            <Link
              href={isLive ? "/dashboard" : "/live"}
              aria-label="Quitter la régie"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/45 backdrop-blur"
            >
              <span className="material-icons text-lg text-white">arrow_back</span>
            </Link>

            <span
              className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
                isLive ? "bg-red-600" : "bg-zinc-600/90"
              }`}
            >
              <span className="h-1 w-1 animate-pulse rounded-full bg-white" />
              {isLive ? "EN DIRECT" : "APERÇU"}
            </span>

            {isLive ? (
              <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-semibold backdrop-blur">
                <span className="material-icons text-[12px]">visibility</span>
                {room.viewerCount}
              </span>
            ) : null}
          </div>

          {isLive ? (
            <button
              type="button"
              onClick={handleEnd}
              disabled={ending}
              className="pointer-events-auto shrink-0 rounded-full bg-red-600 px-3 py-1.5 text-[10px] font-extrabold text-white disabled:bg-zinc-500"
            >
              {ending ? "Clôture…" : "Terminer"}
            </button>
          ) : null}
        </div>

        {/* Messages d'état, posés sous la barre haute */}
        {error || notice || productsError ? (
          <div className="absolute inset-x-2 top-[46px] z-30 flex flex-col gap-1">
            {error ? (
              <p className="rounded-lg bg-red-600/85 px-2 py-1 text-[10px] font-semibold text-white">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className="rounded-lg bg-amber-500/90 px-2 py-1 text-[10px] font-semibold text-white">
                {notice}
              </p>
            ) : null}
            {productsError ? (
              <p className="rounded-lg bg-amber-500/90 px-2 py-1 text-[10px] font-semibold text-white">
                {productsError}
              </p>
            ) : null}
          </div>
        ) : null}

        {!sellerChecked ? (
          <div className="mx-4 mt-24 rounded-2xl border border-zinc-200 bg-white p-6 text-center">
            <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-orange-200 border-t-orange-500" />
            <p className="mt-3 text-sm font-semibold text-zinc-600">
              Vérification de votre compte vendeur…
            </p>
          </div>
        ) : sellerBlockedReason ? (
          <div className="mx-4 mt-24 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
            <span className="material-icons text-4xl text-amber-500">verified_user</span>
            <p className="mt-2 text-sm font-bold text-amber-900">{sellerBlockedReason}</p>
            <Link
              href="/seller-space"
              className="mt-4 inline-block rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-600"
            >
              {seller ? "Voir mon espace vendeur" : "Devenir vendeur"}
            </Link>
          </div>
        ) : !isLive ? (
          <>
            {/* Aperçu caméra PLEIN ÉCRAN (portrait) */}
            <video
              ref={previewRef}
              autoPlay
              muted
              playsInline
              className="absolute inset-0 h-full w-full object-cover"
            />

            {/* Panneau de démarrage, posé en bas de l'écran */}
            <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 bg-gradient-to-t from-black via-black/90 to-transparent px-3 pb-4 pt-10">
              <label
                className="text-[10px] font-extrabold uppercase tracking-wide text-white/70"
                htmlFor="live-title"
              >
                Titre du live
              </label>
              <input
                id="live-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                placeholder="Ex : Nouveaux arrivages — robes et sacs"
                className="w-full rounded-xl border border-white/25 bg-white/95 px-3 py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-orange-400"
              />

              <ul className="space-y-1 text-[10px] text-white/70">
                <li className="flex items-center gap-1.5">
                  <span className="material-icons text-[13px] text-emerald-400">check_circle</span>
                  Seuls les vendeurs vérifiés peuvent diffuser.
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="material-icons text-[13px] text-emerald-400">check_circle</span>
                  Vous choisirez le produit présenté pendant le direct.
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="material-icons text-[13px] text-emerald-400">check_circle</span>
                  Vous choisissez la qualité d&apos;image (360p à 1080p) selon votre réseau.
                </li>
              </ul>

              <label className="flex items-center gap-2 text-[11px] font-semibold text-white/85">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.target.checked)}
                  className="h-4 w-4 accent-orange-500"
                />
                J&apos;accepte les conditions du live
              </label>

              <Link
                href="/live/conditions"
                className="w-fit text-[11px] font-bold text-orange-300 underline"
              >
                Lire les conditions
              </Link>

              <button
                type="button"
                onClick={handleStart}
                disabled={starting || title.trim().length < 3 || !accepted}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-extrabold text-white disabled:bg-zinc-500"
              >
                <span className="material-icons text-base">sensors</span>
                {starting ? "Démarrage…" : "Démarrer le live"}
              </button>

              <p className="text-center text-[10px] text-white/45">
                En diffusant, vous acceptez les conditions d&apos;utilisation d&apos;IBXpress.
              </p>
            </div>
          </>
        ) : (
          <>
            {/* Vidéo du vendeur : elle remplit tout l'écran */}
            <LiveVideo
              variant="fullscreen"
              showChrome={false}
              title={live.title}
              status={room.status === "idle" ? "connecting" : room.status}
              error={room.error}
              isPublisher
              localVideoRef={room.localVideoRef}
              viewerCount={room.viewerCount}
            />

            {/* Alerte vendeur : couper la caméra ou le micro casse la vente. */}
            {isLive && (!room.micEnabled || !room.cameraEnabled) ? (
              <div className="pointer-events-none absolute inset-x-2 top-14 z-30 rounded-lg bg-red-600/90 px-3 py-2 text-center text-[11px] font-bold text-white backdrop-blur">
                {!room.cameraEnabled && !room.micEnabled
                  ? "Caméra et micro coupés : les spectateurs ne voient rien et ne vous entendent pas."
                  : !room.cameraEnabled
                    ? "Caméra coupée : les spectateurs ne voient plus la vidéo."
                    : "Micro coupé : les spectateurs ne vous entendent pas."}
              </div>
            ) : null}

            {/* Annonce sur la vidéo : le vendeur la DÉPLACE au doigt / à la souris. */}
            {isLive && overlay && overlay.visible ? (
              <div
                onPointerDown={startOverlayDrag}
                style={{ left: `${overlay.x * 100}%`, top: `${overlay.y * 100}%`, maxWidth: `${Math.max(30, (1 - overlay.x) * 100 - 2)}%` }}
                title="Faites glisser pour déplacer l'annonce"
                className="absolute z-10 cursor-move touch-none select-none rounded-xl border border-dashed border-white/70 bg-black/55 px-3 py-2 text-center text-[13px] font-extrabold leading-snug text-white shadow-lg backdrop-blur-sm"
              >
                {overlay.text}
                <span className="material-icons ml-1 align-middle text-[12px] text-white/70">
                  open_with
                </span>
              </div>
            ) : null}

            {/* Commandes flottantes : micro, caméra, face avant/arrière */}
            <div className="absolute right-2 top-14 z-20 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={room.toggleMic}
                aria-label={room.micEnabled ? "Couper le micro" : "Activer le micro"}
                className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur ${
                  room.micEnabled ? "bg-black/45 text-white" : "bg-red-600 text-white"
                }`}
              >
                <span className="material-icons text-lg">
                  {room.micEnabled ? "mic" : "mic_off"}
                </span>
              </button>

              <button
                type="button"
                onClick={room.toggleCamera}
                aria-label={room.cameraEnabled ? "Couper la caméra" : "Activer la caméra"}
                className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur ${
                  room.cameraEnabled ? "bg-black/45 text-white" : "bg-red-600 text-white"
                }`}
              >
                <span className="material-icons text-lg">
                  {room.cameraEnabled ? "videocam" : "videocam_off"}
                </span>
              </button>

              <button
                type="button"
                onClick={room.switchCamera}
                aria-label="Changer de caméra"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"
              >
                <span className="material-icons text-lg">flip_camera_ios</span>
              </button>
            </div>

            {/* Qualité de diffusion */}
            <div className="absolute left-2 top-14 z-20 flex items-center overflow-hidden rounded-full bg-black/45 p-0.5 backdrop-blur">
              {qualityOptions.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => room.setVideoQuality(value)}
                  className={`rounded-full px-2 py-1 text-[9px] font-extrabold ${
                    room.quality === value ? "bg-orange-500 text-white" : "text-white/70"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>

            {/* 2K/4K : avertissement data/batterie (jamais affiché en 360/720/1080). */}
            {qualityAdvisory(room.quality) ? (
              <p className="absolute left-2 top-[76px] z-20 max-w-[200px] rounded-lg bg-amber-400/95 px-2 py-1 text-[9px] font-semibold leading-tight text-black">
                {qualityAdvisory(room.quality)}
              </p>
            ) : null}

            {/* Bloc bas : vendeur, chat, produit */}
            <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-1 bg-gradient-to-t from-black/90 to-transparent px-2 pb-2 pt-6">
              <div className="flex items-center gap-1.5">
                {/*
                  PAS de bloc « Vous êtes en direct » (déjà dans la barre haute) :
                  cet emplacement sert au message épinglé du vendeur.
                */}
                {pushedPinned?.body ? (
                  <p className="mr-1 flex min-w-0 flex-1 items-center gap-1 truncate rounded-full bg-black/45 px-2 py-1 text-[10px] font-bold backdrop-blur">
                    <span className="material-icons text-[13px] text-orange-300">push_pin</span>
                    <span className="truncate">{pushedPinned.body}</span>
                  </p>
                ) : (
                  <div className="flex-1" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAnnounceError("");
                    setAnnounceText(overlay?.text ?? "");
                    setAnnounceOpen(true);
                  }}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">campaign</span>
                  Annonce
                </button>
                <button
                  type="button"
                  onClick={openPresentation}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">straighten</span>
                  Fiche
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickerQuery("");
                    setPickerOpen(true);
                  }}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">inventory_2</span>
                  Produit
                </button>
                <button
                  type="button"
                  onClick={() => void openCoupons()}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">local_offer</span>
                  Coupon
                </button>
                <button
                  type="button"
                  onClick={() => void openOrders()}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur"
                >
                  <span className="material-icons text-[13px]">receipt_long</span>
                  Ventes
                </button>
              </div>

              <div className="flex items-end gap-1.5">
                {/* Chat borné : hauteur fixe, défile au-delà */}
                <div className="flex h-[min(30vh,190px)] min-w-0 max-w-[460px] flex-1 flex-col">
                  <LiveChat
                    variant="overlay"
                    liveId={live.id}
                    isSeller
                    isAuthenticated
                    liveStatus={live.status}
                    pushedMessage={pushedMessage}
                    deletedMessageId={deletedMessageId}
                    pushedPinned={pushedPinned}
                    fallbackPolling={room.fallbackPolling}
                  />
                </div>

                {featured ? (
                  <FeaturedProductBar
                    product={featured}
                    labels={live.labels ?? []}
                    imageUrl={live.productImageUrl || undefined}
                    clipUrl={live.clipUrl || null}
                    onClear={() => handleFeature(null)}
                  />
                ) : null}
              </div>
            </div>

            {/* Ventes du live : commandes réellement passées (Phase 5) */}
            {ordersOpen ? (
              <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
                <div className="flex max-h-[82%] flex-col overflow-hidden rounded-2xl bg-white text-zinc-900">
                  <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                    <p className="text-xs font-extrabold">Ventes du live</p>
                    <button type="button" onClick={() => setOrdersOpen(false)} aria-label="Fermer">
                      <span className="material-icons text-lg text-zinc-400">close</span>
                    </button>
                  </div>

                  {liveOrders.summary ? (
                    <div className="grid grid-cols-3 gap-1 border-b border-zinc-100 px-3 py-2 text-center">
                      <div>
                        <p className="text-[10px] font-semibold text-zinc-500">Commandes</p>
                        <p className="text-sm font-black">{liveOrders.summary.orderCount}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-zinc-500">Articles</p>
                        <p className="text-sm font-black">{liveOrders.summary.itemCount}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-zinc-500">Encaissé</p>
                        <p className="text-sm font-black text-orange-600">
                          {Number(liveOrders.summary.revenue ?? 0).toLocaleString("fr-FR")}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2">
                    {ordersError ? (
                      <p className="text-[10px] font-semibold text-red-600">{ordersError}</p>
                    ) : null}

                    {ordersBusy && liveOrders.orders.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">Chargement…</p>
                    ) : null}

                    {liveOrders.orders.length === 0 && !ordersBusy ? (
                      <p className="text-[11px] text-zinc-500">
                        Aucune vente pour l&apos;instant. Les commandes payées avec un coupon du
                        live apparaissent ici automatiquement.
                      </p>
                    ) : (
                      liveOrders.orders.map((order) => (
                        <div
                          key={order.id}
                          className="rounded-xl border border-zinc-100 px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-[11px] font-extrabold">{order.buyerName}</p>
                            <p className="shrink-0 text-[11px] font-black">
                              {Number(order.totalAmount ?? 0).toLocaleString("fr-FR")}{" "}
                              {order.currency}
                            </p>
                          </div>
                          <p className="text-[10px] text-zinc-500">
                            {order.items
                              .map((item) => `${item.quantity}× ${item.name}`)
                              .join(" · ") || "Articles indisponibles"}
                          </p>
                          <p className="mt-0.5 text-[10px] text-zinc-400">
                            {order.status}
                            {order.promoCode ? ` · coupon ${order.promoCode}` : ""}
                            {order.discountAmount > 0
                              ? ` · -${Number(order.discountAmount).toLocaleString("fr-FR")}`
                              : ""}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="border-t border-zinc-100 p-2">
                    <button
                      type="button"
                      onClick={() => void refreshOrders()}
                      className="w-full rounded-xl border border-zinc-200 py-2 text-[11px] font-bold text-zinc-600"
                    >
                      Actualiser
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Coupons du live : création + suivi des utilisations (Phase 4) */}
            {couponOpen ? (
              <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
                <div className="max-h-full overflow-y-auto rounded-2xl bg-white text-zinc-900">
                  <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                    <p className="text-xs font-extrabold">Coupons du live</p>
                    <button type="button" onClick={() => setCouponOpen(false)} aria-label="Fermer">
                      <span className="material-icons text-lg text-zinc-400">close</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 p-3">
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      Les spectateurs voient le code sur le live et le saisissent au paiement. La
                      remise est calculée et appliquée par le serveur, jamais par le client.
                    </p>

                    <div className="flex items-center gap-1.5">
                      <input
                        value={couponCode}
                        onChange={(event) => setCouponCode(event.target.value.toUpperCase())}
                        placeholder="LIVE10"
                        maxLength={16}
                        className="min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold uppercase tracking-wide outline-none focus:border-orange-400"
                      />
                      <div className="flex items-center gap-1 rounded-xl border border-zinc-200 px-2 py-2">
                        <input
                          value={couponDiscount}
                          onChange={(event) => setCouponDiscount(event.target.value)}
                          inputMode="numeric"
                          maxLength={2}
                          className="w-9 text-center text-xs font-bold outline-none"
                        />
                        <span className="text-[11px] font-bold text-zinc-500">%</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label className="flex-1 text-[10px] font-semibold text-zinc-500">
                        Utilisations max (vide = illimité)
                        <input
                          value={couponMaxUses}
                          onChange={(event) => setCouponMaxUses(event.target.value)}
                          inputMode="numeric"
                          maxLength={5}
                          className="mt-0.5 w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                        />
                      </label>
                      <label className="flex-1 text-[10px] font-semibold text-zinc-500">
                        Validité (minutes)
                        <input
                          value={couponDuration}
                          onChange={(event) => setCouponDuration(event.target.value)}
                          inputMode="numeric"
                          maxLength={3}
                          placeholder="30"
                          className="mt-0.5 w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                        />
                      </label>
                      <label className="flex-1 text-[10px] font-semibold text-zinc-500">
                        Panier minimum (FCFA)
                        <input
                          value={couponMinOrder}
                          onChange={(event) => setCouponMinOrder(event.target.value)}
                          inputMode="numeric"
                          maxLength={7}
                          className="mt-0.5 w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                        />
                      </label>
                    </div>

                    {couponError ? (
                      <p className="text-[10px] font-semibold text-red-600">{couponError}</p>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => void submitCoupon()}
                      disabled={couponBusy}
                      className="rounded-xl bg-orange-500 py-2.5 text-xs font-extrabold text-white disabled:bg-zinc-300"
                    >
                      {couponBusy ? "Création…" : "Créer le coupon"}
                    </button>

                    <p className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-zinc-400">
                      Coupons de ce live
                    </p>

                    {coupons.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">Aucun coupon pour l&apos;instant.</p>
                    ) : (
                      coupons.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between rounded-xl border border-zinc-100 px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-extrabold">
                              {item.code} · -{item.discount}%
                            </p>
                            <p className="text-[10px] text-zinc-500">
                              {item.usedCount} utilisé{item.usedCount > 1 ? "s" : ""}
                              {item.maxUses !== null ? ` / ${item.maxUses}` : ""}
                              {item.isActive ? "" : " · désactivé"}
                            </p>
                          </div>
                          {item.isActive ? (
                            <button
                              type="button"
                              onClick={() => void removeCoupon(item.id)}
                              className="shrink-0 text-[10px] font-bold text-red-600"
                            >
                              Désactiver
                            </button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Fiche produit du live : tableau de tailles + étiquettes */}
            {presentOpen ? (
              <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
                <div className="overflow-hidden rounded-2xl bg-white text-zinc-900">
                  <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                    <p className="text-xs font-extrabold">Fiche produit du live</p>
                    <button
                      type="button"
                      onClick={() => setPresentOpen(false)}
                      aria-label="Fermer"
                    >
                      <span className="material-icons text-lg text-zinc-400">close</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 p-3">
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      Tableau de tailles : une ligne par taille (ex. « M | 160-165 cm »). Il
                      s&apos;affiche dans une carte repliable chez les spectateurs.
                    </p>
                    <textarea
                      value={sizeGuideText}
                      onChange={(event) => setSizeGuideText(event.target.value)}
                      rows={4}
                      maxLength={400}
                      placeholder={"M | 160-165 cm\nL | 165-170 cm"}
                      className="w-full resize-none rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                    />

                    <p className="text-[11px] font-semibold text-zinc-500">Étiquettes</p>
                    <div className="flex flex-wrap gap-1.5">
                      {LIVE_LABELS.map((label) => {
                        const active = selectedLabels.includes(label);
                        return (
                          <button
                            key={label}
                            type="button"
                            onClick={() => toggleLabel(label)}
                            className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                              active
                                ? "bg-orange-500 text-white"
                                : "border border-zinc-200 text-zinc-600"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {media.images.length > 0 ? (
                      <>
                        <p className="text-[11px] font-semibold text-zinc-500">
                          Photo affichée aux spectateurs
                        </p>
                        <div className="flex gap-1.5 overflow-x-auto">
                          {media.images.map((url) => {
                            const active = selectedImage === url;
                            return (
                              <button
                                key={url}
                                type="button"
                                onClick={() => setSelectedImage(active ? null : url)}
                                className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${
                                  active ? "border-orange-500" : "border-zinc-200"
                                }`}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={url} alt="" className="h-full w-full object-cover" />
                              </button>
                            );
                          })}
                        </div>
                      </>
                    ) : null}

                    {media.videoUrl ? (
                      <button
                        type="button"
                        onClick={() => setClipOn((value) => !value)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[11px] font-bold ${
                          clipOn
                            ? "border-orange-500 bg-orange-50 text-orange-700"
                            : "border-zinc-200 text-zinc-600"
                        }`}
                      >
                        <span className="material-icons text-base">
                          {clipOn ? "stop_circle" : "play_circle"}
                        </span>
                        {clipOn
                          ? "Clip affiché sur la vidéo (toucher pour arrêter)"
                          : "Afficher le clip du produit sur la vidéo"}
                      </button>
                    ) : null}

                    {presentError ? (
                      <p className="text-[10px] font-semibold text-red-600">{presentError}</p>
                    ) : null}
                  </div>

                  <div className="border-t border-zinc-100 p-3">
                    <button
                      type="button"
                      onClick={() => void savePresentation()}
                      disabled={presentBusy}
                      className="w-full rounded-xl bg-orange-500 py-2.5 text-xs font-extrabold text-white disabled:bg-zinc-300"
                    >
                      {presentBusy ? "Enregistrement…" : "Enregistrer la fiche"}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Annonce épinglée : texte court visible par tous les spectateurs */}
            {announceOpen ? (
              <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
                <div className="overflow-hidden rounded-2xl bg-white text-zinc-900">
                  <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                    <p className="text-xs font-extrabold">Annonce sur la vidéo</p>
                    <button
                      type="button"
                      onClick={() => setAnnounceOpen(false)}
                      aria-label="Fermer"
                    >
                      <span className="material-icons text-lg text-zinc-400">close</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 p-3">
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      Elle s&apos;affiche SUR la vidéo, pas dans les commentaires. Après validation,
                      faites-la glisser à l&apos;endroit que vous voulez.
                    </p>
                    <textarea
                      value={announceText}
                      onChange={(event) => setAnnounceText(event.target.value)}
                      rows={3}
                      maxLength={120}
                      placeholder="Ex. : Promo -20 % pendant 10 minutes…"
                      className="w-full resize-none rounded-xl border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-orange-400"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-zinc-400">{announceText.length}/120</span>
                      {announceError ? (
                        <span className="text-[10px] font-semibold text-red-600">{announceError}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex gap-2 border-t border-zinc-100 p-3">
                    <button
                      type="button"
                      onClick={() => void showAnnouncement()}
                      disabled={announceBusy}
                      className="flex-1 rounded-xl bg-orange-500 py-2.5 text-xs font-extrabold text-white disabled:bg-zinc-300"
                    >
                      {announceBusy ? "Publication…" : "Afficher sur la vidéo"}
                    </button>
                    {overlay ? (
                      <button
                        type="button"
                        onClick={() => {
                          void publishOverlay(null);
                          setAnnounceOpen(false);
                        }}
                        className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-bold text-zinc-600"
                      >
                        Retirer
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Feuille de sélection du produit (recherche dans la boutique) */}
            {pickerOpen ? (
              <div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/70 p-2">
                <div className="max-h-[78%] overflow-hidden rounded-2xl bg-white text-zinc-900">
                  <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                    <p className="text-xs font-extrabold">Présenter un produit</p>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(false)}
                      aria-label="Fermer"
                    >
                      <span className="material-icons text-lg text-zinc-400">close</span>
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

                  <div className="max-h-[46vh] overflow-y-auto px-2 pb-2">
                    <ProductPicker
                      products={products.filter((item) =>
                        item.name.toLowerCase().includes(pickerQuery.trim().toLowerCase()),
                      )}
                      selectedId={featured?.id ?? null}
                      onSelect={(productId) => {
                        void handleFeature(productId);
                        setPickerOpen(false);
                      }}
                    />
                  </div>

                  {featured ? (
                    <div className="border-t border-zinc-100 p-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleFeature(null);
                          setPickerOpen(false);
                        }}
                        className="w-full rounded-xl border border-zinc-200 py-2 text-[11px] font-bold text-zinc-600"
                      >
                        Retirer le produit présenté
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function ProductPicker({ products, selectedId, onSelect }) {
  if (products.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-4 text-center">
        <p className="text-xs font-semibold text-zinc-600">Aucun produit actif</p>
        <Link href="/my-shop" className="text-xs font-bold text-orange-600 hover:underline">
          Ajouter un produit à ma boutique
        </Link>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white">
      <header className="border-b border-zinc-100 px-3 py-2">
        <h2 className="text-sm font-bold text-zinc-900">Mes produits</h2>
        <p className="text-[11px] text-zinc-500">
          Touchez un produit pour le présenter à tous les spectateurs.
        </p>
      </header>

      <div className="max-h-64 space-y-1 overflow-y-auto p-2">
        {products.map((product) => {
          const selected = product.id === selectedId;
          return (
            <button
              key={product.id}
              type="button"
              onClick={() => onSelect(product.id)}
              className={`flex w-full items-center gap-2 rounded-xl p-2 text-left transition-colors ${
                selected ? "bg-orange-50 ring-1 ring-orange-300" : "hover:bg-zinc-50"
              }`}
            >
              <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-100">
                {product.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={product.image_url}
                    alt={product.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="material-icons flex h-full w-full items-center justify-center text-zinc-300">
                    image
                  </span>
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-zinc-900">
                  {product.name}
                </span>
                <span className="block text-[11px] text-zinc-500">
                  {priceLabel(product.price)} · {product.stock} en stock
                </span>
              </span>

              {selected && (
                <span className="material-icons text-base text-orange-500">check_circle</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}




