"use client";
import SmartCenter from "../components/SmartCenter";
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useCallback } from "react";
import { orderDeliveryStatusLabel } from "../lib/orders/deliveryWording";
import { useAuth } from "../lib/AuthContext";
import { cancelSellerOrder as cancelSellerOrderRequest } from "../lib/orders/orderActionsClient";
import { deliveryApiFetch, formatApiDetails, orderDeliveryQuoteAction } from "../lib/delivery/clientApi";
import MainLayout from "../components/layout/MainLayout";
import AiListingPanel from "../components/ai/AiListingPanel";
import AiSellerAssistantPanel from "../components/ai/AiSellerAssistantPanel";
import { applyListingFields } from "../lib/ai/listingApply";
import SellerDeliverySettings from "../components/delivery/SellerDeliverySettings";
import SellerShipmentsPanel from "../components/delivery/SellerShipmentsPanel";
import SellerDeliveryTeamPanel from "../components/delivery/SellerDeliveryTeamPanel";
import ProductImageField from "../components/storage/ProductImageField";
import { CATEGORIES } from "../lib/mockMarketplace";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { useSellerProducts } from "../lib/products/useSellerProducts";
import { totalStockOf } from "../lib/products/stock";
import { blockerLabels, publicationBlockers } from "../lib/products/visibility";
import SellerCampaignPanel from "../components/seller/SellerCampaignPanel";
import ChatWorkspace from "../components/chat/ChatWorkspace";
import LiveButton from "../components/live/LiveButton";
import { useToast } from "../components/ui/Toast";
import { getAccessToken } from "../lib/delivery/clientApi";
import { openConversation } from "../lib/chat/client";
import { useChatUnread } from "../lib/chat/useChat";
import { saveShop, loadShop } from "../lib/seller/shopClient";
import {
  fetchProductIndicators,
  fetchSellerOrders,
  fetchSellerStats,
} from "../lib/orders/sellerStatsClient";

const PRODUCT_CATEGORIES = CATEGORIES.filter((c) => c.value !== "All").map((c) => c.value);

const DELIVERY_TRANSITIONS = {
  paid:        { next: "preparing",   label: "Commencer preparation", icon: "inventory_2",     color: "bg-yellow-500" },
  preparing:   { next: "shipped",     label: "Marquer en livraison",       icon: "local_shipping",  color: "bg-purple-500" },
  shipped:     { next: "in_delivery", label: "Demarrer la livraison", icon: "delivery_dining", color: "bg-cyan-500"   },
  in_delivery: { next: "delivered",   label: "Marquer Livre",         icon: "inventory",       color: "bg-green-500"  },
};

/**
 * STATUTS DE COMMANDE – couleurs et libellés UNIQUES (mêmes que le mobile :
 * `src/features/orders/orderStatus.ts`).
 *   Livrée → vert · Annulée → rouge · En attente → ambre
 *   Confirmée → bleu · Expédiée → violet · Payée → bleu clair
 */
const STATUS_LABELS = {
  pending: "En attente",
  paid: "Payée",
  preparing: "En préparation",
  processing: "En traitement",
  shipped: "Expédiée",
  in_delivery: "En livraison",
  delivered: "Livrée",
  confirmed: "Confirmée",
  cancelled: "Annulée",
  refunded: "Remboursée",
  ready_for_pickup: "Prête à retirer",
  picked_up: "Récupérée",
  paused: "Masqué du marché",
};

const STATUS_BADGES = {
  active: "bg-green-100 text-green-700",
  out_of_stock: "bg-red-100 text-red-700",
  paused: "bg-gray-100 text-gray-600",
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-sky-100 text-sky-700",
  preparing: "bg-sky-100 text-sky-700",
  processing: "bg-sky-100 text-sky-700",
  shipped: "bg-violet-100 text-violet-700",
  in_delivery: "bg-violet-100 text-violet-700",
  delivered: "bg-green-100 text-green-700",
  confirmed: "bg-blue-100 text-blue-700",
  cancelled: "bg-red-100 text-red-700",
  refunded: "bg-red-100 text-red-700",
  ready_for_pickup: "bg-blue-100 text-blue-700",
  picked_up: "bg-green-100 text-green-700",
};

const NAV_ITEMS = [
  { id: "overview",  icon: "dashboard",    label: "Tableau de bord" },
  { id: "assistant", icon: "auto_awesome", label: "Assistant IA"      },
  { id: "products",  icon: "inventory_2",  label: "Produits"        },
  { id: "orders",    icon: "receipt_long", label: "Commandes"       },
  // ⚠️ Onglet « Messages » RETIRÉ : la messagerie principale (/messages) existe.
  // Le panneau reste accessible via « Contacter le client » — routes et données intactes.
  { id: "shipments", icon: "local_shipping", label: "Livraisons"    },
  { id: "delivery",  icon: "settings_suggest", label: "Param. livraison" },
  { id: "analytics", icon: "analytics",    label: "Analytics"       },
  { id: "settings",  icon: "settings",     label: "Parametres"      },
];

/** Statuts pour lesquels une annulation reste possible (le reste est figé). */
const CANCELLABLE_STATUSES = ["pending", "paid", "preparing", "processing", "confirmed", "shipped", "in_delivery"];

const EMPTY_FORM   = { title: "", category: "Electronics", price: "", stock: "", description: "", image: "", freeShipping: false, deliveryDays: 5,
  sku: "", subcategory: "", oldPrice: "", shippingCost: "0", weightKg: "", carouselAutoplay: true,
  attributes: [], variants: [] };
const SETTINGS_KEY = "ibx_seller_settings";

/** Coup de pouce saisie : noms d'options proposés (le vendeur reste libre). */
const OPTION_NAME_SUGGESTIONS = ["Couleur", "Taille", "Pointure", "Capacité", "Mémoire", "Modèle", "Matière"];

export default function SellerDashboardPage() {
  const { user } = useAuth() || {};
  /**
   * Prix affichés dans la devise choisie (les produits sont enregistrés en FCFA) :
   * un vendeur qui a choisi le dollar voit « 8,02 $ » au lieu de « 5 000 FCFA ».
   * La SAISIE des prix reste en FCFA, avec son libellé explicite.
   */
  const { money } = useDisplayCurrency();
  const [activeTab, setActiveTab] = useState("overview");
  useEffect(()=>{if(new URLSearchParams(location.search).has("missionId"))setActiveTab("shipments")},[]);

  /* products — SOURCE DE VÉRITÉ : l'API + la base (plus de localStorage) */
  const sellerProducts = useSellerProducts();
  const products = useMemo(
    () =>
      sellerProducts.products.map((row) => ({
        ...row,
        id: String(row.id),
        title: row.name,
        price: Number(row.price),
        stock: Number(row.stock ?? 0),
        /* Stock RÉEL : somme des variantes quand le vendeur les ventile. */
        totalStock: totalStockOf(Number(row.stock ?? 0), row.variants ?? []),
        /*
         * MOTIFS DE NON-PUBLICATION : le vendeur voit toujours ses produits ici,
         * mais doit savoir pourquoi l'un d'eux n'apparaît pas dans le marketplace
         * (mêmes règles que la fiche publique : `lib/products/visibility.js`).
         */
        visibilityBlockers: publicationBlockers(
          {
            image: row.image_url || (Array.isArray(row.images) ? row.images[0] : "") || "",
            stock: Number(row.stock ?? 0),
            variants: row.variants ?? [],
          },
          null
        ),
        status:
          row.is_active === false
            ? "paused"
            : totalStockOf(Number(row.stock ?? 0), row.variants ?? []) > 0
              ? "active"
              : "out_of_stock",
        image: row.image_url || (Array.isArray(row.images) ? row.images[0] : "") || "",
        oldPrice: row.old_price,
        sku: row.sku,
        subcategory: row.subcategory,
        deliveryDays: row.delivery_days ?? 5,
        freeShipping: row.free_shipping === true,
        shippingCost: row.shipping_cost ?? 0,
        // Poids unitaire : sert au calcul du supplément au kilo de la livraison.
        weightKg: row.weight_kg ?? null,
        carouselAutoplay: row.carousel_autoplay !== false,
        attributes: row.attributes ?? {},
        isActive: row.is_active !== false,
        variants: row.variants ?? [],
      })),
    [sellerProducts.products],
  );

  /* product modal */
  const [showModal,    setShowModal]    = useState(false);
  const [editTarget,   setEditTarget]   = useState(null);
  const [form,         setForm]         = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving,       setSaving]       = useState(false);
  const [productNotice, setProductNotice] = useState("");
  const { notify, toasts } = useToast();

  /*
   * Commandes et statistiques RÉELLES (base de données). Ces états sont déclarés
   * ici, AVANT les `useMemo` qui les utilisent : les référencer plus bas
   * provoquerait « Cannot access 'sellerOrders' before initialization ».
   */
  const [sellerOrders, setSellerOrders] = useState([]);
  const [sellerStats, setSellerStats] = useState(null);
  const [productIndicators, setProductIndicators] = useState(null);
  const [statsError, setStatsError] = useState("");

  /*
   * Messagerie du vendeur : le MÊME espace que `/messages`, branché sur
   * `/api/chat/*`. `chatTargetId` est le fil ouvert depuis une commande,
   * `chatUnread` alimente la pastille du menu.
   */
  const chatUnread = useChatUnread(Boolean(user));
  const [chatTargetId, setChatTargetId] = useState(null);
  const [chatBusy, setChatBusy] = useState(null);
  const [chatNotice, setChatNotice] = useState("");

  /* Retrait chez le vendeur : le vendeur prépare, puis dicte le code. */
  const [pickupBusyId, setPickupBusyId] = useState(null);
  const [pickupCode, setPickupCode] = useState(null);

  /* Devis de livraison : le vendeur propose un prix, le client l'accepte. */
  const [quoteTargetId, setQuoteTargetId] = useState(null);
  const [quoteAmount, setQuoteAmount] = useState("");
  const [quoteBusyId, setQuoteBusyId] = useState(null);

  /* Annulation de commande : confirmation en deux temps, sans fenêtre système. */
  const [cancelTargetId, setCancelTargetId] = useState(null);
  const [cancelBusyId, setCancelBusyId] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [orderNotice, setOrderNotice] = useState("");

  /**
   * Ouvre la conversation avec l'acheteur d'une commande (elle est créée si elle
   * n'existe pas encore, puis rouverte ensuite — jamais de doublon).
   * L'identité du vendeur et celle du client sont vérifiées côté serveur.
   */
  const openChatWithClient = async (order) => {
    if (!order?.buyerId) {
      setChatNotice("Cette commande n'a pas de client identifiable.");
      return;
    }

    setChatBusy(order.id);
    setChatNotice("");

    const result = await openConversation({ buyerId: order.buyerId });
    setChatBusy(null);

    const conversationId = result.data?.conversation?.id;
    if (!result.ok || !conversationId) {
      setChatNotice(result.error ?? "Conversation indisponible pour le moment.");
      return;
    }

    setChatTargetId(conversationId);
    setActiveTab("messages");
  };

  const openAdd  = () => { setEditTarget(null); setForm(EMPTY_FORM); setProductNotice(""); setShowModal(true); };
  const openEdit = (p) => {
    setEditTarget(p);
    setProductNotice("");
    setForm({
      title: p.title || "",
      category: p.category || "Electronics",
      price: p.price ? String(p.price) : "",
      oldPrice: p.oldPrice ? String(p.oldPrice) : "",
      stock: String(p.stock ?? 0),
      description: p.description || "",
      image: p.image || "",
      freeShipping: !!p.freeShipping,
      deliveryDays: p.deliveryDays ?? 5,
      sku: p.sku || "",
      subcategory: p.subcategory || "",
      shippingCost: String(p.shippingCost ?? 0),
      weightKg: p.weightKg === null || p.weightKg === undefined ? "" : String(p.weightKg),
      carouselAutoplay: p.carouselAutoplay !== false,
      // Attributs et variantes existants, convertis pour l'édition.
      attributes: Object.entries(p.attributes || {}).map(([key, value]) => ({ key, value })),
      variants: (p.variants || []).map((variant) => ({
        option1Name: variant.option1Name || "Couleur",
        option1Value: variant.option1Value || "",
        option2Name: variant.option2Name || "Taille",
        option2Value: variant.option2Value || "",
        option3Name: variant.option3Name || "",
        option3Value: variant.option3Value || "",
        stock: String(variant.stock ?? 0),
        price: variant.price === null || variant.price === undefined ? "" : String(variant.price),
        sku: variant.sku || "",
      })),
      realId: p.id,
    });
    setShowModal(true);
  };

  /**
   * Enregistrement RÉEL : le produit est écrit dans `public.products` via l'API,
   * avec ses variantes et attributs. Il apparaît donc dans le marketplace et sur
   * mobile, sans intervention manuelle.
   */
  const saveProduct = async () => {
    if (!form.title.trim() || !form.price) return;
    setSaving(true);
    setProductNotice("");

    const attributes = Object.fromEntries(
      (form.attributes || [])
        .filter((item) => item.key?.trim() && item.value?.trim())
        .map((item) => [item.key.trim().toLowerCase().replace(/\s+/g, "_"), item.value.trim()]),
    );

    const variants = (form.variants || [])
      .filter((variant) => variant.option1Value?.trim() || variant.option2Value?.trim() || variant.option3Value?.trim())
      .map((variant) => ({
        option1Name: variant.option1Name?.trim() || null,
        option1Value: variant.option1Value?.trim() || null,
        option2Name: variant.option2Name?.trim() || null,
        option2Value: variant.option2Value?.trim() || null,
        option3Name: variant.option3Name?.trim() || null,
        option3Value: variant.option3Value?.trim() || null,
        stock: Number(variant.stock) || 0,
        price: variant.price === "" ? null : Number(variant.price),
        sku: variant.sku?.trim() || null,
        isActive: true,
      }));

    const result = await sellerProducts.save(editTarget?.id ?? null, {
      name: form.title.trim(),
      category: form.category,
      subcategory: form.subcategory?.trim() || null,
      sku: form.sku?.trim() || null,
      price: Number(form.price),
      oldPrice: form.oldPrice === "" ? null : Number(form.oldPrice),
      stock: Number(form.stock) || 0,
      description: form.description || null,
      isActive: editTarget ? editTarget.isActive !== false : true,
      deliveryDays: form.deliveryDays === "" ? null : Number(form.deliveryDays),
      freeShipping: !!form.freeShipping,
      shippingCost: Number(form.shippingCost) || 0,
      // Vide = poids inconnu : on n'invente aucune valeur.
      weightKg: form.weightKg?.toString().trim() === "" ? null : Number(form.weightKg),
      carouselAutoplay: form.carouselAutoplay !== false,
      attributes,
      variants,
    });

    setSaving(false);
    if (!result.ok) {
      setProductNotice(result.message);
      notify(result.message, "error");
      return;
    }

    // Confirmation visuelle de l'opération (ajout ou modification).
    notify(editTarget ? "Produit modifié." : "Produit ajouté à votre boutique.", "success");

    // Le produit reste ouvert sur ses médias après création (téléversement direct).
    if (!editTarget && result.productId) {
      setEditTarget({ id: result.productId, title: form.title, isActive: true });
      setForm((current) => ({ ...current, realId: result.productId }));
      setProductNotice("Produit publié. Ajoutez maintenant ses images et sa vidéo.");
      return;
    }

    setShowModal(false);
    setProductNotice("");
  };

  const deleteProduct = async (id) => {
    setDeleteTarget(null);
    setProductNotice("");
    const result = await sellerProducts.remove(id);
    if (!result.ok) {
      setProductNotice(result.message);
      notify(result.message, "error");
      return;
    }
    notify("Produit supprimé.", "success");
  };

  /* settings */
  const [settings,      setSettings]      = useState({ shopName: "", shopDescription: "", shopLogo: "", contactEmail: "", contactPhone: "", whatsapp: "", instagram: "", facebook: "" });
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState("");
  /* Préférences de notification RÉELLES (table `notification_preferences`). */
  const [notifs, setNotifs] = useState({ in_app: true, email: true, sms: false, push: false });
  const [channelBusy, setChannelBusy] = useState(null);
  const [channelNotice, setChannelNotice] = useState("");
  const [delivery, setDelivery] = useState({ minDays: 1, maxDays: 5, zones: "Togo", freeAbove: "" });
  const [shopStatus, setShopStatus] = useState({ paused: false, holiday: false });
  useEffect(() => {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) { try { setSettings(JSON.parse(saved)); } catch { /* ignore */ } }
    try { const d = localStorage.getItem("ibx_seller_delivery"); if (d) setDelivery(JSON.parse(d)); } catch { /* ignore */ }
    try { const s = localStorage.getItem("ibx_seller_shopstatus"); if (s) setShopStatus(JSON.parse(s)); } catch { /* ignore */ }
  }, []);

  /** Charge les canaux réellement enregistrés pour ce compte. */
  useEffect(() => {
    let active = true;
    const load = async () => {
      const token = await getAccessToken();
      if (!token) return;
      try {
        const response = await fetch("/api/notifications", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await response.json();
        if (!active || !payload?.ok) return;
        const channels = payload.data?.channels ?? [];
        if (channels.length === 0) return;
        setNotifs((current) => {
          const next = { ...current };
          for (const channel of channels) {
            if (typeof channel.channel === "string") next[channel.channel] = channel.enabled !== false;
          }
          return next;
        });
      } catch {
        // Un échec de lecture ne doit pas casser le tableau de bord.
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  /** Enregistre le consentement côté serveur (aucun stockage local trompeur). */
  const toggleChannel = async (channel) => {
    setChannelBusy(channel);
    setChannelNotice("");
    const nextValue = !notifs[channel];
    try {
      const token = await getAccessToken();
      if (!token) {
        setChannelNotice("Connectez-vous pour modifier vos préférences de notification.");
        return;
      }
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "preference", channel, enabled: nextValue }),
      });
      const payload = await response.json();
      if (!payload?.ok) {
        setChannelNotice(payload?.error || "Préférence non enregistrée.");
        return;
      }
      setNotifs((current) => ({ ...current, [channel]: nextValue }));
    } catch {
      setChannelNotice("Préférence non enregistrée : serveur injoignable.");
    } finally {
      setChannelBusy(null);
    }
  };

  /**
   * Charge l'état d'activité réellement enregistré (pause / vacances) : il est
   * partagé avec l'application mobile grâce à `seller_shop_settings`.
   */
  useEffect(() => {
    let active = true;
    const load = async () => {
      const result = await loadShop();
      if (!active || !result.ok) return;
      const shop = result.data?.shop;
      if (!shop) return;
      setShopStatus({
        paused: shop.isPaused === true,
        holiday: shop.isOnHoliday === true,
      });
    };
    void load();
    return () => { active = false; };
  }, []);

  /**
   * Enregistrement : les réglages de livraison/zone partent vers la base
   * (`seller_shop_settings`) — la mise à jour est PARTIELLE côté serveur, donc
   * la vitrine (bannière, logo, galerie) n'est jamais écrasée. Le statut de la
   * boutique reste local à ce stade (aucune table dédiée n'existe).
   */
  const saveSettings = async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    localStorage.setItem("ibx_seller_delivery", JSON.stringify(delivery));
    localStorage.setItem("ibx_seller_shopstatus", JSON.stringify(shopStatus));

    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2500);

    const result = await saveShop({
      deliveryMinDays: Number(delivery.minDays) || null,
      deliveryMaxDays: Number(delivery.maxDays) || null,
      deliveryZones: delivery.zones || null,
      freeDeliveryAbove:
        delivery.freeAbove === "" || delivery.freeAbove === undefined
          ? null
          : Number(delivery.freeAbove),
      country: settings.country || null,
      countryCode: (settings.countryCode || "TG").toUpperCase(),
      isPaused: shopStatus.paused === true,
      isOnHoliday: shopStatus.holiday === true,
    });

    setSettingsSaved(false);
    setSettingsNotice(
      result.ok
        ? "Réglages publiés sur le site et l'application."
        : result.reason === "signed_out"
          ? "Enregistré sur cet appareil. Connectez-vous pour publier vos réglages."
          : `Réglages non publiés : ${result.reason}`,
    );
    setTimeout(() => setSettingsNotice(""), 4000);
  };

  /* delivery — les commandes viennent de la base (voir sellerOrders) */
  const orders = useMemo(
    () =>
      sellerOrders.map((order) => ({
        id: order.reference,
        product: order.extraItems > 0 ? `${order.product} +${order.extraItems}` : order.product,
        customer: order.customer,
        total: order.total,
        status: order.status,
        isInternationalDelivery: order.isInternationalDelivery,
        date: order.date ? new Date(order.date).toLocaleDateString("fr-FR") : "—",
      })),
    [sellerOrders],
  );

  /**
   * L'avancement d'une commande n'est PAS un simple bouton local : il suit les
   * expéditions réelles (onglet « Livraisons »). Aucun statut n'est simulé ici.
   */

  /* ── effets : chargement des commandes et des indicateurs produits ── */
  const loadSellerOrders = useCallback(async () => {
    const result = await fetchSellerOrders();

    if (!result.ok) {
      if (result.reason !== "signed_out" && result.reason !== "not_seller") {
        setStatsError(`Commandes indisponibles : ${result.reason}`);
      }
      return;
    }

    setStatsError("");
    setSellerOrders(result.orders);
    setSellerStats(await fetchSellerStats(result.orders));
  }, []);

  useEffect(() => {
    void loadSellerOrders();
  }, [loadSellerOrders]);

  /**
   * Retrait chez le vendeur (spec §10) : le vendeur marque la commande prête et
   * reçoit le code de retrait à communiquer au client. Aucune expédition n'est
   * créée — c'est le client qui se déplace.
   */
  const markReadyForPickup = async (order) => {
    setPickupBusyId(order.id);
    setOrderNotice("");
    setPickupCode(null);

    const result = await deliveryApiFetch(`/api/orders/${order.id}/pickup`, {
      method: "POST",
      body: JSON.stringify({ action: "ready" }),
    });

    setPickupBusyId(null);

    if (!result.ok) {
      setOrderNotice(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    const code = result.data?.pickup?.code ?? null;
    setPickupCode(code ? { orderId: order.id, code } : null);
    setOrderNotice(
      code
        ? `Commande prête. Communiquez ce code au client : ${code}`
        : "Commande déjà prête : le code précédent reste valable.",
    );
    await loadSellerOrders();
  };

  /**
   * Le vendeur propose un PRIX DE LIVRAISON pour une commande dont le client a
   * demandé un devis. Le montant n'est facturé qu'après acceptation du client.
   */
  const proposeDeliveryQuote = async (order) => {
    const amount = Number(String(quoteAmount).replace(",", "."));

    if (!Number.isFinite(amount) || amount <= 0) {
      setOrderNotice("Indiquez un montant de livraison valide.");
      return;
    }

    setQuoteBusyId(order.id);
    setOrderNotice("");

    const result = await orderDeliveryQuoteAction(order.id, {
      action: "propose",
      sellerId: order.sellerId ?? "",
      amount,
    });

    setQuoteBusyId(null);

    if (!result.ok) {
      setOrderNotice(result.error ?? "Proposition impossible.");
      return;
    }

    setQuoteTargetId(null);
    setQuoteAmount("");
    setOrderNotice(
      `Prix de livraison proposé : ${amount.toLocaleString("fr-FR")} ${result.data?.currency ?? ""}. Le client doit maintenant l'accepter.`,
    );
    await loadSellerOrders();
  };

  /**
   * Annulation d'une commande : le serveur rend le stock au catalogue et laisse
   * une trace dans la conversation. Le bouton demande une confirmation en deux
   * temps (aucune fenêtre système).
   */
  const confirmCancelOrder = async (order) => {
    setCancelBusyId(order.id);
    setOrderNotice("");

    const result = await cancelSellerOrderRequest(order.id, cancelReason.trim() || null);
    setCancelBusyId(null);
    setCancelTargetId(null);

    if (!result.ok) {
      setOrderNotice(result.error ?? "Annulation impossible.");
      return;
    }

    setCancelReason("");
    setOrderNotice(
      `Commande ${order.reference ?? order.id.slice(0, 8).toUpperCase()} annulée : le stock est revenu au catalogue et le client est prévenu.`,
    );
    await loadSellerOrders();
  };

  useEffect(() => {
    let active = true;
    void fetchProductIndicators(products).then((indicators) => {
      if (active) setProductIndicators(indicators);
    });
    return () => {
      active = false;
    };
  }, [products]);

  const maxRevenue = Math.max(1, ...(sellerStats?.monthly ?? []).map((m) => m.value));

  /**
   * DEVISE : plus aucun montant nu dans ce tableau de bord.
   * `money(montant, deviseSource)` convertit vers la devise d'affichage choisie
   * par l'utilisateur et inclut toujours le symbole/le code de la devise.
   */
  const revenueCurrency = sellerStats?.currency ?? "XOF";

  const OrdersTable = ({ compact = false }) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[540px]">
        <thead>
          <tr className="text-left text-xs font-semibold text-gray-500 border-b border-gray-100">
            <th className="pb-3 pr-3">ID</th>
            <th className="pb-3 pr-3">Produit</th>
            {!compact && <th className="pb-3 pr-3">Client</th>}
            <th className="pb-3 pr-3">Montant</th>
            {!compact && <th className="pb-3 pr-3">Date</th>}
            <th className="pb-3 pr-3">Statut</th>
            <th className="pb-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} className="border-b border-gray-50 last:border-0">
              <td className="py-3 pr-3 text-sm font-mono text-gray-500">{o.id}</td>
              <td className="py-3 pr-3 text-sm font-medium text-gray-800 max-w-[140px] truncate">{o.product}</td>
              {!compact && <td className="py-3 pr-3 text-sm text-gray-600">{o.customer}</td>}
              <td className="py-3 pr-3 text-sm font-bold text-orange-500">{money(o.total, o.currency)}</td>
              {!compact && <td className="py-3 pr-3 text-sm text-gray-400">{o.date}</td>}
              <td className="py-3 pr-3">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${STATUS_BADGES[o.status] || "bg-gray-100 text-gray-600"}`}>
                  {orderDeliveryStatusLabel(o.status, STATUS_LABELS[o.status] || o.status, o.isInternationalDelivery)}
                </span>
              </td>
              <td className="py-3">
                <div className="flex items-center gap-1.5">
                  {/* L'avancement suit les expéditions réelles : aucun statut simulé. */}
                  <button
                    type="button"
                    onClick={() => setActiveTab("shipments")}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-700 text-xs font-bold rounded-xl hover:bg-gray-200 whitespace-nowrap"
                  >
                    <span className="material-icons text-sm" aria-hidden="true">local_shipping</span>
                    {o.isInternationalDelivery ? "Voir l’expédition" : "Voir la livraison"}
                  </button>

                  {!compact && (
                    <button
                      type="button"
                      onClick={() => void openChatWithClient(o)}
                      disabled={chatBusy === o.id || !o.buyerId}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 text-orange-600 text-xs font-bold rounded-xl hover:bg-orange-100 disabled:opacity-50 whitespace-nowrap"
                      title={o.buyerId ? `Écrire à ${o.customer}` : "Client non identifiable"}
                    >
                      <span className="material-icons text-sm" aria-hidden="true">forum</span>
                      {chatBusy === o.id ? "Ouverture…" : "Écrire au client"}
                    </button>
                  )}

                  {/* Retrait chez le vendeur : préparer, puis pouvoir RELECTURE du code. */}
                  {!compact &&
                    o.delivery?.mode === "seller_pickup" &&
                    !["picked_up", "delivered", "cancelled", "refunded"].includes(o.status) && (
                      <button
                        type="button"
                        onClick={() => void markReadyForPickup(o)}
                        disabled={pickupBusyId === o.id}
                        className="flex items-center gap-1 px-3 py-1.5 bg-orange-50 text-orange-600 text-xs font-bold rounded-xl hover:bg-orange-100 disabled:opacity-50 whitespace-nowrap"
                        title={
                          o.status === "ready_for_pickup"
                            ? "Réafficher le code de retrait à dicter au client"
                            : "Le client viendra chercher sa commande"
                        }
                      >
                        <span className="material-icons text-sm" aria-hidden="true">storefront</span>
                        {pickupBusyId === o.id
                          ? "…"
                          : o.status === "ready_for_pickup"
                            ? "Revoir le code"
                            : "Prêt pour retrait"}
                      </button>
                    )}

                  {/* Livraison sur devis : le vendeur propose un prix. */}
                  {!compact &&
                    o.delivery &&
                    (o.delivery.status === "quote_requested" ||
                      o.delivery.status === "quote_proposed") &&
                    (quoteTargetId === o.id ? (
                      <span className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          value={quoteAmount}
                          onChange={(event) => setQuoteAmount(event.target.value)}
                          placeholder={`${o.delivery.quoteAmount ?? o.delivery.amount ?? 0}`}
                          className="w-24 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
                        />
                        <button
                          type="button"
                          onClick={() => void proposeDeliveryQuote(o)}
                          disabled={quoteBusyId === o.id}
                          className="px-2.5 py-1.5 bg-orange-500 text-white text-xs font-bold rounded-xl hover:bg-orange-600 disabled:opacity-50 whitespace-nowrap"
                        >
                          {quoteBusyId === o.id ? "…" : "Proposer"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuoteTargetId(null);
                            setQuoteAmount("");
                          }}
                          className="px-2 py-1.5 bg-gray-100 text-gray-600 text-xs font-bold rounded-xl hover:bg-gray-200"
                        >
                          Non
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setQuoteTargetId(o.id);
                          setQuoteAmount(
                            o.delivery.quoteAmount !== null && o.delivery.quoteAmount !== undefined
                              ? String(o.delivery.quoteAmount)
                              : "",
                          );
                          setOrderNotice("");
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 bg-amber-50 text-amber-700 text-xs font-bold rounded-xl hover:bg-amber-100 whitespace-nowrap"
                        title="Le client a demandé un prix de livraison"
                      >
                        <span className="material-icons text-sm" aria-hidden="true">request_quote</span>
                        {o.delivery.status === "quote_proposed"
                          ? `Proposé : ${money(
                              Number(o.delivery.quoteAmount ?? 0),
                              o.delivery.currency ?? o.currency,
                            )}`
                          : "Prix de livraison"}
                      </button>
                    ))}

                  {/* Annulation : confirmation en deux temps, motif facultatif. */}
                  {!compact && CANCELLABLE_STATUSES.includes(o.status) && (
                    cancelTargetId === o.id ? (
                      <span className="flex items-center gap-1">
                        <input
                          value={cancelReason}
                          onChange={(event) => setCancelReason(event.target.value)}
                          placeholder="Motif"
                          maxLength={300}
                          className="w-28 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-red-400"
                        />
                        <button
                          type="button"
                          onClick={() => void confirmCancelOrder(o)}
                          disabled={cancelBusyId === o.id}
                          className="px-2.5 py-1.5 bg-red-600 text-white text-xs font-bold rounded-xl hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          {cancelBusyId === o.id ? "…" : "Confirmer"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelTargetId(null);
                            setCancelReason("");
                          }}
                          className="px-2 py-1.5 bg-gray-100 text-gray-600 text-xs font-bold rounded-xl hover:bg-gray-200"
                        >
                          Non
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTargetId(o.id);
                          setCancelReason("");
                          setOrderNotice("");
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 text-red-600 text-xs font-bold rounded-xl hover:bg-red-50 whitespace-nowrap"
                        title="Annuler la commande et rendre le stock"
                      >
                        <span className="material-icons text-sm" aria-hidden="true">cancel</span>
                        Annuler
                      </button>
                    )
                  )}
                </div>
              </td>
            </tr>
          ))}
          {orders.length === 0 && (
            <tr>
              <td colSpan={compact ? 5 : 7} className="py-6 text-center text-sm text-gray-400">
                Aucune commande pour le moment. Les commandes réelles apparaîtront ici.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <MainLayout>
      {/* Add/Edit product modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-gray-100">
              <h2 className="font-extrabold text-gray-900 text-lg">
                {editTarget ? "Modifier le produit" : "Ajouter un produit"}
              </h2>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-gray-100 rounded-xl transition-colors">
                <span className="material-icons text-gray-500">close</span>
              </button>
            </div>
            <div className="p-6 flex flex-col gap-4">
              {/* Assistant de fiche IA : visible dès l'ouverture de « Ajouter un
                  produit ». Il ne remplit que les champs VIDES et n'enregistre rien. */}
              <AiListingPanel
                disabled={saving}
                onApply={(fields) => {
                  // Le formulaire de CET écran conserve ses attributs sous forme de
                  // PAIRES ({ key, value }) — c'est aussi la forme qu'attend le report
                  // IA. Aucune conversion n'est donc nécessaire ici, et surtout pas
                  // vers un objet : cela casserait la liste (elle ne serait plus un
                  // tableau, `(form.attributes || []).map` échouerait).
                  const result = applyListingFields(form, fields);
                  setForm(result.form);
                  return { applied: result.applied, skipped: result.skipped };
                }}
              />

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Titre *</label>
                <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Nom du produit"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Categorie</label>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400">
                    {PRODUCT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Prix (FCFA) *</label>
                  <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="0.00"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Stock (unites)</label>
                  <input type="number" min="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    placeholder="0"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Delai livraison (jours)</label>
                  <input type="number" min="1" value={form.deliveryDays} onChange={(e) => setForm({ ...form, deliveryDays: e.target.value })}
                    placeholder="5"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
              </div>

              {/* Prix barré, SKU, sous-catégorie : utiles au marketplace */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Prix barré</label>
                  <input type="number" min="0" step="0.01" value={form.oldPrice}
                    onChange={(e) => setForm({ ...form, oldPrice: e.target.value })}
                    placeholder="—"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Sous-catégorie</label>
                  <input type="text" value={form.subcategory}
                    onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                    placeholder="ex : Casques audio"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Référence (SKU)</label>
                  <input type="text" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="ex : TSHIRT-NOIR-M"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
              </div>

              {/* Livraison du produit + carrousel */}
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Frais de livraison (FCFA)</label>
                  <input type="number" min="0" step="0.01" value={form.shippingCost}
                    onChange={(e) => setForm({ ...form, shippingCost: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Poids (kg) <span className="text-gray-400 font-normal">— facultatif</span>
                  </label>
                  <input type="number" min="0" step="0.01" value={form.weightKg}
                    onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                    placeholder="Ex. 1.5"
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                  <p className="text-[10px] text-gray-400 mt-1">
                    Permet d&apos;estimer le supplément au kilo chez le client.
                  </p>
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none pb-2">
                  <input type="checkbox" checked={form.carouselAutoplay}
                    onChange={(e) => setForm({ ...form, carouselAutoplay: e.target.checked })}
                    className="w-4 h-4 accent-orange-500" />
                  <span className="text-sm text-gray-700">Carrousel automatique des images</span>
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Images et vidéo du produit
                </label>
                {/* Remplace l'ancien champ « URL de l'image » : téléversement réel
                    vers le bucket public Cloudflare R2 (30 s max pour la vidéo). */}
                <ProductImageField
                  product={form}
                  onPublished={(realId) => setForm((current) => ({ ...current, realId }))}
                  onFallbackUrl={(url) => setForm((current) => ({ ...current, image: url }))}
                />
                {form.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={form.image}
                    alt="preview"
                    className="mt-2 w-16 h-16 rounded-xl object-cover border border-gray-100"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Description</label>
                <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Description du produit..."
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none" />
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" checked={form.freeShipping} onChange={(e) => setForm({ ...form, freeShipping: e.target.checked })} className="w-4 h-4 accent-orange-500" />
                <span className="text-sm text-gray-700">Livraison gratuite</span>
              </label>

              {/* Attributs libres : adaptés à toutes les catégories (aucune en dur) */}
              <div className="border border-gray-100 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-gray-600">Attributs (matière, capacité…)</span>
                  <button type="button"
                    onClick={() => setForm({ ...form, attributes: [...(form.attributes || []), { key: "", value: "" }] })}
                    className="text-xs font-bold text-orange-500 hover:text-orange-600">
                    + Ajouter
                  </button>
                </div>
                {(form.attributes || []).length === 0 && (
                  <p className="text-[11px] text-gray-400">Aucun attribut pour l&apos;instant.</p>
                )}
                {(form.attributes || []).map((attr, index) => (
                  <div key={index} className="flex gap-2 mb-2">
                    <input type="text" value={attr.key} placeholder="Nom (ex : matière)"
                      onChange={(e) => {
                        const list = [...form.attributes];
                        list[index] = { ...list[index], key: e.target.value };
                        setForm({ ...form, attributes: list });
                      }}
                      className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    <input type="text" value={attr.value} placeholder="Valeur (ex : coton)"
                      onChange={(e) => {
                        const list = [...form.attributes];
                        list[index] = { ...list[index], value: e.target.value };
                        setForm({ ...form, attributes: list });
                      }}
                      className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    <button type="button"
                      onClick={() => setForm({ ...form, attributes: form.attributes.filter((_, i) => i !== index) })}
                      className="px-2 text-red-500 hover:text-red-600" title="Retirer">
                      <span className="material-icons text-base">close</span>
                    </button>
                  </div>
                ))}
              </div>
              {/* Variantes : stock et prix par déclinaison (taille, couleur, pointure…) */}
              <div className="border border-gray-100 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-gray-600">Variantes (taille, couleur, pointure…)</span>
                  <button type="button"
                    onClick={() => setForm({ ...form, variants: [...(form.variants || []), { option1Name: "Couleur", option1Value: "", option2Name: "Taille", option2Value: "", stock: "0", price: "", sku: "" }] })}
                    className="text-xs font-bold text-orange-500 hover:text-orange-600">+ Ajouter</button>
                </div>
                {(form.variants || []).length === 0 && (
                  <p className="text-[11px] text-gray-400">Sans variante, le stock du produit ci-dessus est utilisé.</p>
                )}
                {(form.variants || []).map((variant, index) => (
                  <div key={index} className="border border-gray-100 rounded-lg p-2 mb-2 flex flex-col gap-2">
                    <div className="grid grid-cols-2 gap-2">
                      {[1, 2].map((slot) => (
                        <div key={slot} className="flex gap-1">
                          <select value={variant[`option${slot}Name`] || ""}
                            onChange={(e) => { const list = [...form.variants]; list[index] = { ...list[index], [`option${slot}Name`]: e.target.value }; setForm({ ...form, variants: list }); }}
                            className="w-24 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]">
                            <option value="">—</option>
                            {OPTION_NAME_SUGGESTIONS.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                          <input type="text" value={variant[`option${slot}Value`] || ""}
                            placeholder={slot === 1 ? "Noir / 128 Go" : "M / 42"}
                            onChange={(e) => { const list = [...form.variants]; list[index] = { ...list[index], [`option${slot}Value`]: e.target.value }; setForm({ ...form, variants: list }); }}
                            className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]" />
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input type="number" min="0" value={variant.stock} placeholder="Stock"
                        onChange={(e) => { const list = [...form.variants]; list[index] = { ...list[index], stock: e.target.value }; setForm({ ...form, variants: list }); }}
                        className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]" />
                      <input type="number" min="0" step="0.01" value={variant.price} placeholder="Prix (optionnel)"
                        onChange={(e) => { const list = [...form.variants]; list[index] = { ...list[index], price: e.target.value }; setForm({ ...form, variants: list }); }}
                        className="border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]" />
                      <div className="flex gap-1">
                        <input type="text" value={variant.sku} placeholder="SKU"
                          onChange={(e) => { const list = [...form.variants]; list[index] = { ...list[index], sku: e.target.value }; setForm({ ...form, variants: list }); }}
                          className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px]" />
                        <button type="button" onClick={() => setForm({ ...form, variants: form.variants.filter((_, i) => i !== index) })}
                          className="px-1 text-red-500" title="Retirer">
                          <span className="material-icons text-base">close</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {productNotice && (
              <p className="px-6 pb-2 text-xs font-semibold text-orange-700">{productNotice}</p>
            )}
            <div className="flex gap-3 px-6 pb-6">
              <button onClick={() => setShowModal(false)} className="flex-1 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm">Annuler</button>
              {editTarget?.id&&<Link href={"/my-shop?coins="+editTarget.id+"#promotions"} className="font-bold text-amber-800">Configurer IBX Coins</Link>}
              <button onClick={() => void saveProduct()} disabled={saving || !form.title.trim() || !form.price}
                className="flex-1 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed">
                {saving ? "Enregistrement…" : editTarget ? "Enregistrer" : "Publier le produit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center shrink-0">
                <span className="material-icons text-red-500">delete_forever</span>
              </div>
              <div>
                <h3 className="font-bold text-gray-900">Supprimer le produit ?</h3>
                <p className="text-xs text-gray-500">Cette action est irreversible.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 text-sm">Annuler</button>
              <button onClick={() => deleteProduct(deleteTarget)} className="flex-1 py-2.5 bg-red-500 text-white font-bold rounded-xl hover:bg-red-600 text-sm">Supprimer</button>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Tableau de bord vendeur</h1>
            <a href="/trust" className="text-sm font-semibold text-orange-700 hover:underline">Centre de confiance et de sécurité</a>
            <p className="text-gray-500 text-sm">Bienvenue, {user?.displayName || user?.email?.split("@")[0] || "Visiteur"}</p>
          </div>
          <div className="flex gap-3 flex-wrap">
            {/* Bouton LIVE : n'apparaît que si LIVE_ENABLED est actif. */}
            <LiveButton variant="start" />
            <Link href="/wallet"
              className="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm">
              <span className="material-icons text-base" aria-hidden="true">account_balance_wallet</span>
              Mon portefeuille
            </Link>
            <details className="w-full min-w-0"><summary className="cursor-pointer font-bold text-orange-800">Visibilité de mes produits</summary><SmartCenter seller/></details>
            <Link href="/my-shop#promotions" className="px-3 py-2 text-sm font-bold bg-white text-orange-800 rounded-xl">Coupons et promotions</Link>
            <Link href="/my-shop"
              className="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm">
              <span className="material-icons text-base" aria-hidden="true">storefront</span>
              Voir ma boutique
            </Link>
            <button onClick={openAdd}
              className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors">
              <span className="material-icons text-base" aria-hidden="true">add</span>
              Nouveau produit
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar */}
          <aside className="lg:w-56 shrink-0">
            <nav className="bg-white rounded-2xl border border-gray-100 p-2 flex flex-row lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
              {NAV_ITEMS.map((item) => (
                <button key={item.id} onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${
                    activeTab === item.id ? "bg-orange-500 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                  <span className="material-icons text-base" aria-hidden="true">{item.icon}</span>
                  {item.label}
                  {item.id === "messages" && chatUnread > 0 && (
                    <span
                      className={`ml-auto min-w-5 h-5 px-1.5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                        activeTab === item.id ? "bg-white text-orange-600" : "bg-orange-500 text-white"
                      }`}
                    >
                      {chatUnread > 99 ? "99+" : chatUnread}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </aside>

          {/* Content */}
          <div className="flex-1 min-w-0">

            {/* ASSISTANT IA : réponses fondées sur les chiffres RÉELS de la boutique. */}
            {activeTab === "assistant" && (
              <div className="flex flex-col gap-6">
                <AiSellerAssistantPanel />
              </div>
            )}

            {/* OVERVIEW */}
            {activeTab === "overview" && (
              <div className="flex flex-col gap-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    {
                      icon: "shopping_bag",
                      label: "Commandes",
                      value: sellerStats ? String(sellerStats.ordersCount) : "—",
                      change: sellerStats
                        ? `${sellerStats.pendingOrders} à traiter · ${sellerStats.unitsSold} article(s) vendu(s)`
                        : "Chargement…",
                      positive: true,
                    },
                    {
                      icon: "payments",
                      label: "Revenus",
                      value: sellerStats ? money(sellerStats.revenue, revenueCurrency) : "—",
                      change: sellerStats?.mixedCurrency
                        ? "Devises multiples : total non additionnable"
                        : "Somme de vos lignes de commande",
                      positive: true,
                    },
                    {
                      icon: "visibility",
                      label: "Vues produits",
                      value: productIndicators ? String(productIndicators.views) : "—",
                      change: productIndicators
                        ? `Compteur réel · ${productIndicators.outOfStock} rupture(s)`
                        : "Chargement…",
                      positive: true,
                    },
                    {
                      icon: "star",
                      label: "Note moyenne",
                      // Aucun avis réel → « — » (jamais une note inventée).
                      value:
                        productIndicators && productIndicators.rating !== null
                          ? productIndicators.rating.toFixed(1)
                          : "—",
                      change:
                        productIndicators && productIndicators.rating !== null
                          ? "D'après les avis clients"
                          : "Aucun avis pour le moment",
                      positive: true,
                    },
                  ].map((s) => (
                    <div key={s.label} className="bg-white rounded-2xl border border-gray-100 p-5">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center">
                          <span className="material-icons text-orange-500 text-xl" aria-hidden="true">{s.icon}</span>
                        </div>
                        <span className="text-sm text-gray-500">{s.label}</span>
                      </div>
                      <div className="text-2xl font-extrabold text-gray-900">{s.value}</div>
                      <div className={`text-xs mt-1 font-medium ${s.positive ? "text-green-600" : "text-red-500"}`}>{s.change}</div>
                    </div>
                  ))}
                </div>
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <div className="flex items-center justify-between mb-5">
                    <h2 className="font-bold text-gray-900">Commandes recentes</h2>
                    <button onClick={() => setActiveTab("orders")} className="text-orange-500 text-sm font-semibold hover:underline">Voir tout</button>
                  </div>
                  <OrdersTable compact />
                </div>
              </div>
            )}

            {/* PRODUCTS */}
            {activeTab === "products" && (
              <div className="bg-white rounded-2xl border border-gray-100 p-6">
                <div className="flex items-center justify-between mb-5">
                  <h2 className="font-bold text-gray-900">Mes produits ({products.length})</h2>
                  <button onClick={openAdd}
                    className="flex items-center gap-1.5 text-sm text-white font-semibold bg-orange-500 px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">
                    <span className="material-icons text-base" aria-hidden="true">add</span>
                    Ajouter un produit
                  </button>
                </div>
                {products.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-3">
                    <span className="material-icons text-5xl text-gray-200">inventory_2</span>
                    <p className="text-gray-400 text-sm">Aucun produit pour l instant.</p>
                    <button onClick={openAdd} className="text-orange-500 font-semibold text-sm hover:underline">+ Ajouter votre premier produit</button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-3">
                    {products.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center gap-4 p-4 border border-gray-100 rounded-xl hover:border-orange-200 transition-colors">
                        {p.image ? (
                          <img src={p.image} alt={p.title} className="w-14 h-14 rounded-xl object-cover bg-gray-50 shrink-0" />
                        ) : (
                          <div className="w-14 h-14 rounded-xl bg-gray-100 flex items-center justify-center shrink-0">
                            <span className="material-icons text-gray-300">image</span>
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm text-gray-900 truncate">{p.title}</div>
                          <div className="text-xs text-gray-500 mt-0.5">{p.category} - Stock : {p.totalStock ?? p.stock} unites</div>
            {Array.isArray(p.visibilityBlockers) && p.visibilityBlockers.length > 0 ? (
              <div className="text-[11px] font-semibold text-red-500 mt-0.5">
                Non public : {blockerLabels(p.visibilityBlockers).join(" · ")}
              </div>
            ) : null}
                        </div>
                        <div className="font-extrabold text-orange-500 shrink-0">{money(p.price, p.currency)}</div>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${STATUS_BADGES[p.status]}`}>
                          {p.status === "active" ? "Actif" : "Rupture"}
                        </span>
                        <div className="flex gap-1 shrink-0">
                          <Link href={"/my-shop?coins="+p.id+"#promotions"} className="p-2 font-bold text-xs rounded-xl bg-amber-100 text-amber-900">IBX Coins</Link>
                          <button onClick={() => openEdit(p)} className="p-2 hover:bg-blue-50 rounded-xl transition-colors" title="Modifier">
                            <span className="material-icons text-blue-500 text-base" aria-hidden="true">edit</span>
                          </button>
                          <button onClick={() => setDeleteTarget(p.id)} className="p-2 hover:bg-red-50 rounded-xl transition-colors" title="Supprimer">
                            <span className="material-icons text-red-400 text-base" aria-hidden="true">delete</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ORDERS */}
            {activeTab === "orders" && (
              <div className="bg-white rounded-2xl border border-gray-100 p-6">
                <h2 className="font-bold text-gray-900 mb-1">Toutes les commandes</h2>
                <p className="text-xs text-gray-400 mb-5">
                  Le statut suit vos livraisons réelles : ouvrez l&apos;onglet Livraisons pour le faire avancer.
                </p>

                {orderNotice.length > 0 && (
                  <p className="mb-4 flex items-center gap-2 text-sm text-gray-700 bg-orange-50 border border-orange-100 rounded-xl px-4 py-2.5">
                    <span className="material-icons text-base text-orange-500" aria-hidden="true">info</span>
                    {orderNotice}
                  </p>
                )}

                <OrdersTable />
              </div>
            )}

            {/* MESSAGES – conversations avec les clients (mêmes fils que /messages) */}
            {activeTab === "messages" && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-xl font-extrabold text-gray-900">Messages</h2>
                  <p className="text-gray-500 text-sm">
                    Vos échanges avec les clients : répondez ici, ils reçoivent la réponse sur le site
                    comme sur l&apos;application mobile.
                  </p>
                </div>

                {chatNotice && (
                  <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
                    <span className="material-icons text-base" aria-hidden="true">error_outline</span>
                    {chatNotice}
                  </div>
                )}

                <ChatWorkspace
                  key={chatTargetId ?? "seller-all"}
                  currentUserId={user?.uid ?? user?.id ?? null}
                  initialConversationId={chatTargetId}
                  heightClass="h-[70vh]"
                  emptyListHint="Aucune conversation pour le moment. Écrivez à un client depuis l'onglet Commandes."
                />
              </div>
            )}

            {/* SHIPMENTS – Expéditions du vendeur (§6, §29) */}
            {activeTab === "shipments" && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="text-xl font-extrabold text-gray-900">Livraisons</h2>
                  <p className="text-gray-500 text-sm">
                    Préparez, confirmez et suivez les livraisons de vos commandes.
                  </p>
                </div>
                <SellerShipmentsPanel />
              </div>
            )}

            {/* DELIVERY – Paramètres → Livraison (§2, §3, §6) */}
            {activeTab === "delivery" && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="text-xl font-extrabold text-gray-900">Configuration de la livraison</h2>
                  <p className="text-gray-500 text-sm">
                    Choisissez vos modes de livraison, vos zones desservies, vos tarifs et votre point de collecte.
                  </p>
                </div>
                <SellerDeliverySettings />
                <SellerDeliveryTeamPanel />
                <SellerCampaignPanel />
              </div>
            )}

            {/* ANALYTICS */}
            {activeTab === "analytics" && (
              <div className="flex flex-col gap-6">
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-1">Revenus mensuels</h2>
                  <p className="text-xs text-gray-400 mb-6">6 derniers mois</p>
                  <div className="flex items-end gap-3" style={{ height: "176px" }}>
                    {(sellerStats?.monthly ?? []).map((m) => {
                      const pct = Math.round((m.value / maxRevenue) * 100);
                      return (
                        <div key={`${m.month}-${m.year}`} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[10px] font-bold text-gray-700 text-center leading-tight">
                            {m.value > 0 ? money(m.value, revenueCurrency) : "—"}
                          </span>
                          <div className="w-full bg-orange-400 rounded-t-lg" style={{ height: `${pct}%`, minHeight: "8px" }} />
                          <span className="text-xs text-gray-400">{m.month}</span>
                        </div>
                      );
                    })}
                    {(sellerStats?.monthly ?? []).length === 0 && (
                      <p className="text-sm text-gray-400">
                        Aucune vente enregistrée : le graphique se remplira avec vos commandes réelles.
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    {
                      label: "Commandes à traiter",
                      value: sellerStats ? String(sellerStats.pendingOrders) : "—",
                      change: "Statuts « en attente » et « confirmée »",
                      pct: sellerStats && sellerStats.ordersCount > 0
                        ? Math.round((sellerStats.pendingOrders / sellerStats.ordersCount) * 100)
                        : 0,
                      color: "bg-orange-400",
                    },
                    {
                      label: "Articles vendus",
                      value: sellerStats ? String(sellerStats.unitsSold) : "—",
                      change: "Somme des quantités commandées",
                      pct: sellerStats && sellerStats.unitsSold > 0 ? 100 : 0,
                      color: "bg-blue-400",
                    },
                    {
                      label: "Satisfaction client",
                      value:
                        productIndicators && productIndicators.rating !== null
                          ? `${Math.round((productIndicators.rating / 5) * 100)}%`
                          : "—",
                      change:
                        productIndicators && productIndicators.rating !== null
                          ? `Note moyenne ${productIndicators.rating.toFixed(1)}/5`
                          : "Aucun avis pour le moment",
                      pct:
                        productIndicators && productIndicators.rating !== null
                          ? Math.round((productIndicators.rating / 5) * 100)
                          : 0,
                      color: "bg-green-400",
                    },
                  ].map((kpi) => (
                    <div key={kpi.label} className="bg-white rounded-2xl border border-gray-100 p-5">
                      <p className="text-xs text-gray-500 mb-1">{kpi.label}</p>
                      <p className="text-2xl font-extrabold text-gray-900">{kpi.value}</p>
                      <p className="text-xs text-green-600 font-medium mt-1">{kpi.change}</p>
                      <div className="mt-3 h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className={`h-full ${kpi.color} rounded-full`} style={{ width: `${kpi.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5">Produits les plus vus</h2>
                  <div className="flex flex-col gap-4">
                    {/* Classement construit sur le compteur réel `products.views_count`. */}
                    {[...products]
                      .sort((a, b) => Number(b.views_count ?? 0) - Number(a.views_count ?? 0))
                      .slice(0, 5)
                      .map((product) => {
                        const max = Math.max(
                          1,
                          ...products.map((item) => Number(item.views_count ?? 0)),
                        );
                        const views = Number(product.views_count ?? 0);
                        return {
                          title: product.title,
                          views,
                          pct: Math.round((views / max) * 100),
                        };
                      })
                      .map((item) => (
                        <div key={item.title} className="flex items-center gap-3">
                          <span className="text-sm text-gray-700 w-52 truncate shrink-0">{item.title}</span>
                          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-orange-400 rounded-full" style={{ width: `${item.pct}%` }} />
                          </div>
                          <span className="text-xs font-bold text-gray-500 shrink-0 w-16 text-right">{item.views} vues</span>
                        </div>
                      ))}
                    {products.length === 0 && (
                      <p className="text-sm text-gray-400">
                        Aucun produit publié : les statistiques apparaîtront après votre première publication.
                      </p>
                    )}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5">Statut des commandes</h2>
                  <div className="flex flex-col gap-3">
                    {/* Répartition calculée sur les commandes réelles. */}
                    {[
                      { statuses: ["pending", "confirmed"], label: "En attente", color: "bg-blue-400" },
                      { statuses: ["paid", "preparing", "processing"], label: "En préparation", color: "bg-yellow-400" },
                      { statuses: ["shipped", "in_delivery"], label: "En cours de livraison", color: "bg-purple-400" },
                      { statuses: ["delivered"], label: "Livrées", color: "bg-green-400" },
                      { statuses: ["cancelled"], label: "Annulées", color: "bg-red-400" },
                    ].map((row) => {
                      const count = orders.filter((order) => row.statuses.includes(order.status)).length;
                      const pct = orders.length > 0 ? Math.round((count / orders.length) * 100) : 0;
                      return (
                        <div key={row.label} className="flex items-center gap-3">
                          <span className="text-sm text-gray-700 w-36 shrink-0">{row.label}</span>
                          <div className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className={`h-full ${row.color} rounded-full`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs font-bold text-gray-500 shrink-0 w-6 text-right">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* SETTINGS */}
            {activeTab === "settings" && (
              <div className="flex flex-col gap-6">

                {/* Notifications */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500 text-xl" aria-hidden="true">notifications</span>
                    Notifications
                  </h2>
                  <div className="flex flex-col gap-3">
                    {/* Canaux RÉELS (table `notification_preferences`) : chaque
                        interrupteur contrôle vraiment l'envoi des notifications. */}
                    {[
                      { key: "in_app", label: "Dans l'application", desc: "Alerte reçue dans votre espace IBXpress (toujours conseillé)" },
                      { key: "email", label: "E-mail", desc: "Recevoir vos alertes par e-mail" },
                      { key: "sms", label: "SMS", desc: "Recevoir vos alertes par SMS" },
                      { key: "push", label: "Notification push", desc: "Alerte instantanée sur votre téléphone" },
                    ].map(({ key, label, desc }) => (
                      <div key={key} className="flex items-center justify-between py-2 border-b last:border-0">
                        <div>
                          <p className="text-sm font-semibold text-gray-800">{label}</p>
                          <p className="text-xs text-gray-500">{desc}</p>
                        </div>
                        <button
                          onClick={() => void toggleChannel(key)}
                          disabled={channelBusy === key}
                          className={`w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${notifs[key] ? "bg-orange-500" : "bg-gray-200"} relative`}
                        >
                          <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${notifs[key] ? "translate-x-5" : ""}`} />
                        </button>
                      </div>
                    ))}
                    {channelNotice && (
                      <p className="text-xs font-semibold text-orange-700">{channelNotice}</p>
                    )}
                  </div>
                </div>

                {/* Visibilité & Statut */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500 text-xl" aria-hidden="true">visibility</span>
                    Visibilité & Statut
                  </h2>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between py-2 border-b">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">Mettre la boutique en pause</p>
                        <p className="text-xs text-gray-500">Les clients ne pourront plus passer de commandes</p>
                      </div>
                      <button
                        onClick={() => setShopStatus(s => ({ ...s, paused: !s.paused }))}
                        className={`w-11 h-6 rounded-full transition-colors ${shopStatus.paused ? "bg-orange-500" : "bg-gray-200"} relative`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${shopStatus.paused ? "translate-x-5" : ""}`} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">Mode vacances</p>
                        <p className="text-xs text-gray-500">Affiche un message d&apos;absence sur votre vitrine</p>
                      </div>
                      <button
                        onClick={() => setShopStatus(s => ({ ...s, holiday: !s.holiday }))}
                        className={`w-11 h-6 rounded-full transition-colors ${shopStatus.holiday ? "bg-orange-500" : "bg-gray-200"} relative`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${shopStatus.holiday ? "translate-x-5" : ""}`} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bouton Enregistrer */}
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => void saveSettings()}
                    className="bg-orange-500 hover:bg-orange-600 text-white font-bold px-6 py-2.5 rounded-xl transition"
                  >
                    Enregistrer les param&egrave;tres
                  </button>
                  {settingsSaved && (
                    <span className="text-green-600 font-semibold text-sm flex items-center gap-1">
                      <span className="material-icons text-base">check_circle</span>
                      Enregistr&eacute; !
                    </span>
                  )}
                  {settingsNotice && (
                    <span className="text-orange-700 font-semibold text-sm">{settingsNotice}</span>
                  )}
                </div>

                {/* Zone de danger */}
                <div className="bg-white rounded-2xl border border-red-200 p-6">
                  <h2 className="font-bold text-red-600 mb-5 flex items-center gap-2">
                    <span className="material-icons text-red-500 text-xl" aria-hidden="true">warning</span>
                    Zone de danger
                  </h2>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between py-2 border-b border-red-100">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">Supprimer tous les produits</p>
                        <p className="text-xs text-gray-500">Cette action est irréversible</p>
                      </div>
                      <button
                        onClick={async () => {
                          if (!window.confirm("Masquer TOUS vos produits du marketplace ? Ils resteront en base et pourront être republiés.")) return;
                          for (const product of sellerProducts.products) {
                            if (product.is_active !== false) {
                              await sellerProducts.toggleActive(product);
                            }
                          }
                          notify("Tous vos produits sont masqués du marketplace.", "info");
                        }}
                        className="bg-red-500 hover:bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg transition"
                      >
                        Masquer le catalogue
                      </button>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">Fermer la boutique</p>
                        <p className="text-xs text-gray-500">Désactive définitivement votre espace vendeur</p>
                      </div>
                      <button
                        onClick={() => { if (window.confirm("Fermer définitivement votre boutique ? Vous perdrez toutes vos données vendeur.")) { localStorage.removeItem("ibx_seller_settings"); localStorage.removeItem("ibx_seller_products"); localStorage.removeItem("ibx_seller_orders"); localStorage.removeItem("ibx_seller_shop"); window.location.href = "/"; } }}
                        className="bg-red-700 hover:bg-red-800 text-white text-xs font-bold px-4 py-2 rounded-lg transition"
                      >
                        Fermer la boutique
                      </button>
                    </div>
                  </div>
                </div>

              </div>
            )}

          </div>
        </div>
      </div>

      {/* Confirmation visuelle des actions (ajout, modification, suppression) */}
      {toasts}
    </MainLayout>
  );
}
