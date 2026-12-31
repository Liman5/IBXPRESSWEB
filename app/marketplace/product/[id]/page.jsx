"use client";

import { useState, useEffect, useMemo } from "react";
import { AffiliateTools } from "../../../components/affiliate/Links";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import StarRating from "../../../components/marketplace/StarRating";
import ProductHighlight from "../../../components/marketplace/ProductHighlight";
import ProductCard from "../../../components/marketplace/ProductCard";
import HomeSections from "../../../components/marketplace/HomeSections";
import EmptyState from "../../../components/marketplace/EmptyState";
import ChatModal from "../../../components/marketplace/ChatModal";
import ProductReviews from "../../../components/marketplace/ProductReviews";
import SellerActions from "../../../components/marketplace/SellerActions";
import SellerDeliveryInfo from "../../../components/marketplace/SellerDeliveryInfo";
import PaymentBadges from "../../../components/marketplace/PaymentBadges";
import DynamicBadges from "../../../components/marketplace/DynamicBadges";
import { useAuth } from "../../../lib/AuthContext";
import { useMarketplaceCatalog } from "../../../lib/products/useMarketplaceCatalog";
import { fetchCatalogProductById } from "../../../lib/products/marketplaceCatalog";
import { blockerLabels } from "../../../lib/products/visibility";
import { useMarketplaceBanners } from "../../../lib/products/useMarketplaceBanners";
import { useFavoriteState } from "../../../lib/products/favorites";
import { usePageSections } from "../../../lib/pages/usePageSections";
import { useDisplayCurrency } from "../../../lib/useDisplayCurrency";
import { countryName } from "../../../lib/countryNames";
import { formatNumber } from "../../../lib/formatNumber";
import { variantStockOf } from "../../../lib/products/stock";

/** Initiales d'une boutique : évite une image cassée quand le logo est absent. */
function initialsOf(name) {
  if (!name) return "IB";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export default function ProductDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth() || {};
  /**
   * Prix affichés DANS LA DEVISE CHOISIE par l'utilisateur : le prix, le prix
   * barré, l'économie et les frais de livraison sont enregistrés en FCFA et
   * convertis ici.
   */
  const { money } = useDisplayCurrency();

  /**
   * SOURCE DE VÉRITÉ : le catalogue de la base. Un produit publié par un vendeur
   * (web ou mobile) est donc visible ici, avec ses images R2 et sa vidéo.
   *
   * Le catalogue ne contient QUE les produits publics (image + vendeur approuvé +
   * stock, voir `lib/products/visibility.js`).
   */
  const catalog = useMarketplaceCatalog();
  const catalogProduct = useMemo(
    () => catalog.products.find((item) => String(item.id) === String(id)) ?? null,
    [catalog.products, id]
  );

  /*
   * LIEN DIRECT D'UN PRODUIT DEVENU NON PUBLIC (rupture de stock, fiche sans
   * image, boutique suspendue) : on le relit par son identifiant au lieu
   * d'afficher « Produit introuvable ». La fiche reste consultable, marquée
   * indisponible, et les boutons d'achat sont désactivés.
   */
  const [fallback, setFallback] = useState(null);
  const [fallbackLoading, setFallbackLoading] = useState(false);

  useEffect(() => {
    if (!id || catalogProduct || catalog.loading) {
      if (catalogProduct) setFallback(null);
      return undefined;
    }

    let active = true;
    setFallbackLoading(true);
    void fetchCatalogProductById(String(id))
      .then((value) => {
        if (active) setFallback(value);
      })
      .catch(() => {
        if (active) setFallback(null);
      })
      .finally(() => {
        if (active) setFallbackLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, catalogProduct, catalog.loading]);

  const product = catalogProduct ?? fallback?.product ?? null;
  /** Produit public ? (les motifs sont affichés au vendeur et sur la fiche) */
  const publiclyVisible = catalogProduct ? true : (fallback?.publiclyVisible ?? true);
  const visibilityBlockers = catalogProduct ? [] : (fallback?.blockers ?? []);
  const seller = product ? (fallback?.seller ?? catalog.sellerOf(product.sellerId)) : null;

  /** Favori : conservé sur l'appareil (aucun envoi au serveur). */
  const favorite = useFavoriteState(id ? String(id) : "");

  /* ── Emplacement publicitaire de la FICHE PRODUIT ────────────────────────────
     Volontairement discret et placé APRÈS toutes les informations d'achat : une
     fiche produit ne doit jamais gêner l'achat. La composition vient de
     l'administration (`page_sections`, page « product »), avec un ciblage
     possible sur ce produit précis (`id`). ── */
  const bannerState = useMarketplaceBanners();
  const pageSections = usePageSections("product", id ?? "");
  const similar = useMemo(
    () =>
      product
        ? catalog.products
            .filter((item) => item.category === product.category && item.id !== product.id)
            .slice(0, 8)
        : [],
    [catalog.products, product]
  );

  const [mainImg, setMainImg] = useState(0);
  /**
   * IMAGE CHOISIE PAR L'ACHETEUR (produit à plusieurs images).
   * `null` tant que l'acheteur n'a pas choisi : la sélection devient alors
   * obligatoire avant l'achat, comme une variante. Un produit à UNE seule image
   * est choisi automatiquement (aucune action demandée).
   */
  const [selectedImage, setSelectedImage] = useState(null);
  const [qty, setQty] = useState(1);
  const [cartMsg, setCartMsg] = useState(null);
  const [imgErr, setImgErr] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  /** Défilement automatique du carrousel (activable côté vendeur, activé ici). */
  const [autoplay, setAutoplay] = useState(true);
  /** Variante sélectionnée par l'acheteur (couleur, taille…). */
  const [selectedVariant, setSelectedVariant] = useState(null);

  const images = product?.images?.length ? product.images : product?.image ? [product.image] : [];

  /**
   * Sélection d'une valeur d'option : on cherche la variante CORRESPONDANTE.
   * Le prix et le stock affichés sont alors ceux de cette déclinaison.
   */
  function selectOption(slot, value) {
    if (!product?.variants?.length) return;

    const current = selectedVariant ?? product.variants[0] ?? {};
    const wanted = { ...current, [`${slot}Value`]: value };

    const match =
      product.variants.find((variant) => variant[`${slot}Value`] === value) ?? current;

    // On conserve les autres choix de l'acheteur quand ils existent dans la variante.
    const merged = { ...match };
    for (const key of ["option1", "option2", "option3"]) {
      if (key !== slot && wanted[`${key}Value`] && match[`${key}Value`] === wanted[`${key}Value`]) {
        merged[`${key}Value`] = wanted[`${key}Value`];
      }
    }
    setSelectedVariant(merged);
  }

  // Carrousel : défilement automatique piloté par le vendeur (products.carousel_autoplay).
  useEffect(() => {
    if (!product || product.carouselAutoplay === false) return;
    if (images.length <= 1) return;
    if (!autoplay) return;

    const timer = setInterval(() => {
      setMainImg((current) => (current + 1) % images.length);
    }, 4500);

    return () => clearInterval(timer);
  }, [product, images.length, autoplay]);

  // Réinitialise l'index quand on change de produit.
  useEffect(() => {
    setMainImg(0);
    setSelectedImage(null);
    setImgErr(false);
  }, [id]);

  /**
   * Compteur de vues réel : une seule fois par produit et par session de
   * navigation (le chiffre affiché au vendeur est donc fiable).
   */
  useEffect(() => {
    if (!product || !id) return;

    const key = `ibx_viewed_${id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Sans stockage de session, on compte quand même (dégradation acceptable).
    }

    void fetch(`/api/products/${id}/view`, { method: "POST" }).catch(() => {
      // Le comptage ne doit jamais gêner la navigation.
    });
  }, [id, product]);

  useEffect(()=>{if(!product?.id)return;const t=setTimeout(()=>{if(!document.hidden)void import("../../../components/benefits/Smart").then(m=>m.signal("view",product.id,"detail")).catch(()=>{})},4000);return()=>clearTimeout(t)},[product?.id]);
  // Track this product in recently viewed
  useEffect(() => {
    if (!product) return;
    try {
      const prev = JSON.parse(localStorage.getItem("ibx_recent") || "[]");
      const updated = [product.id, ...prev.filter((i) => i !== product.id)].slice(0, 10);
      localStorage.setItem("ibx_recent", JSON.stringify(updated));
    } catch {
      // ignore
    }
  }, [product]);

  /** Libellé lisible d'une variante du catalogue (slotName/slotValue). */
  const variantLabelOf = (variant) => {
    if (!variant) return null;
    const parts = [];
    for (let slot = 1; slot <= 3; slot += 1) {
      const name = variant[`option${slot}Name`];
      const value = variant[`option${slot}Value`];
      if (name && value) parts.push(`${name} ${value}`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  /**
   * Stock affiché et vendable.
   * MÊME RÈGLE que le mobile (voir `lib/products/stock.js`) : quand le vendeur ne
   * ventile pas son stock par variante, on retombe sur le stock du produit au lieu
   * d'annoncer une rupture qui n'existe pas.
   */
  const stockFor = (variant) =>
    variant
      ? variantStockOf(variant, product?.stock ?? 0, product?.variants ?? [])
      : (product?.totalStock ?? product?.stock ?? 0);

  const addToCart = () => {
    if (!product) return false;

    /* Produit retiré des listes publiques (sans image, boutique suspendue,
       rupture) : l'achat reste bloqué, même depuis un lien direct. */
    if (!publiclyVisible) {
      setCartMsg("Ce produit n'est plus disponible à la vente.");
      setTimeout(() => setCartMsg(null), 2500);
      return false;
    }

    /*
     * IMAGE : dès qu'il y a plusieurs photos, l'acheteur DOIT choisir celle qu'il
     * commande (même règle que les variantes). Une seule image = choix automatique.
     */
    const imageChoice =
      images.length > 1 ? selectedImage : (images[0] ?? null);
    if (images.length > 1 && !imageChoice) {
      setCartMsg("Choisissez une option : sélectionnez l'image du produit.");
      setTimeout(() => setCartMsg(null), 2500);
      return false;
    }

    /* Produit AVEC variantes : combinaison obligatoire, active et en stock. */
    if (product.variants?.length > 0) {
      if (!selectedVariant?.id) {
        setCartMsg("Choisissez la taille, la couleur ou l'option souhaitée.");
        setTimeout(() => setCartMsg(null), 2500);
        return false;
      }
      if (stockFor(selectedVariant) <= 0) {
        setCartMsg("Cette combinaison est en rupture de stock.");
        setTimeout(() => setCartMsg(null), 2500);
        return false;
      }
    }

    try {
      const cart = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
      /* Deux variantes du même produit = DEUX lignes distinctes. */
      const lineId = selectedVariant?.id ? `${product.id}::${selectedVariant.id}` : product.id;
      const idx = cart.findIndex((i) => (i.lineId ?? i.id) === lineId);

      if (idx >= 0) {
        cart[idx].qty = (cart[idx].qty || 1) + qty;
      } else {
        cart.push({
          ...product,
          lineId,
          qty,
          /* Prix réel de la combinaison (le serveur revalidera au checkout). */
          price: selectedVariant?.price ?? product.price,
          variantId: selectedVariant?.id ?? null,
          variantLabel: variantLabelOf(selectedVariant),
          variantSku: selectedVariant?.sku ?? null,
          /* Image commandée : URL exacte, conservée jusqu'à la commande. */
          selectedImage: imageChoice,
        });
      }
      localStorage.setItem("ibx_cart", JSON.stringify(cart));
      window.dispatchEvent(new Event("cart-updated"));
      setCartMsg("Added to cart!");
      setTimeout(() => setCartMsg(null), 2000);
      return true;
    } catch {
      setCartMsg("Error. Try again.");
      return false;
    }
  };

  // Catalogue en cours de lecture : on patiente au lieu d'afficher
  // « Produit introuvable » alors que la fiche arrive juste après.
  if (!product && (catalog.loading || fallbackLoading)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <span className="material-icons text-4xl text-orange-500 animate-spin" aria-hidden="true">
          progress_activity
        </span>
        <p className="text-sm text-gray-500">Chargement du produit…</p>
      </div>
    );
  }

  if (!product) {
    return (
      <EmptyState
        icon="search_off"
        title="Produit introuvable"
        description="Ce produit n'existe pas ou a été retiré de la boutique."
        actionLabel="Voir les produits"
        href="/dashboard"
      />
    );
  }

  const savings = product.originalPrice > product.price
    ? (product.originalPrice - product.price).toFixed(2)
    : null;

  /**
   * Achat possible : produit PUBLIC et stock disponible pour la combinaison
   * choisie. Un produit devenu non public reste consultable par lien direct,
   * mais « Ajouter au panier » / « Acheter maintenant » sont désactivés.
   */
  const purchasable = publiclyVisible && stockFor(selectedVariant) > 0;

  /**
   * Référence affichable. Le vendeur ne renseigne pas toujours de SKU : on
   * affiche alors la MÊME référence dérivée que l'application mobile (les 8
   * premiers caractères de l'identifiant). L'acheteur voit donc une référence
   * identique sur le web et sur le téléphone — et non un tiret.
   */
  const reference = product.sku || String(product.id).slice(0, 8).toUpperCase();

  return (
    <div className="space-y-10">

      {/* Breadcrumb */}
      <nav className="text-xs text-gray-400 flex items-center gap-1 flex-wrap">
        <Link href="/dashboard" className="hover:text-orange-500 transition-colors">Home</Link>
        <span aria-hidden="true" className="material-icons text-xs">chevron_right</span>
        <Link href={`/dashboard?q=${product.category}`} className="hover:text-orange-500 transition-colors">{product.category}</Link>
        <span aria-hidden="true" className="material-icons text-xs">chevron_right</span>
        <span className="text-gray-600 font-medium line-clamp-1">{product.name}</span>
      </nav>

      {/* Main layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 xl:gap-12">

        {/* ── LEFT: Images ── */}
        <div className="space-y-3">
          {/* Main image */}
          <div className="relative aspect-square bg-gray-50 rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
            {images.length > 0 ? (
              <img
                src={imgErr ? "https://placehold.co/600x600/f3f4f6/9ca3af?text=No+Image" : images[mainImg]}
                alt={product.name}
                className="w-full h-full object-contain p-4"
                onError={() => setImgErr(true)}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-gray-300">
                <span className="material-icons text-4xl" aria-hidden="true">image</span>
                <span className="text-xs">Aucune image fournie par le vendeur</span>
              </div>
            )}
            {product.discount > 0 && (
              <span className="absolute top-3 left-3 bg-red-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow">
                -{product.discount}%
              </span>
            )}
            {seller?.isLive && (
              <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-red-600 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-full shadow">
                <span className="w-2 h-2 rounded-full bg-white animate-livePing" />
                LIVE
              </div>
            )}
          </div>

          {/* Thumbnail strip — carrousel : navigation manuelle + autoplay réglable */}
          {images.length > 1 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-gray-400">
                  {images.length} images · {mainImg + 1}/{images.length}
                  {selectedImage ? null : (
                    <span className="ml-2 font-bold text-orange-600">
                      Choisissez l&apos;image à commander
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setAutoplay((current) => !current)}
                  className="flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-orange-600 transition-colors"
                  title="Activer ou désactiver le défilement automatique"
                >
                  <span className="material-icons text-sm" aria-hidden="true">
                    {autoplay ? "pause_circle" : "play_circle"}
                  </span>
                  {autoplay ? "Défilement auto" : "Défilement manuel"}
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                {images.map((img, i) => {
                  const chosen = selectedImage === img;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        /* Choisir l'image = la sélectionner ET l'afficher. */
                        setMainImg(i);
                        setSelectedImage(img);
                      }}
                      title={chosen ? "Image choisie" : "Choisir cette image"}
                      className={`relative flex-shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 transition-all ${
                        chosen
                          ? "border-orange-500 shadow"
                          : mainImg === i
                            ? "border-orange-300"
                            : "border-gray-200 hover:border-orange-300"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img} alt={`Image ${i + 1}`} className="w-full h-full object-cover" />
                      {chosen ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                          <span
                            className="material-icons text-white text-lg"
                            aria-hidden="true"
                          >
                            check_circle
                          </span>
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Vidéo de démonstration (URL publique du produit) */}
          {product.videoUrl && (
            <div className="rounded-2xl overflow-hidden border border-gray-100 bg-black/5">
              <video
                src={product.videoUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-80 bg-black"
              />
              <p className="px-3 py-2 text-[11px] text-gray-500">
                Vidéo de démonstration
                {product.videoDurationSeconds
                  ? ` · ${Math.round(product.videoDurationSeconds)} s`
                  : ""}
              </p>
            </div>
          )}
        </div>

        {/* ── RIGHT: Info ── */}
        <div className="space-y-5">

          {/* Category chip */}
          <span className="inline-block text-xs font-semibold text-orange-500 bg-orange-50 px-3 py-1 rounded-full">
            {product.category}
          </span>

          {/* Produit retiré des listes publiques (rupture, sans image, boutique
              suspendue) : explication claire au lieu d'une erreur 404. */}
          {!publiclyVisible && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <p className="font-bold">
                {visibilityBlockers.includes("stock")
                  ? "Rupture de stock"
                  : "Ce produit n'est plus proposé publiquement"}
              </p>
              <p className="mt-0.5 text-xs text-red-600">
                {blockerLabels(visibilityBlockers).join(" · ") || "Produit indisponible"} — les
                boutons d&apos;achat sont désactivés.
              </p>
            </div>
          )}

          {/* Bandeaux dynamiques (promotion, livraison offerte, stock faible…) :
              même effet que la vitrine, sans fond. */}
          {Array.isArray(product.badges) && product.badges.length > 0 && (
            <DynamicBadges product={product} size="lg" />
          )}

          {/* Title + favori */}
          <div className="flex items-start gap-3">
            <h1 className="flex-1 text-xl sm:text-2xl font-bold text-gray-900 leading-snug">
              {product.name}
            </h1>
            <button
              type="button"
              onClick={() => favorite.toggle()}
              title={favorite.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              aria-label={favorite.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              aria-pressed={favorite.favorite}
              className={`shrink-0 flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                favorite.favorite
                  ? "border-red-200 bg-red-50 text-red-500"
                  : "border-gray-200 bg-white text-gray-400 hover:text-red-500"
              }`}
            >
              <span className="material-icons text-xl" aria-hidden="true">
                {favorite.favorite ? "favorite" : "favorite_border"}
              </span>
            </button>
          </div>
          <a href={"/coupons?product="+product.id} className="font-semibold text-orange-700">Voir les coupons pour ce produit →</a>
          <AffiliateTools product={product.id} />

          {/* Note et ventes */}
          <div className="flex items-center gap-3 flex-wrap">
            {product.reviewCount > 0 ? (
              <StarRating rating={product.rating} count={product.reviewCount} size="sm" />
            ) : (
              /* Aucun avis : aucune note inventée, on l'indique. */
              <span className="text-xs text-gray-400">Aucun avis pour le moment</span>
            )}
            <span className="text-xs text-gray-400">·</span>
            <span className="text-xs text-gray-500 font-medium">{formatNumber(product.sold)} vendu(s)</span>
          </div>

          {/* Highlight ticker */}
          <ProductHighlight highlights={product.highlights} interval={2800} />

          {/* Variantes : le vendeur définit ses propres options (couleur, taille…) */}
          {product.variants?.length > 0 && (
            <div className="space-y-3">
              {["option1", "option2", "option3"].map((slot) => {
                const name = product.variants.find((variant) => variant[`${slot}Name`])?.[`${slot}Name`];
                const values = [
                  ...new Set(
                    product.variants
                      .map((variant) => variant[`${slot}Value`])
                      .filter((value) => Boolean(value)),
                  ),
                ];
                if (!name || values.length === 0) return null;

                return (
                  <div key={slot}>
                    <p className="text-xs font-semibold text-gray-600 mb-1.5">{name}</p>
                    <div className="flex flex-wrap gap-2">
                      {values.map((value) => {
                        const active = selectedVariant?.[`${slot}Value`] === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => selectOption(slot, value)}
                            className={`text-xs font-semibold px-3 py-1.5 rounded-xl border transition-colors ${
                              active
                                ? "border-orange-500 bg-orange-50 text-orange-700"
                                : "border-gray-200 text-gray-600 hover:border-orange-300"
                            }`}
                          >
                            {value}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Attributs du produit (matière, capacité… définis par le vendeur) */}
          {product.attributes && Object.keys(product.attributes).length > 0 && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-gray-100 pt-3">
              {Object.entries(product.attributes).map(([key, value]) => (
                <div key={key} className="flex gap-2 text-xs">
                  <dt className="text-gray-400 capitalize">{key.replace(/_/g, " ")}</dt>
                  <dd className="text-gray-700 font-medium">{String(value)}</dd>
                </div>
              ))}
            </dl>
          )}

          {/* Price block */}
          <div className="bg-gray-50 rounded-2xl p-4 space-y-1">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl font-extrabold text-gray-900">
                {money(selectedVariant?.price ?? product.price, product.currency)}
              </span>
              {product.originalPrice > product.price && (
                <span className="text-base text-gray-400 line-through">
                  {money(product.originalPrice, product.currency)}
                </span>
              )}
              {savings && (
                <span className="text-sm font-bold text-green-600 bg-green-50 px-2.5 py-1 rounded-full">
                  Économie {money(savings, product.currency)}
                </span>
              )}
            </div>
            {/* Stock : celui de la variante choisie lorsque le produit en a */}
            {(() => {
              const stock = stockFor(selectedVariant);
              return (
                <p className={`text-sm font-semibold ${stock > 10 ? "text-green-600" : stock > 0 ? "text-amber-600" : "text-red-600"}`}>
                  {stock > 10
                    ? "✓ In stock"
                    : stock > 0
                    ? `⚠ Plus que ${stock} disponible(s) !`
                    : "✗ Out of stock"}
                </p>
              );
            })()}
          </div>

          {/* Quantity selector */}
          <div className="flex items-center gap-3">
            <label className="text-sm font-semibold text-gray-700">Quantity:</label>
            <div className="flex items-center border border-gray-200 rounded-xl overflow-hidden shadow-sm">
              <button
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors text-lg font-bold"
                aria-label="Decrease quantity"
              >−</button>
              <span className="w-10 h-9 flex items-center justify-center text-sm font-bold text-gray-900 border-x border-gray-200">{qty}</span>
              <button
                onClick={() => setQty((q) => Math.min(Math.max(stockFor(selectedVariant), 1), q + 1))}
                className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors text-lg font-bold"
                aria-label="Increase quantity"
              >+</button>
            </div>
          </div>

          {/* CTA buttons */}
          <div className="flex gap-3 flex-wrap">
            <button
              onClick={addToCart}
              disabled={!purchasable}
              className="flex-1 min-w-[140px] flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-200 disabled:cursor-not-allowed text-white font-bold py-3 px-5 rounded-2xl shadow-sm transition-all duration-150 active:scale-95"
            >
              <span aria-hidden="true" className="material-icons text-sm">add_shopping_cart</span>
              {cartMsg || "Ajouter au panier"}
            </button>
            <button
              disabled={!purchasable}
              onClick={() => {
                // « Buy Now » ajoute la quantité choisie au panier puis ouvre le
                // panier. La navigation n'a lieu QUE si l'ajout a réussi : sans
                // variante choisie, le client reste sur la fiche et voit le message.
                if (addToCart()) router.push("/cart");
              }}
              className="flex-1 min-w-[140px] flex items-center justify-center gap-2 bg-gray-900 hover:bg-gray-700 disabled:bg-gray-200 disabled:cursor-not-allowed text-white font-bold py-3 px-5 rounded-2xl shadow-sm transition-all duration-150 active:scale-95"
            >
              <span aria-hidden="true" className="material-icons text-sm">bolt</span>
              Acheter maintenant
            </button>
          </div>

          {/* Contact seller */}
          {seller && (
            <button
              onClick={() => setChatOpen(true)}
              className="w-full flex items-center justify-center gap-2 border-2 border-orange-400 text-orange-600 font-bold py-2.5 px-5 rounded-2xl hover:bg-orange-50 transition-colors text-sm"
            >
              <span className="material-icons text-base" aria-hidden="true">chat</span>
              Contacter le vendeur
            </button>
          )}

          {/* Frais et délai du produit (valeurs renseignées par le vendeur) */}
          <div className="bg-blue-50 rounded-2xl p-4 space-y-2.5 text-sm">
            <div className="flex items-center gap-2 text-gray-700">
              <span className="material-icons text-blue-500 text-base" aria-hidden="true">local_shipping</span>
              <span>
                <strong>Livraison :</strong>{" "}
                {product.freeShipping ? (
                  <span className="text-green-600 font-semibold">Offerte</span>
                ) : product.shippingCost > 0 ? (
                  <span className="text-gray-600">
                    {money(product.shippingCost, product.currency)}
                  </span>
                ) : (
                  <span className="text-gray-600">Selon la destination (voir ci-dessous)</span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 text-gray-700">
              <span className="material-icons text-blue-500 text-base" aria-hidden="true">schedule</span>
              <span>
                <strong>Délai annoncé :</strong>{" "}
                {product.deliveryDays ? `${product.deliveryDays} jour(s)` : "non précisé par le vendeur"}
              </span>
            </div>
            {seller?.country && (
              <div className="flex items-center gap-2 text-gray-700">
                <span className="material-icons text-blue-500 text-base" aria-hidden="true">storefront</span>
                <span>
                  <strong>Expédié depuis :</strong> {countryName(seller.country) ?? seller.country}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* ── Description du produit ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4">
          Description du produit
        </h2>
        {product.description ? (
          <div className="prose prose-sm max-w-none text-gray-700 whitespace-pre-line leading-relaxed">
            {product.description}
          </div>
        ) : (
          <p className="text-sm text-gray-400">
            Le vendeur n&apos;a pas encore renseigné de description pour ce produit.
          </p>
        )}

        {/* Informations essentielles regroupées : le vendeur, les délais et la
            disponibilité, pour que l'acheteur décide sans chercher. */}
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-5 text-xs">
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Vendeur</dt>
            <dd className="font-semibold text-gray-800">
              {seller ? (
                <Link href={`/dashboard/vendor/${seller.id}`} className="hover:text-orange-600">
                  {seller.name}
                </Link>
              ) : (
                "IBXpress"
              )}
            </dd>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Délai de livraison</dt>
            <dd className="font-semibold text-gray-800">
              {product.deliveryDays ? `${product.deliveryDays} jour(s)` : "À confirmer"}
            </dd>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Frais de livraison</dt>
            <dd className="font-semibold text-gray-800">
              {product.freeShipping
                ? "Offerts"
                : product.shippingCost > 0
                  ? money(product.shippingCost, product.currency)
                  : "Selon la zone"}
            </dd>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Disponibilité</dt>
            <dd className="font-semibold text-gray-800">
              {product.totalStock > 0 ? `${product.totalStock} en stock` : "Rupture de stock"}
            </dd>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Catégorie</dt>
            <dd className="font-semibold text-gray-800">
              {product.category}
              {product.subcategory ? ` · ${product.subcategory}` : ""}
            </dd>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <dt className="text-gray-500 mb-0.5">Référence</dt>
            <dd className="font-semibold text-gray-800" title={product.sku ? "Référence du vendeur" : "Référence IBXpress (le vendeur n'a pas renseigné de SKU)"}>
              {reference}
            </dd>
          </div>
        </dl>

        {/* Livraison RÉELLE du vendeur : délais, zones, international, COD… */}
        <div className="mt-5 border-t border-gray-100 pt-4">
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">
            Livraison proposée par le vendeur
          </h3>
          {seller ? (
            <SellerDeliveryInfo sellerId={seller.id} />
          ) : (
            <p className="text-xs text-gray-500">
              Les options de livraison seront précisées au moment de la commande.
            </p>
          )}
        </div>
      </section>

      {/* ── Avis des acheteurs (note du produit) ── */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <ProductReviews productId={product.id} />
      </section>


      {/* ── Seller info card ── */}
      {seller && (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4">Vendu par</h2>
          <div className="flex items-start gap-4 flex-wrap">
            {/* Logo réel dans un conteneur relatif : le badge « vérifié » vient se
                poser en bas à droite, comme sur la vitrine d'origine. */}
            <div className="relative flex-shrink-0">
              {seller.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={seller.logo}
                  alt={seller.name}
                  className="w-14 h-14 rounded-full object-cover border-2 border-white shadow-sm bg-white"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <span className="w-14 h-14 rounded-full bg-orange-100 text-orange-700 font-extrabold text-lg flex items-center justify-center">
                  {initialsOf(seller.name)}
                </span>
              )}
              {seller.verified && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 bg-blue-500 rounded-full w-5 h-5 flex items-center justify-center shadow"
                  title="Vendeur vérifié"
                >
                  <span aria-hidden="true" className="material-icons text-white text-[13px]">
                    verified
                  </span>
                </span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-gray-900">{seller.name}</span>
                {seller.verified && (
                  <span className="flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                    <span aria-hidden="true" className="material-icons text-[13px]">verified</span>
                    Vérifié
                  </span>
                )}
                {seller.isLive && (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-white bg-red-600 px-2 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    EN DIRECT
                  </span>
                )}
              </div>

              {/* Slogan et localisation saisis par le vendeur dans « Ma boutique ». */}
              {seller.tagline && <p className="text-xs text-gray-600 mt-0.5">{seller.tagline}</p>}
              {seller.location && (
                <p className="text-[11px] text-gray-400 flex items-center gap-1">
                  <span className="material-icons text-[13px]">place</span>
                  {seller.location}
                </p>
              )}

              {seller.rating > 0 && <StarRating rating={seller.rating} size="xs" />}
              <div className="flex gap-4 mt-2 flex-wrap text-xs text-gray-500">
                <span><strong className="text-gray-800">{formatNumber(seller.sales)}</strong> ventes</span>
                <span><strong className="text-gray-800">{formatNumber(seller.followers)}</strong> abonnés</span>
                <span><strong className="text-gray-800">{seller.productCount}</strong> produits</span>
                {seller.responseTime && (
                  <span>Réponse : <strong className="text-gray-800">{seller.responseTime}</strong></span>
                )}
                {seller.joinedDate && (
                  <span>
                    Depuis{" "}
                    <strong className="text-gray-800">
                      {new Date(seller.joinedDate).toLocaleDateString("fr-FR", {
                        month: "long",
                        year: "numeric",
                      })}
                    </strong>
                  </span>
                )}
              </div>

              {/* S'abonner au vendeur / le noter (tables migration 41). */}
              <div className="mt-3">
                <SellerActions sellerId={seller.id} />
              </div>

              {/* Moyens de paiement acceptés, avec les marques réelles. */}
              {seller.payments && Object.values(seller.payments).some(Boolean) && (
                <div className="mt-3">
                  <p className="text-[11px] font-semibold text-gray-500 mb-1.5">
                    Moyens de paiement acceptés
                  </p>
                  <PaymentBadges payments={seller.payments} />
                </div>
              )}
            </div>
            <Link
              href={`/dashboard/vendor/${seller.id}`}
              className="text-sm font-semibold text-orange-500 border border-orange-200 px-4 py-2 rounded-xl hover:bg-orange-50 transition-colors flex-shrink-0"
            >
              Voir la boutique →
            </Link>
          </div>

          {/* LIVE section */}
          {seller.isLive && seller.liveUrl && (
            <div className="mt-4 bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <span className="w-3 h-3 rounded-full bg-red-500 animate-livePing" />
                <div>
                  <p className="text-sm font-bold text-red-700">Seller is LIVE right now!</p>
                  <p className="text-xs text-red-500">Exclusive live deals available</p>
                </div>
              </div>
              <a
                href={seller.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-sm font-bold px-4 py-2 rounded-xl transition-colors"
              >
                <span aria-hidden="true" className="material-icons text-base">live_tv</span>
                Watch Live
              </a>
            </div>
          )}
        </section>
      )}

      {/* ── PRODUITS RECOMMANDÉS : placés APRÈS toutes les autres informations ── */}
      {/* ── Emplacement publicitaire de la fiche produit (après l'achat) ── */}
      {pageSections.sections.length > 0 && (
        <HomeSections
          sections={pageSections.sections}
          bannersAt={bannerState.bannersAt}
          products={catalog.products}
          sellers={catalog.sellers}
          categories={[]}
          sponsoredIds={bannerState.sponsoredProductIds}
          isDemo={catalog.isDemo}
          categoryImages={pageSections.categoryImages}
        />
      )}

      {similar.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-4">
            <span aria-hidden="true" className="material-icons text-orange-500">recommend</span>
            <h2 className="text-base font-bold text-gray-900">Produits recommandés pour vous</h2>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
            {similar.map((p) => (
              <div key={p.id} className="flex-shrink-0 w-44">
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Chat modal */}
      {seller && (
        <ChatModal
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          currentUserId={user?.uid || user?.id || null}
          sellerId={seller.id}
          sellerName={seller.name}
          productId={product.id}
          productName={product.name}
          productVariantId={selectedVariant?.id ?? null}
          selectedImage={images[mainImg] ?? images[0] ?? null}
        />
      )}
    </div>
  );
}
