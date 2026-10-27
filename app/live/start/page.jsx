"use client";

/**
 * IBXpress – Live shopping : régie du vendeur (« Démarrer mon live »).
 *
 * 1. apercu camera AVANT de diffuser (permission demandee une seule fois) ;
 * 2. au demarrage : le serveur verifie que le compte est un VENDEUR VERIFIE et
 *    cree la session ; le jeton diffuseur est demande ensuite ;
 * 3. pendant le live : micro on/off, camera on/off, avant/arriere, 360p/720p,
 *    choix du produit presente (les spectateurs le voient instantanement) ;
 * 4. « Terminer » ferme la salle : plus personne ne recoit la video.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import MainLayout from "../../components/layout/MainLayout";
import FeaturedProductCard from "../../components/live/FeaturedProductCard";
import LiveChat from "../../components/live/LiveChat";
import LiveVideo from "../../components/live/LiveVideo";
import { useAuth } from "../../lib/AuthContext";
import {
  endLiveSession,
  featureLiveProduct,
  liveApi,
  loadLive,
  loadSellerProducts,
  requestLiveToken,
  startLiveSession,
} from "../../lib/live/client";
import { estimateDataUsageMb } from "../../lib/live/policy";
import { friendlyMediaError, useLiveRoom } from "../../lib/live/useLiveRoom";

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

  const previewRef = useRef(null);
  const previewStreamRef = useRef(null);

  const isLive = live?.status === "live";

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
    if (started.data.resumed) {
      setNotice("Un live était déjà en cours sur votre boutique : nous l'avons repris.");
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
    <MainLayout>
      <div className="mx-auto max-w-6xl px-3 py-5 sm:px-5">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-extrabold text-zinc-900 sm:text-2xl">
              <span className="material-icons text-orange-500">videocam</span>
              {isLive ? "Vous êtes en direct" : "Démarrer mon live"}
            </h1>
            <p className="text-sm text-zinc-500">
              {isLive
                ? "Présentez vos produits : les spectateurs voient le produit changer en direct."
                : "Vérifiez votre cadrage, donnez un titre, puis lancez la vente en direct."}
            </p>
          </div>

          {isLive && (
            <Link
              href={`/live/${live.id}`}
              className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
            >
              Voir ma page spectateur
            </Link>
          )}
        </header>

        {error ? (
          <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-700">
            {notice}
          </p>
        ) : null}
        {productsError ? (
          <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-700">
            {productsError}
          </p>
        ) : null}

        {!sellerChecked ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center">
            <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-orange-200 border-t-orange-500" />
            <p className="mt-3 text-sm font-semibold text-zinc-600">
              Vérification de votre compte vendeur…
            </p>
          </div>
        ) : sellerBlockedReason ? (
          <div className="mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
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
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-2xl bg-black">
              <video
                ref={previewRef}
                autoPlay
                muted
                playsInline
                className="aspect-video w-full object-contain"
              />
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4">
              <label className="block text-sm font-bold text-zinc-900" htmlFor="live-title">
                Titre du live
              </label>
              <input
                id="live-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                placeholder="Ex : Nouveaux arrivages — robes et sacs"
                className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
              />

              <ul className="mt-4 space-y-1.5 text-xs text-zinc-600">
                <li className="flex gap-2">
                  <span className="material-icons text-base text-emerald-500">check_circle</span>
                  Seuls les vendeurs vérifiés peuvent diffuser.
                </li>
                <li className="flex gap-2">
                  <span className="material-icons text-base text-emerald-500">check_circle</span>
                  Vous pourrez choisir le produit présenté à tout moment.
                </li>
                <li className="flex gap-2">
                  <span className="material-icons text-base text-emerald-500">check_circle</span>
                  Qualité 360p par défaut : environ {estimateDataUsageMb(10, 400)} Mo diffusés
                  pour 10 min.
                </li>
                <li className="flex gap-2">
                  <span className="material-icons text-base text-emerald-500">check_circle</span>
                  Autorisez la caméra et le micro quand le navigateur le demande.
                </li>
              </ul>

              <button
                type="button"
                onClick={handleStart}
                disabled={starting || title.trim().length < 3}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:bg-zinc-300"
              >
                <span className="material-icons text-base">sensors</span>
                {starting ? "Démarrage…" : "Démarrer le live"}
              </button>

              <p className="mt-2 text-center text-[11px] text-zinc-400">
                En diffusant, vous acceptez les conditions d&apos;utilisation d&apos;IBXpress.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-3">
              <LiveVideo
                title={live.title}
                status={room.status === "idle" ? "connecting" : room.status}
                error={room.error}
                isPublisher
                localVideoRef={room.localVideoRef}
                viewerCount={room.viewerCount}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={room.toggleMic}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
                    room.micEnabled
                      ? "bg-zinc-900 text-white"
                      : "bg-red-50 text-red-600 ring-1 ring-red-200"
                  }`}
                >
                  <span className="material-icons text-base">
                    {room.micEnabled ? "mic" : "mic_off"}
                  </span>
                  {room.micEnabled ? "Micro activé" : "Micro coupé"}
                </button>

                <button
                  type="button"
                  onClick={room.toggleCamera}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
                    room.cameraEnabled
                      ? "bg-zinc-900 text-white"
                      : "bg-red-50 text-red-600 ring-1 ring-red-200"
                  }`}
                >
                  <span className="material-icons text-base">
                    {room.cameraEnabled ? "videocam" : "videocam_off"}
                  </span>
                  {room.cameraEnabled ? "Caméra activée" : "Caméra coupée"}
                </button>

                <button
                  type="button"
                  onClick={room.switchCamera}
                  className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
                >
                  <span className="material-icons text-base">flip_camera_ios</span>
                  {room.facing === "user" ? "Caméra arrière" : "Caméra avant"}
                </button>

                <div className="flex items-center overflow-hidden rounded-xl border border-zinc-200">
                  {["360p", "720p"].map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => room.setVideoQuality(value)}
                      className={`px-3 py-2 text-xs font-bold ${
                        room.quality === value
                          ? "bg-orange-500 text-white"
                          : "bg-white text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      {value}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleEnd}
                  disabled={ending}
                  className="ml-auto rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:bg-zinc-300"
                >
                  {ending ? "Clôture…" : "Terminer le live"}
                </button>
              </div>

              <p className="text-[11px] text-zinc-500">
                {room.viewerCount} spectateur{room.viewerCount > 1 ? "s" : ""} · diffusion{" "}
                {room.quality} · environ{" "}
                {estimateDataUsageMb(10, room.quality === "720p" ? 1200 : 400)} Mo pour 10 min
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <FeaturedProductCard
                product={featured}
                onClear={() => handleFeature(null)}
                showBuy={false}
              />

              <ProductPicker
                products={products}
                selectedId={featured?.id ?? null}
                onSelect={handleFeature}
              />

              <LiveChat
                liveId={live.id}
                isSeller
                isAuthenticated
                liveStatus={live.status}
                pushedMessage={pushedMessage}
                deletedMessageId={deletedMessageId}
                fallbackPolling={room.fallbackPolling}
                className="max-h-[360px]"
              />
            </div>
          </div>
        )}
      </div>
    </MainLayout>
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




