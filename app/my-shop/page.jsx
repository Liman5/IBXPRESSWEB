"use client";
import {SellerBenefits} from "../components/benefits/SellerBenefits"
import { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { formatNumber } from "../lib/formatNumber";
import {
  loadPromos as loadRemotePromos,
  loadShop as loadRemoteShop,
  payloadToDelivery,
  payloadToPromo,
  payloadToShop,
  pushPromos,
  saveShop as saveRemoteShop,
  shopToPayload,
  diffShopPayload,
} from "../lib/seller/shopClient";
import { useSellerProducts, isRealProductId } from "../lib/products/useSellerProducts";
import { supabase } from "../lib/supabaseClient";
import ProductFormModal from "../components/seller/ProductFormModal";
import SellerBadgesPanel from "../components/seller/SellerBadgesPanel";
import { useToast } from "../components/ui/Toast";
import MediaUploader from "../components/storage/MediaUploader";
import ProductImageField from "../components/storage/ProductImageField";
import SellerRealProductMedia from "../components/storage/SellerRealProductMedia";
import LiveButton from "../components/live/LiveButton";

/* ─── Storage keys ─── */
const PRODUCTS_KEY  = "ibx_seller_products";
const SETTINGS_KEY  = "ibx_seller_settings";
const SHOP_KEY      = "ibx_seller_shop";
const PROMOS_KEY    = "ibx_seller_promos";

/* ─── Defaults ─── */
const DEFAULT_SHOP = {
  banner: "",
  tagline: "Bienvenue dans ma boutique",
  theme: "orange",
  featured: [],
  collections: [],
  tiktokUrl: "",
  isLive: false,
  location: "",
  locationUrl: "",
  shopPhotos: ["", "", ""],
  payments: { moov: true, yas: true, visa: false },
  responseTime: "< 1 heure",
  country: "",
  verified: false,
};

const DEFAULT_DELIVERY = { minDays: 1, maxDays: 5, zones: "", freeAbove: "" };

const DEFAULT_PROMO = { type: "flash", label: "", discount: 10, code: "", minOrder: 0, productIds: [], endDate: "", active: true };

const THEMES = [
  { id: "orange",  bg: "bg-orange-500",    text: "text-orange-500",    hex: "#f97316" },
  { id: "blue",    bg: "bg-blue-600",      text: "text-blue-600",      hex: "#2563eb" },
  { id: "green",   bg: "bg-emerald-500",   text: "text-emerald-500",   hex: "#10b981" },
  { id: "purple",  bg: "bg-purple-600",    text: "text-purple-600",    hex: "#9333ea" },
  { id: "rose",    bg: "bg-rose-500",      text: "text-rose-500",      hex: "#f43f5e" },
  { id: "amber",   bg: "bg-amber-500",     text: "text-amber-500",     hex: "#f59e0b" },
];

/**
 * Promotion réellement applicable à un produit.
 *
 * Une promotion DÉSACTIVÉE ou TERMINÉE (date de fin dépassée) ne s'applique
 * jamais : sans ce contrôle, une remise périmée continuait à s'afficher sur les
 * cartes produit — d'où des pourcentages que le vendeur n'attendait plus.
 */
function findActivePromo(promos, productId) {
  return (promos || []).find((promo) => {
    if (promo.active === false) return false;
    if (promo.endDate) {
      const end = new Date(`${promo.endDate}T23:59:59`);
      if (!Number.isNaN(end.getTime()) && end.getTime() < Date.now()) return false;
    }
    const targets = Array.isArray(promo.productIds) ? promo.productIds : [];
    return targets.length === 0 || targets.map(String).includes(String(productId));
  });
}

const NAV = [
  { id: "vitrine",    icon: "storefront",      label: "Vitrine"     },
  { id: "produits",   icon: "inventory_2",     label: "Produits"    },
  { id: "promotions", icon: "local_offer",     label: "Coupons et promotions"  },
  { id: "bandeaux",   icon: "auto_awesome",    label: "Bandeaux"    },
  { id: "apercu",     icon: "preview",         label: "Aperçu"      },
];

/* ─────────────────────────────────────────────
   Helper: small star rating
───────────────────────────────────────────── */
function Stars({ rating = 4.8 }) {
  return (
    <span className="flex items-center gap-0.5">
      {[1,2,3,4,5].map((i) => (
        <span key={i} className="material-icons text-amber-400" style={{ fontSize: "14px" }}>
          {i <= Math.floor(rating) ? "star" : i - 0.5 <= rating ? "star_half" : "star_border"}
        </span>
      ))}
    </span>
  );
}

/* ─────────────────────────────────────────────
   Helper: product status badges
───────────────────────────────────────────── */
function ProductBadges({ p, promos }) {
  // Même règle que partout : une promo désactivée ou terminée ne s'applique pas.
  const activePromo = findActivePromo(promos, p.id);
  const outOfStock = p.status && p.status !== "active";
  if (!outOfStock && !activePromo && !p.freeShipping) return null;
  return (
    <div className="flex flex-wrap gap-1 px-3 pb-3">
      {outOfStock && (
        <span className="flex items-center gap-1 text-xs font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block shrink-0" />
          Rupture
        </span>
      )}
      {activePromo && !outOfStock && (
        <span
          className="flex items-center gap-1 text-xs font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full"
          title={activePromo.label ? `Promotion « ${activePromo.label} »` : "Promotion active"}
        >
          <span className="material-icons" style={{ fontSize: "11px" }}>local_offer</span>
          -{activePromo.discount}%
          {activePromo.label ? ` ${activePromo.label}` : ""}
        </span>
      )}
      {p.freeShipping && !outOfStock && (
        <span className="flex items-center gap-1 text-xs font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
          <span className="material-icons" style={{ fontSize: "11px" }}>local_shipping</span>
          Gratuit
        </span>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════
   MAIN PAGE
═══════════════════════════════════════════ */
export default function MyShopPage() {
  const { user } = useAuth() || {};
  /**
   * Aperçu de la vitrine : les prix sont enregistrés en FCFA et AFFICHÉS dans la
   * devise choisie, comme sur la place de marché et la fiche produit. La SAISIE
   * des prix (formulaire produit) reste en FCFA, avec son libellé explicite.
   */
  const { money } = useDisplayCurrency();
  const [tab, setTab]           = useState("vitrine");
  useEffect(()=>{if(location.hash==="#promotions")setTab("promotions")},[])

  /* ── persistent state ── */
  const [settings,  setSettings]  = useState({ shopName: "Ma Boutique", shopDescription: "", shopLogo: "", contactPhone: "", contactEmail: "" });
  const [shop,      setShop]      = useState(DEFAULT_SHOP);
  const [delivery,  setDelivery]  = useState(DEFAULT_DELIVERY);
  /* ── produits : les produits RÉELS viennent de l'API (base de données) ── */
  const sellerProducts = useSellerProducts();
  const [demoProducts, setDemoProducts] = useState([]);
  const [prodSaving, setProdSaving] = useState(false);
  const [prodNotice, setProdNotice] = useState("");
  const { notify, toasts } = useToast();

  /**
   * Liste affichée : d'abord les produits réellement publiés (base), puis les
   * produits de démonstration conservés sur cet appareil (clairement étiquetés).
   */
  const products = useMemo(() => {
    const real = sellerProducts.products.map((row) => ({
      id: String(row.id),
      realId: String(row.id),
      isReal: true,
      title: row.name,
      category: row.category,
      price: Number(row.price),
      stock: Number(row.stock ?? 0),
      status: row.is_active === false ? "out_of_stock" : "active",
      image: row.image_url || (Array.isArray(row.images) ? row.images[0] : "") || "",
      description: row.description ?? "",
    }));

    const realIds = new Set(real.map((row) => row.id));

    // Les produits de démonstration ne doivent JAMAIS réapparaître en double :
    // une ancienne version enregistrait la liste fusionnée dans le navigateur,
    // ce qui dupliquait les produits réellement publiés (mêmes identifiants).
    const demo = demoProducts
      .filter((row) => row && row.id && !realIds.has(String(row.id)))
      .map((row) => ({ ...row, isReal: false }));

    return [...real, ...demo];
  }, [sellerProducts.products, demoProducts]);

  const [promos,    setPromos]    = useState([]);

  /* ── UI state ── */
  const [saved,          setSaved]          = useState(false);
  /* ── auto-computed stats (from localStorage) ── */
  const [autoFollowers,  setAutoFollowers]  = useState(0);
  const [autoMemberSince, setAutoMemberSince] = useState("");
  /**
   * Ventes et note RÉELLES de la boutique.
   * `seller_profiles.total_sales` et `.rating` ne sont jamais mises à jour par la
   * plateforme : s'y fier affichait 0 à vie. On calcule donc à partir des
   * données réelles — `products.sold` (incrémenté par `create_order`) et la
   * moyenne de la table `reviews` — exactement comme l'application mobile.
   */
  const [autoUnitsSold,   setAutoUnitsSold]   = useState(0);
  const [autoRating,      setAutoRating]      = useState(0);
  const [autoReviewCount, setAutoReviewCount] = useState(0);
  const [colModal,       setColModal]       = useState(false);
  const [colForm,        setColForm]        = useState({ name: "", productIds: [] });
  const [editColIdx,     setEditColIdx]     = useState(null);
  const [promoModal,     setPromoModal]     = useState(false);
  const [promoForm,      setPromoForm]      = useState(DEFAULT_PROMO);
  const [editPromoIdx,   setEditPromoIdx]   = useState(null);
  const [prodModal,      setProdModal]      = useState(false);
  const [prodForm,       setProdForm]       = useState({});
  const [editProdId,     setEditProdId]     = useState(null);
  /** Motif affiché si la boutique n'a pas pu être publiée / lue côté serveur. */
  const [remoteNotice,   setRemoteNotice]   = useState("");
  /** Erreur propre aux promotions (affichée dans l'onglet Promotions). */
  const [promoNotice,    setPromoNotice]    = useState("");
  /**
   * Dernier état serveur connu de la vitrine : sert à n'envoyer que les champs
   * modifiés (une valeur locale vide n'écrase plus la base).
   */
  const serverSnapshotRef = useRef(null);

  /* ── load from localStorage ── */
  useEffect(() => {
    const load = (key, fallback) => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
    const loadedSettings = load(SETTINGS_KEY, settings);
    setSettings(loadedSettings);
    setShop(load(SHOP_KEY, DEFAULT_SHOP));
    setDelivery(load("ibx_seller_delivery", DEFAULT_DELIVERY));
    // Nettoyage : une ancienne version enregistrait la liste fusionnée dans le
    // navigateur. Les entrées portant un identifiant de type UUID sont des
    // produits publiés : elles ne doivent pas rester dans la liste locale.
    const stored = load(PRODUCTS_KEY, []);
    const cleaned = Array.isArray(stored)
      ? stored.filter((row) => row && row.id && !isRealProductId(String(row.id)))
      : [];
    setDemoProducts(cleaned);
    if (cleaned.length !== (Array.isArray(stored) ? stored.length : 0)) {
      localStorage.setItem(PRODUCTS_KEY, JSON.stringify(cleaned));
    }
    setPromos(load(PROMOS_KEY, []).filter(p=>p.type!=="coupon"));
    /* auto-computed stats */
    setAutoMemberSince(loadedSettings.registrationDate || "");
    const followsMap = load("ibx_follows", {});
    setAutoFollowers(loadedSettings.sellerId ? (followsMap[loadedSettings.sellerId] || 0) : 0);
  }, []);

  /**
   * Ventes (unités) et note moyenne : calculées depuis les produits RÉELS de la
   * boutique. Sans avis, la note reste à 0 et l'interface affiche « — ».
   */
  useEffect(() => {
    const rows = sellerProducts.products ?? [];
    setAutoUnitsSold(rows.reduce((sum, row) => sum + (Number(row.sold) || 0), 0));

    const productIds = rows.map((row) => String(row.id)).filter((id) => id.length > 0);
    if (productIds.length === 0 || !supabase) {
      setAutoRating(0);
      setAutoReviewCount(0);
      return;
    }

    let active = true;
    void supabase
      .from("reviews")
      .select("rating")
      .in("product_id", productIds)
      .then(({ data }) => {
        if (!active) return;
        const values = (data ?? [])
          .map((row) => Number(row.rating))
          .filter((value) => Number.isFinite(value) && value > 0);
        setAutoReviewCount(values.length);
        setAutoRating(
          values.length > 0
            ? Math.round(
                (values.reduce((sum, value) => sum + value, 0) / values.length) * 10,
              ) / 10
            : 0,
        );
      });

    return () => {
      active = false;
    };
  }, [sellerProducts.products]);

  /**
   * Réglages partagés : dès qu'un vendeur est connecté, la boutique et les
   * promotions enregistrées en base (migrations 28 et 32) remplacent le cache
   * local. Elles sont donc les mêmes sur le site et dans l'application mobile.
   *
   * Les deux lectures sont INDÉPENDANTES et signalent leur échec : un problème de
   * boutique ne doit pas empêcher l'affichage des promotions (et inversement), et
   * aucune erreur ne doit rester invisible.
   */
  useEffect(() => {
    if (!user?.uid) return;
    let active = true;

    const sync = async () => {
      // 1) Vitrine.
      const shopResult = await loadRemoteShop();
      if (!active) return;

      if (!shopResult.ok) {
        setRemoteNotice(
          shopResult.reason === "signed_out"
            ? ""
            : `Boutique serveur illisible : ${shopResult.reason}`,
        );
      } else {
        const remoteShop = shopResult.data?.shop;
        if (remoteShop) {
          // Référence serveur : base de comparaison pour les enregistrements suivants.
          let localSettings = settings;
          try {
            const savedSettings = localStorage.getItem(SETTINGS_KEY);
            if (savedSettings) localSettings = JSON.parse(savedSettings);
          } catch {
            // Sans réglages locaux, on garde l'état courant.
          }

          serverSnapshotRef.current = shopToPayload({
            shop: payloadToShop(remoteShop, DEFAULT_SHOP),
            settings: localSettings,
            delivery: payloadToDelivery(remoteShop, DEFAULT_DELIVERY),
          });
          setShop(payloadToShop(remoteShop, DEFAULT_SHOP));
          setDelivery(payloadToDelivery(remoteShop, DEFAULT_DELIVERY));
        }
      }

      // 2) Promotions : lues même si la vitrine a échoué.
      const promosResult = await loadRemotePromos();
      if (!active) return;

      if (!promosResult.ok) {
        if (promosResult.reason !== "signed_out") {
          setPromoNotice(
            `Promotions non lues depuis la base : ${promosResult.reason}. ` +
              "Vérifiez que la migration `32_shop_collections.sql` est appliquée et que votre compte a bien un profil vendeur.",
          );
        }
        return;
      }

      setPromoNotice("");
      setPromos((promosResult.data?.promos ?? []).map(payloadToPromo).filter(p=>p.type!=="coupon"));
    };

    void sync();
    return () => { active = false; };
  }, [user?.uid]);

  /* ── persist helpers ── */
  const saveSettings = (s) => { setSettings(s); localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); };
  const saveShop     = (sh) => { setShop(sh);   localStorage.setItem(SHOP_KEY,      JSON.stringify(sh)); void syncShop(sh); };
  const saveDelivery = (d) => { setDelivery(d); localStorage.setItem("ibx_seller_delivery", JSON.stringify(d)); };
  const saveProducts = (p) => { setDemoProducts(p); localStorage.setItem(PRODUCTS_KEY, JSON.stringify(p)); };

  /**
   * Promotions : enregistrées localement PUIS publiées sur le serveur (création,
   * mise à jour, suppression). Sans session, la modification reste locale et la
   * page le signale explicitement.
   */
  const savePromos   = (pr) => {
    const previous = [...promos];
    setPromos(pr);
    localStorage.setItem(PROMOS_KEY, JSON.stringify(pr));

    if (!user?.uid) {
      setPromoNotice("Connectez-vous pour publier vos promotions : elles ne sont pour l'instant que sur cet appareil.");
      return;
    }

    setPromoNotice("");
    void pushPromos(previous, pr).then(async (result) => {
      if (!result.ok) {
        setPromoNotice(`Promotions non publiées : ${result.reason}`);
        notify("Promotions non publiées : vérifiez la connexion.", "error");
        return;
      }

      // Relecture depuis la base : la liste affichée est celle réellement
      // enregistrée (identifiants serveur compris), jamais une copie optimiste.
      const reloaded = await loadRemotePromos();
      if (reloaded.ok) {
        setPromos((reloaded.data?.promos ?? []).map(payloadToPromo));
      }
      setPromoNotice("");
      notify("Promotions publiées.", "success");
    });
  };

  /**
   * Envoi des réglages de la vitrine vers le serveur (partagés avec le mobile).
   *
   * On n'envoie QUE les champs modifiés par rapport au dernier état serveur connu :
   * une valeur locale encore vide ne peut plus écraser la bannière, le logo ou les
   * photos enregistrés (cause du bug « la bannière disparaît »).
   */
  const syncShop = async (sh) => {
    if (!user?.uid) {
      setRemoteNotice("Connectez-vous pour publier votre boutique : ces réglages ne sont pour l'instant que sur cet appareil.");
      return false;
    }

    const payload = shopToPayload({ shop: sh, settings, delivery });
    const reference = serverSnapshotRef.current;
    const changes = diffShopPayload(payload, reference);

    if (reference && Object.keys(changes).length === 0) return true;

    const result = await saveRemoteShop(changes);
    if (!result.ok) {
      setRemoteNotice(`Boutique non publiée : ${result.reason}`);
      return false;
    }

    // Nouvelle référence : l'état local devient l'état serveur connu.
    serverSnapshotRef.current = payload;
    setRemoteNotice("");
    return true;
  };

  const handleSave = () => { setSaved(true); setTimeout(() => setSaved(false), 2500); };

  /* theme helpers */
  const theme = THEMES.find((t) => t.id === shop.theme) || THEMES[0];

  /* ── product feature toggle ── */
  const toggleFeatured = (id) => {
    const featured = shop.featured.includes(id) ? shop.featured.filter((x) => x !== id) : [id, ...shop.featured];
    saveShop({ ...shop, featured });
  };

  /* ── product reorder ── */
  const moveProduct = (idx, dir) => {
    // Les produits publiés sont ordonnés par le serveur : on ne réordonne que
    // la liste de démonstration locale.
    const arr = [...demoProducts];
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    saveProducts(arr);
  };

  /* ── collections ── */
  const openNewCol   = () => { setEditColIdx(null); setColForm({ name: "", productIds: [] }); setColModal(true); };
  const openEditCol  = (i) => { setEditColIdx(i); setColForm({ ...shop.collections[i] }); setColModal(true); };
  const saveCol = () => {
    if (!colForm.name.trim()) return;
    const cols = [...shop.collections];
    if (editColIdx !== null) { cols[editColIdx] = { ...cols[editColIdx], ...colForm }; }
    else { cols.push({ id: "col" + Date.now(), ...colForm }); }
    saveShop({ ...shop, collections: cols });
    setColModal(false);
  };
  const deleteCol = (i) => { const cols = shop.collections.filter((_, idx) => idx !== i); saveShop({ ...shop, collections: cols }); };
  const toggleColProduct = (pid) => {
    const ids = colForm.productIds.includes(pid) ? colForm.productIds.filter((x) => x !== pid) : [...colForm.productIds, pid];
    setColForm({ ...colForm, productIds: ids });
  };

  /* ── promotions ── */
  const openNewPromo  = () => { setEditPromoIdx(null); setPromoForm(DEFAULT_PROMO); setPromoModal(true); };
  const openEditPromo = (i) => { setEditPromoIdx(i); setPromoForm({ ...promos[i] }); setPromoModal(true); };
  const savePromo = () => {
    if (!promoForm.label.trim()) return;
    const arr = [...promos];
    if (editPromoIdx !== null) { arr[editPromoIdx] = promoForm; }
    else { arr.push({ ...promoForm, id: "promo" + Date.now() }); }
    savePromos(arr);
    setPromoModal(false);
  };
  const deletePromo  = (i) => savePromos(promos.filter((_, idx) => idx !== i));
  const toggleActive = (i) => { const arr = [...promos]; arr[i].active = !arr[i].active; savePromos(arr); };

  /* ── product edit (from my-shop) : même formulaire que la page vendeur ── */
  const openEditProd = (p) => { setEditProdId(p.id); setProdForm(p); setProdModal(true); };

  /**
   * Enregistrement : les produits RÉELS passent par l'API (base de données). Le
   * formulaire est celui, complet, de la page vendeur (variantes, attributs,
   * SKU, livraison, médias) — les données sont donc identiques partout.
   */
  const saveProd = async (draft, realIdFromForm) => {
    const realId = realIdFromForm || (isRealProductId(editProdId) ? editProdId : null);

    if (realId) {
      setProdSaving(true);
      const result = await sellerProducts.save(realId, {
        ...draft,
        isActive: true,
      });
      setProdSaving(false);

      if (!result.ok) {
        setProdNotice(`Produit non enregistré : ${result.message}`);
        return;
      }
      setProdNotice("");
      setProdModal(false);
      notify("Produit modifié.", "success");
      return;
    }

    // Produit de démonstration : stocké sur cet appareil uniquement.
    // On ne réécrit QUE la liste de démonstration : y enregistrer la liste
    // fusionnée (réels + démo) dupliquerait les produits publiés.
    /*
     * NOUVEAU PRODUIT : création RÉELLE via l'API.
     *
     * Avant, ce chemin ne faisait qu'un enregistrement local (« démo ») : le
     * produit n'existait pas en base, donc les images/vidéo choisies dans le
     * formulaire ne pouvaient JAMAIS être envoyées (il fallait enregistrer, puis
     * rouvrir le produit pour ajouter les médias).
     *
     * Désormais : on crée le produit, on garde le formulaire OUVERT sur ce
     * produit (`realId` renseigné) et `ProductImageField` téléverse
     * automatiquement les fichiers déjà sélectionnés.
     */
    setProdSaving(true);
    const created = await sellerProducts.save(null, { ...draft, isActive: true });
    setProdSaving(false);

    if (!created.ok) {
      setProdNotice(`Produit non enregistré : ${created.message}`);
      return;
    }

    if (created.productId) {
      setEditProdId(created.productId);
      setProdForm((current) => ({ ...current, ...draft, realId: created.productId }));
      setProdNotice("Produit publié · envoi des images et de la vidéo sélectionnées…");
      notify("Produit publié dans le marketplace.", "success");
      // Le modal RESTE ouvert : c'est ce qui permet l'envoi des médias.
      return;
    }

    setProdModal(false);
    notify("Produit publié.", "success");
  };

  const deleteProd = async (id) => {
    if (isRealProductId(id)) {
      const result = await sellerProducts.remove(id);
      if (!result.ok) setProdNotice(`Suppression impossible : ${result.message}`);
      const featured = shop.featured.filter((x) => x !== id);
      saveShop({ ...shop, featured });
      return;
    }

    saveProducts(demoProducts.filter((p) => p.id !== id));
    const featured = shop.featured.filter((x) => x !== id);
    saveShop({ ...shop, featured });
  };

  /* ─────────────────────────────────────────────────────────────────
     RENDER
  ───────────────────────────────────────────────────────────────── */
  return (
    <MainLayout>
      {/* ── Formulaire produit PARTAGÉ : identique à la page vendeur ── */}
      <ProductFormModal
        visible={prodModal}
        product={prodForm}
        saving={prodSaving}
        notice={prodNotice}
        onClose={() => setProdModal(false)}
        onSubmitted={(draft, realId) => void saveProd(draft, realId)}
      />

      {/* ── Collection modal ── */}
      {colModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h3 className="font-extrabold text-gray-900">{editColIdx !== null ? "Modifier la collection" : "Nouvelle collection"}</h3>
              <button onClick={() => setColModal(false)} className="p-2 hover:bg-gray-100 rounded-xl"><span className="material-icons text-gray-500">close</span></button>
            </div>
            <div className="p-5 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Nom de la collection</label>
                <input value={colForm.name} onChange={(e) => setColForm({ ...colForm, name: e.target.value })}
                  placeholder="Ex : Nouveautés, Best-sellers, Soldes..."
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-2">Produits dans cette collection</label>
                {products.length === 0 ? (
                  <p className="text-xs text-gray-400">Aucun produit. Ajoutez-en depuis le tableau de bord.</p>
                ) : (
                  <div className="flex flex-col gap-2 max-h-52 overflow-y-auto">
                    {products.map((p) => (
                      <label key={p.id} className="flex items-center gap-3 p-2 rounded-xl hover:bg-gray-50 cursor-pointer">
                        <input type="checkbox" checked={colForm.productIds.includes(p.id)} onChange={() => toggleColProduct(p.id)}
                          className="w-4 h-4 accent-orange-500" />
                        {p.image && <img src={p.image} alt={p.title} className="w-9 h-9 rounded-lg object-cover shrink-0" />}
                        <span className="text-sm text-gray-800 flex-1 min-w-0 truncate">{p.title}</span>
                        <span className="text-xs font-bold text-orange-500 shrink-0">{money(p.price, p.currency)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-3 p-5">
              <button onClick={() => setColModal(false)} className="flex-1 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 text-sm">Annuler</button>
              <button onClick={saveCol} disabled={!colForm.name.trim()}
                className="flex-1 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 text-sm disabled:opacity-50">
                {editColIdx !== null ? "Enregistrer" : "Créer la collection"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Promo modal ── */}
      {promoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h3 className="font-extrabold text-gray-900">{editPromoIdx !== null ? "Modifier la promotion" : "Nouvelle promotion"}</h3>
              <button onClick={() => setPromoModal(false)} className="p-2 hover:bg-gray-100 rounded-xl"><span className="material-icons text-gray-500">close</span></button>
            </div>
            <div className="p-5 flex flex-col gap-4">
              {/* Type */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Type</label>
                <div className="flex gap-2">
                  {[
                    { v: "flash",   label: "Vente Flash",    icon: "bolt"          },

                    { v: "bundle",  label: "Pack / Bundle",  icon: "redeem"        },
                  ].map((t) => (
                    <button key={t.v} onClick={() => setPromoForm({ ...promoForm, type: t.v })}
                      className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-xl border-2 text-xs font-semibold transition-all ${promoForm.type === t.v ? "border-orange-500 bg-orange-50 text-orange-600" : "border-gray-100 text-gray-500 hover:border-gray-300"}`}>
                      <span className="material-icons text-lg">{t.icon}</span>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Label */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Libellé *</label>
                <input value={promoForm.label} onChange={(e) => setPromoForm({ ...promoForm, label: e.target.value })}
                  placeholder="Ex : Soldes d'été -20%"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
              </div>
              {/* Discount + end date */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Remise (%)</label>
                  <input type="number" min="1" max="100" value={promoForm.discount} onChange={(e) => setPromoForm({ ...promoForm, discount: Number(e.target.value) })}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Date de fin</label>
                  <input type="date" value={promoForm.endDate} onChange={(e) => setPromoForm({ ...promoForm, endDate: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                </div>
              </div>
              {/* Coupon code */}
              {promoForm.type === "coupon" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Code promo</label>
                    <input value={promoForm.code} onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })}
                      placeholder="EX: SUMMER20"
                      className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-orange-400" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Commande min. ($)</label>
                    <input type="number" min="0" value={promoForm.minOrder} onChange={(e) => setPromoForm({ ...promoForm, minOrder: Number(e.target.value) })}
                      className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                  </div>
                </div>
              )}
              {/* Products */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-2">
                  Produits concernés <span className="text-gray-400 font-normal">(vide = tous les produits)</span>
                </label>
                {products.length === 0 ? (
                  <p className="text-xs text-gray-400">Aucun produit disponible.</p>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                    {products.map((p) => (
                      <label key={p.id} className="flex items-center gap-3 p-2 rounded-xl hover:bg-gray-50 cursor-pointer">
                        <input type="checkbox" checked={promoForm.productIds.includes(p.id)} onChange={() => {
                          const ids = promoForm.productIds.includes(p.id) ? promoForm.productIds.filter((x) => x !== p.id) : [...promoForm.productIds, p.id];
                          setPromoForm({ ...promoForm, productIds: ids });
                        }} className="w-4 h-4 accent-orange-500" />
                        <span className="text-sm text-gray-800 flex-1 truncate">{p.title}</span>
                        <span className="text-xs font-bold text-orange-500">{money(p.price, p.currency)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-3 p-5">
              <button onClick={() => setPromoModal(false)} className="flex-1 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 text-sm">Annuler</button>
              <button onClick={savePromo} disabled={!promoForm.label.trim()}
                className="flex-1 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 text-sm disabled:opacity-50">
                {editPromoIdx !== null ? "Enregistrer" : "Créer la promotion"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ Page ══ */}
      <div className="max-w-7xl mx-auto px-4 py-8">
        {remoteNotice && (
          <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-sm mb-6">
            <span className="material-icons text-base" aria-hidden="true">info</span>
            {remoteNotice}
          </div>
        )}
        {/* Header */}
        <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <Link href="/seller-dashboard" className="p-2 hover:bg-gray-100 rounded-xl transition-colors">
              <span className="material-icons text-gray-500">arrow_back</span>
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-gray-900">Ma Boutique</h1>
              <p className="text-gray-500 text-sm">{settings.shopName || "Boutique sans nom"}</p>
            </div>
          </div>
          <div className="flex gap-3 flex-wrap">
            {/* Bouton LIVE : visible seulement si LIVE_ENABLED est actif. */}
            <LiveButton variant="start" />
            <button onClick={() => setTab("apercu")}
              className="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm">
              <span className="material-icons text-base" aria-hidden="true">preview</span>
              Aperçu client
            </button>
            <button onClick={() => { saveSettings(settings); saveShop(shop); saveDelivery(delivery); handleSave(); }}
              className="flex items-center gap-2 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors">
              <span className="material-icons text-base" aria-hidden="true">save</span>
              Enregistrer
            </button>
            {saved && <span className="flex items-center gap-1 text-green-600 text-sm font-semibold self-center"><span className="material-icons text-base">check_circle</span>{user?.uid ? "Publié sur le site et le mobile !" : "Enregistré sur cet appareil !"}</span>}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Sidebar */}
          <aside className="lg:w-56 shrink-0">
            <nav className="bg-white rounded-2xl border border-gray-100 p-2 flex flex-row lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
              {NAV.map((item) => (
                <button key={item.id} onClick={() => setTab(item.id)}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${tab === item.id ? "bg-orange-500 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                  <span className="material-icons text-base" aria-hidden="true">{item.icon}</span>
                  {item.label}
                </button>
              ))}
            </nav>
          </aside>

          <div className="flex-1 min-w-0">

            {/* ════ VITRINE ════ */}
            {tab === "vitrine" && (
              <div className="flex flex-col gap-6">
                {/* Banner */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">image</span>
                    Bannière &amp; Logo
                  </h2>
                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">
                        Bannière (1200×300 recommandé)
                      </label>
                      {/* Remplace l'ancien champ « URL » : téléversement direct vers
                          le bucket public Cloudflare R2. */}
                      <MediaUploader
                        scope="shop_banner"
                        kind="banner"
                        accept="image/*"
                        compact
                        label="Téléverser une bannière"
                        hint="JPEG, PNG, WEBP ou GIF — 8 Mo maximum."
                        onUploaded={(result) => {
                          if (!result.publicUrl) return;
                          const next = { ...shop, banner: result.publicUrl };
                          setShop(next);
                          // Publication IMMÉDIATE en base : sans cela la bannière
                          // n'apparaissait sur la boutique (web et mobile) qu'après
                          // un clic manuel sur « Enregistrer ».
                          saveShop(next);
                        }}
                      />
                    </div>
                    {shop.banner && (
                      <div className="rounded-2xl overflow-hidden border border-gray-100 h-36 bg-gray-50">
                        <img src={shop.banner} alt="banner" className="w-full h-full object-cover" />
                      </div>
                    )}
                    {!shop.banner && (
                      <div className="rounded-2xl border-2 border-dashed border-gray-200 h-36 flex flex-col items-center justify-center gap-2 text-gray-400">
                        <span className="material-icons text-3xl">add_photo_alternate</span>
                        <span className="text-sm">Ajoutez une bannière pour personnaliser votre boutique</span>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Logo</label>
                        <MediaUploader
                          scope="shop_logo"
                          kind="logo"
                          accept="image/*"
                          compact
                          label="Téléverser un logo"
                          hint="JPEG, PNG, WEBP ou GIF — 4 Mo maximum."
                          onUploaded={(result) => {
                            if (!result.publicUrl) return;
                            const next = { ...shop, logo: result.publicUrl };
                            setShop(next);
                            // Le logo était enregistré UNIQUEMENT dans le stockage
                            // local du navigateur : il n'apparaissait donc jamais sur
                            // la boutique publique (ni web ni mobile). On publie en base.
                            saveShop(next);
                            saveSettings({ ...settings, shopLogo: result.publicUrl });
                          }}
                        />
                        {(shop.logo || settings.shopLogo) && (
                          <img
                            src={shop.logo || settings.shopLogo}
                            alt="logo"
                            className="mt-2 w-14 h-14 rounded-xl object-cover border border-gray-100"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Nom de la boutique</label>
                        <input type="text" value={settings.shopName} onChange={(e) => saveSettings({ ...settings, shopName: e.target.value })}
                          className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Boutique, coordonnées, réseaux et livraison */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">storefront</span>
                    Informations de la boutique
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Catégorie</label>
                      <input value={settings.category || ""} onChange={(e) => saveSettings({ ...settings, category: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Adresse</label>
                      <input value={settings.address || ""} onChange={(e) => saveSettings({ ...settings, address: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" />
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">share</span>
                    Réseaux sociaux
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {["facebook", "instagram", "tiktok", "whatsapp"].map((network) => (
                      <div key={network}>
                        <label className="block text-xs font-semibold text-gray-600 mb-1 capitalize">{network}</label>
                        <input value={settings[network] || ""} onChange={(e) => saveSettings({ ...settings, [network]: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">local_shipping</span>
                    Livraison
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Délai min (jours)</label><input type="number" min="0" value={delivery.minDays} onChange={(e) => saveDelivery({ ...delivery, minDays: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Délai max (jours)</label><input type="number" min="0" value={delivery.maxDays} onChange={(e) => saveDelivery({ ...delivery, maxDays: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Zones de livraison</label><input value={delivery.zones} onChange={(e) => saveDelivery({ ...delivery, zones: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" /></div>
                    <div><label className="block text-xs font-semibold text-gray-600 mb-1">Livraison gratuite dès (FCFA)</label><input type="number" min="0" value={delivery.freeAbove} onChange={(e) => saveDelivery({ ...delivery, freeAbove: e.target.value })} className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm" /></div>
                  </div>
                </div>

                {/* Tagline & Description */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">edit_note</span>
                    Textes &amp; Description
                  </h2>
                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Accroche (tagline)</label>
                      <input type="text" value={shop.tagline} onChange={(e) => setShop({ ...shop, tagline: e.target.value })}
                        placeholder="Ex : Qualité premium, livraison rapide !"
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Description de la boutique</label>
                      <textarea rows={4} value={settings.shopDescription} onChange={(e) => saveSettings({ ...settings, shopDescription: e.target.value })}
                        placeholder="Décrivez votre boutique, vos valeurs, votre spécialité..."
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none" />
                    </div>
                  </div>
                </div>

                {/* Theme color */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">palette</span>
                    Couleur principale
                  </h2>
                  <div className="flex gap-3 flex-wrap">
                    {THEMES.map((t) => (
                      <button key={t.id} onClick={() => setShop({ ...shop, theme: t.id })}
                        className={`w-10 h-10 rounded-xl ${t.bg} transition-all ${shop.theme === t.id ? "ring-4 ring-offset-2 ring-gray-400 scale-110" : "hover:scale-105"}`}
                        title={t.id}
                      />
                    ))}
                  </div>
                </div>

                {/* Contact */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">contact_phone</span>
                    Informations de contact
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Email</label>
                      <input type="email" value={settings.contactEmail} onChange={(e) => saveSettings({ ...settings, contactEmail: e.target.value })}
                        placeholder={user?.email || "email@example.com"}
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Téléphone / WhatsApp</label>
                      <input type="tel" value={settings.contactPhone} onChange={(e) => saveSettings({ ...settings, contactPhone: e.target.value })}
                        placeholder="+213..."
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                  </div>
                </div>

                {/* Profil & Statistiques */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">bar_chart</span>
                    Profil &amp; Statistiques
                  </h2>
                  {/* Auto-computed stats */}
                  <div className="grid grid-cols-3 gap-3 mb-4">
                    <div className="bg-gray-50 rounded-xl p-3 text-center">
                      <span className="material-icons text-orange-400 text-base">sell</span>
                      <p className="text-lg font-extrabold text-gray-900 leading-tight">{autoUnitsSold > 0 ? formatNumber(autoUnitsSold) : "—"}</p>
                      <p className="text-[10px] text-gray-400">Ventes (unités)</p>
                    </div>
                    <div className="bg-gray-50 rounded-xl p-3 text-center">
                      <span className="material-icons text-orange-400 text-base">group</span>
                      <p className="text-lg font-extrabold text-gray-900 leading-tight">{autoFollowers > 0 ? formatNumber(autoFollowers) : "—"}</p>
                      <p className="text-[10px] text-gray-400">Abonnés</p>
                    </div>
                    <div className="bg-gray-50 rounded-xl p-3 text-center">
                      <span className="material-icons text-orange-400 text-base">calendar_month</span>
                      <p className="text-sm font-bold text-gray-900 leading-tight mt-0.5">{autoMemberSince || "—"}</p>
                      <p className="text-[10px] text-gray-400">Membre depuis</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 mb-4">Ces données sont calculées automatiquement (commandes livrées · abonnés clients · date d&apos;inscription).</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Pays</label>
                      <input type="text" value={shop.country || ""} onChange={(e) => setShop({ ...shop, country: e.target.value })}
                        placeholder="Ex : Togo, France, Sénégal..."
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Délai de réponse</label>
                      <input type="text" value={shop.responseTime || ""} onChange={(e) => setShop({ ...shop, responseTime: e.target.value })}
                        placeholder="Ex : &lt; 1 heure"
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                  </div>
                  {/* Verified toggle */}
                  <div className={`flex items-center justify-between mt-4 p-4 rounded-xl border transition-colors ${shop.verified ? "border-blue-200 bg-blue-50" : "border-gray-100 bg-gray-50"}`}>
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${shop.verified ? "bg-blue-500" : "bg-gray-200"}`}>
                        <span className="material-icons text-white" style={{ fontSize: "18px" }}>verified</span>
                      </div>
                      <div>
                        <div className="font-semibold text-gray-900 text-sm">Vendeur vérifié</div>
                        <div className="text-xs text-gray-400">Affiche un badge ✓ bleu sur votre logo</div>
                      </div>
                    </div>
                    <button onClick={() => saveShop({ ...shop, verified: !shop.verified })}
                      className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${shop.verified ? "bg-blue-500" : "bg-gray-200"}`}>
                      <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${shop.verified ? "left-7" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                {/* TikTok Live */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.27 8.27 0 004.84 1.55V6.79a4.85 4.85 0 01-1.07-.1z" />
                    </svg>
                    TikTok Live
                  </h2>
                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Lien de votre profil TikTok</label>
                      <input type="url" value={shop.tiktokUrl || ""} onChange={(e) => setShop({ ...shop, tiktokUrl: e.target.value })}
                        placeholder="https://www.tiktok.com/@votrenom"
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                    <div className={`flex items-center justify-between p-4 rounded-xl transition-colors ${shop.isLive ? "bg-red-50 border border-red-200" : "bg-gray-50"}`}>
                      <div>
                        <div className="font-semibold text-gray-900 flex items-center gap-2">
                          {shop.isLive && (
                            <span className="relative flex w-2.5 h-2.5">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
                            </span>
                          )}
                          {shop.isLive ? "Je suis en live !" : "Je suis en live"}
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">Affiche un badge animé sur votre boutique</div>
                      </div>
                      <button onClick={() => saveShop({ ...shop, isLive: !shop.isLive })}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${shop.isLive ? "bg-red-500" : "bg-gray-200"}`}>
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${shop.isLive ? "left-7" : "left-1"}`} />
                      </button>
                    </div>
                    {shop.isLive && shop.tiktokUrl && (
                      <div className="flex items-center gap-3 p-3 bg-red-50 rounded-xl border border-red-100">
                        <span className="relative flex w-3 h-3 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
                        </span>
                        <span className="text-sm text-red-700 font-semibold">Votre badge LIVE est visible par vos visiteurs !</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Localisation */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">location_on</span>
                    Localisation
                  </h2>
                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Adresse / Quartier</label>
                      <input type="text" value={shop.location || ""} onChange={(e) => setShop({ ...shop, location: e.target.value })}
                        placeholder="Ex : Quartier Bè, Lomé, Togo"
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Lien Google Maps (optionnel)</label>
                      <input type="url" value={shop.locationUrl || ""} onChange={(e) => setShop({ ...shop, locationUrl: e.target.value })}
                        placeholder="https://maps.google.com/..."
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    </div>
                  </div>
                </div>

                {/* Photos du lieu */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">photo_library</span>
                    Photos du lieu <span className="text-xs font-normal text-gray-400 ml-1">(max. 3 photos)</span>
                  </h2>
                  <div className="grid grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex flex-col gap-2">
                        {(shop.shopPhotos?.[i]) ? (
                          <div className="relative group">
                            <img src={shop.shopPhotos[i]} alt={`photo ${i + 1}`}
                              className="w-full h-28 object-cover rounded-xl border border-gray-100" />
                            <button onClick={() => { const ph = [...(shop.shopPhotos || ["","",""])]; ph[i] = ""; const next = { ...shop, shopPhotos: ph }; setShop(next); saveShop(next); }}
                              className="absolute top-1.5 right-1.5 w-6 h-6 bg-black/50 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <span className="material-icons" style={{ fontSize: "14px" }}>close</span>
                            </button>
                          </div>
                        ) : (
                          <div className="w-full h-28 rounded-xl border-2 border-dashed border-gray-200 flex flex-col items-center justify-center gap-1 text-gray-300">
                            <span className="material-icons text-2xl">add_a_photo</span>
                            <span className="text-xs">Photo {i + 1}</span>
                          </div>
                        )}
                        <MediaUploader
                          scope="shop_gallery"
                          kind="gallery"
                          replaceIndex={i}
                          accept="image/*"
                          compact
                          label={shop.shopPhotos?.[i] ? `Remplacer la photo ${i + 1}` : `Photo ${i + 1}`}
                          hint="8 Mo maximum."
                          onUploaded={(result) => {
                            if (!result.publicUrl) return;
                            const photos = [...(shop.shopPhotos || ["", "", ""])];
                            photos[i] = result.publicUrl;
                            const next = { ...shop, shopPhotos: photos };
                            setShop(next);
                            // Publication immédiate en base (visible sur le web ET
                            // dans l'application, sans clic supplémentaire).
                            saveShop(next);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Moyens de paiement */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <h2 className="font-bold text-gray-900 mb-5 flex items-center gap-2">
                    <span className="material-icons text-orange-500">payments</span>
                    Moyens de paiement acceptés
                  </h2>
                  <div className="flex flex-col gap-3">
                    {/* Moov Money */}
                    <div className={`flex items-center gap-4 p-4 rounded-xl border transition-colors ${
                      shop.payments?.moov ? "border-blue-200 bg-blue-50" : "border-gray-100 bg-gray-50"
                    }`}>
                      <div className="w-12 h-12 rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center shrink-0 overflow-hidden">
                        <svg viewBox="0 0 100 100" className="w-10 h-10">
                          <rect width="100" height="100" rx="12" fill="#0066B3" />
                          <text x="50" y="38" textAnchor="middle" fill="white" fontSize="13" fontWeight="bold" fontFamily="Arial">MOOV</text>
                          <text x="50" y="58" textAnchor="middle" fill="#F47920" fontSize="11" fontWeight="bold" fontFamily="Arial">MONEY</text>
                          <rect x="15" y="64" width="70" height="4" rx="2" fill="#F47920" />
                        </svg>
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold text-gray-900 text-sm">Moov Money</div>
                        <div className="text-xs text-gray-400">Paiement mobile Moov Africa Togo</div>
                      </div>
                      <button onClick={() => setShop({ ...shop, payments: { ...(shop.payments || {}), moov: !shop.payments?.moov } })}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                          shop.payments?.moov ? "bg-blue-500" : "bg-gray-200"
                        }`}>
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${
                          shop.payments?.moov ? "left-7" : "left-1"
                        }`} />
                      </button>
                    </div>

                    {/* Yas Togo */}
                    <div className={`flex items-center gap-4 p-4 rounded-xl border transition-colors ${
                      shop.payments?.yas ? "border-yellow-200 bg-yellow-50" : "border-gray-100 bg-gray-50"
                    }`}>
                      <div className="w-12 h-12 rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center shrink-0 overflow-hidden">
                        <svg viewBox="0 0 100 100" className="w-10 h-10">
                          <rect width="100" height="100" rx="12" fill="#FFCC00" />
                          <text x="50" y="44" textAnchor="middle" fill="#222" fontSize="22" fontWeight="900" fontFamily="Arial">YAS</text>
                          <text x="50" y="64" textAnchor="middle" fill="#222" fontSize="10" fontWeight="bold" fontFamily="Arial">FLOOZ</text>
                        </svg>
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold text-gray-900 text-sm">Yas (Flooz)</div>
                        <div className="text-xs text-gray-400">Paiement mobile Atlantique Telecom Togo</div>
                      </div>
                      <button onClick={() => setShop({ ...shop, payments: { ...(shop.payments || {}), yas: !shop.payments?.yas } })}
                        className={`relative w-12 h-6 rounded-full transition-colors shrink-0 ${
                          shop.payments?.yas ? "bg-yellow-400" : "bg-gray-200"
                        }`}>
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${
                          shop.payments?.yas ? "left-7" : "left-1"
                        }`} />
                      </button>
                    </div>

                    {/* Visa — bientôt disponible */}
                    <div className="flex items-center gap-4 p-4 rounded-xl border border-gray-100 bg-gray-50 opacity-60">
                      <div className="w-12 h-12 rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center shrink-0">
                        <svg viewBox="0 0 100 60" className="w-10">
                          <rect width="100" height="60" rx="8" fill="#1A1F71" />
                          <text x="50" y="40" textAnchor="middle" fill="white" fontSize="28" fontWeight="900" fontFamily="Arial" fontStyle="italic">VISA</text>
                        </svg>
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold text-gray-500 text-sm flex items-center gap-2">
                          Carte Visa / Mastercard
                          <span className="text-xs bg-gray-200 text-gray-500 px-2 py-0.5 rounded-full font-normal">Bientôt disponible</span>
                        </div>
                        <div className="text-xs text-gray-400">Paiement par carte bancaire internationale</div>
                      </div>
                      <div className="w-12 h-6 rounded-full bg-gray-200 opacity-50 shrink-0" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ════ PRODUITS ════ */}
            {tab === "produits" && (
              <div className="flex flex-col gap-6">
                {/* Médias R2 des produits réellement publiés (Cloudflare R2) */}
                <SellerRealProductMedia />

                {/* Product cards grid */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <div className="flex items-center justify-between mb-5">
                    <h2 className="font-bold text-gray-900 flex items-center gap-2">
                      <span className="material-icons text-orange-500">inventory_2</span>
                      Mes produits
                    </h2>
                    <Link href="/seller-dashboard"
                      className="flex items-center gap-1.5 text-sm text-white font-semibold bg-orange-500 px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">
                      <span className="material-icons text-base">add</span>
                      Ajouter un produit
                    </Link>
                  </div>
                  {products.length === 0 ? (
                    <div className="text-center py-14 border-2 border-dashed border-gray-100 rounded-xl">
                      <span className="material-icons text-5xl text-gray-200 block mb-3">inventory_2</span>
                      <p className="text-gray-500 font-semibold mb-1">Aucun produit</p>
                      <p className="text-gray-400 text-sm">Ajoutez vos produits depuis le tableau de bord vendeur.</p>
                      <Link href="/seller-dashboard" className="inline-flex items-center gap-2 mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 text-sm">
                        <span className="material-icons text-base">add</span>Ajouter un produit
                      </Link>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
                      {products.map((p, idx) => {
                        // Promotion réellement active à ce jour (voir findActivePromo).
                        const activePromo = findActivePromo(promos, p.id);
                        const discounted = activePromo ? (p.price * (1 - activePromo.discount / 100)).toFixed(2) : null;
                        const isFeatured = shop.featured.includes(p.id);
                        return (
                          <div key={p.id} className={`relative flex flex-col rounded-2xl border overflow-hidden group transition-shadow hover:shadow-lg ${
                            p.status !== "active" ? "border-red-100 bg-red-50/30" : "border-gray-100 bg-white"
                          }`}>
                            {/* Provenance : produit publié (base) ou démonstration locale */}
                            <div className="absolute top-1 right-1 z-10">
                              {p.isReal ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                                  Publié
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                                  Démonstration
                                </span>
                              )}
                            </div>
                            {/* Status ribbon */}
                            {p.status !== "active" && (
                              <div className="absolute top-0 left-0 right-0 z-10 text-center text-xs font-bold text-red-600 bg-red-100 py-0.5 flex items-center justify-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse inline-block" />
                                Rupture de stock
                              </div>
                            )}
                            {/* Promo badge */}
                            {activePromo && p.status === "active" && (
                              <div className="absolute top-2 left-2 z-10 bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">-{activePromo.discount}%</div>
                            )}
                            {/* Featured star */}
                            <button onClick={() => toggleFeatured(p.id)}
                              className="absolute top-2 right-2 z-10 w-7 h-7 flex items-center justify-center rounded-full bg-white/80 shadow hover:bg-white transition-colors"
                              title={isFeatured ? "Retirer des mis en avant" : "Mettre en avant"}>
                              <span className={`material-icons text-base ${isFeatured ? "text-amber-400" : "text-gray-300"}`}>star</span>
                            </button>
                            {/* Image */}
                            <div className={`relative overflow-hidden ${p.status !== "active" ? "mt-5" : ""}`}>
                              {p.image ? (
                                <img src={p.image} alt={p.title} className="w-full h-36 object-cover group-hover:scale-105 transition-transform duration-300" />
                              ) : (
                                <div className="w-full h-36 bg-gray-100 flex items-center justify-center">
                                  <span className="material-icons text-4xl text-gray-300">image</span>
                                </div>
                              )}
                            </div>
                            {/* Info */}
                            <div className="p-3 flex-1 flex flex-col">
                              <p className="text-sm font-bold text-gray-900 truncate">{p.title}</p>
                              {p.category && <p className="text-xs text-gray-400 mt-0.5">{p.category}</p>}
                              <div className="flex items-baseline gap-1.5 mt-1.5">
                                {discounted ? (
                                  <>
                                    <span className="text-base font-extrabold text-orange-500">{money(discounted, p.currency)}</span>
                                    <span className="text-xs text-gray-400 line-through">{money(p.price, p.currency)}</span>
                                  </>
                                ) : (
                                  <span className="text-base font-extrabold text-orange-500">{money(p.price, p.currency)}</span>
                                )}
                                {p.stock !== undefined && p.stock !== "" && (
                                  <span className="ml-auto text-xs text-gray-400">Stock: {p.stock}</span>
                                )}
                              </div>
                              {p.freeShipping && (
                                <span className="mt-1 text-xs font-semibold text-green-600 flex items-center gap-1">
                                  <span className="material-icons" style={{ fontSize: "11px" }}>local_shipping</span>Livraison gratuite
                                </span>
                              )}
                            </div>
                            {/* Reorder + actions */}
                            <div className="flex items-center border-t border-gray-100 px-3 py-2 gap-1">
                              <button onClick={() => moveProduct(idx, -1)} disabled={idx === 0}
                                className="p-1 hover:bg-gray-100 rounded-lg disabled:opacity-30 transition-colors">
                                <span className="material-icons text-gray-400" style={{ fontSize: "16px" }}>arrow_back</span>
                              </button>
                              <button onClick={() => moveProduct(idx, 1)} disabled={idx === products.length - 1}
                                className="p-1 hover:bg-gray-100 rounded-lg disabled:opacity-30 transition-colors">
                                <span className="material-icons text-gray-400" style={{ fontSize: "16px" }}>arrow_forward</span>
                              </button>
                              <div className="flex-1" />
                              <button onClick={() => openEditProd(p)}
                                className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 text-blue-600 font-semibold rounded-lg hover:bg-blue-100 text-xs transition-colors">
                                <span className="material-icons text-sm">edit</span>Modifier
                              </button>
                              <button onClick={() => deleteProd(p.id)}
                                className="p-1.5 hover:bg-red-50 rounded-lg transition-colors">
                                <span className="material-icons text-red-400 text-base">delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Collections */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-bold text-gray-900 flex items-center gap-2">
                      <span className="material-icons text-orange-500">folder_special</span>
                      Collections &amp; Rayons
                    </h2>
                    <button onClick={openNewCol}
                      className="flex items-center gap-1.5 text-sm text-white font-semibold bg-orange-500 px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">
                      <span className="material-icons text-base">add</span>
                      Nouvelle collection
                    </button>
                  </div>
                  {shop.collections.length === 0 ? (
                    <div className="text-center py-10 border-2 border-dashed border-gray-100 rounded-xl">
                      <span className="material-icons text-4xl text-gray-200 block mb-2">folder_open</span>
                      <p className="text-gray-400 text-sm">Aucune collection. Créez des rayons pour organiser vos produits.</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {shop.collections.map((col, i) => {
                        const colProducts = products.filter((p) => col.productIds.includes(p.id));
                        return (
                          <div key={col.id} className="flex items-center gap-3 p-4 border border-gray-100 rounded-xl">
                            <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center shrink-0">
                              <span className="material-icons text-orange-400">folder</span>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="font-semibold text-sm text-gray-900">{col.name}</div>
                              <div className="text-xs text-gray-400">{colProducts.length} produit{colProducts.length !== 1 ? "s" : ""}</div>
                            </div>
                            <div className="flex gap-1 shrink-0">
                              <button onClick={() => openEditCol(i)} className="p-2 hover:bg-blue-50 rounded-xl transition-colors">
                                <span className="material-icons text-blue-400 text-base">edit</span>
                              </button>
                              <button onClick={() => deleteCol(i)} className="p-2 hover:bg-red-50 rounded-xl transition-colors">
                                <span className="material-icons text-red-400 text-base">delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ════ PROMOTIONS ════ */}
            {tab === "promotions" && (
              <div className="flex flex-col gap-6">
                <SellerBenefits product={typeof window!=="undefined"?new URLSearchParams(location.search).get("coins")||"":""}/>
                {/* Erreur de synchronisation : affichée clairement au lieu de
                    rester invisible (base non migrée, profil vendeur manquant…). */}
                {promoNotice && (
                  <p className="text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-100 rounded-xl px-4 py-3">
                    {promoNotice}
                  </p>
                )}

                {/* Active promos summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    { icon: "bolt",               label: "Ventes flash",   count: promos.filter((p) => p.type === "flash"  && p.active).length, color: "text-amber-500",  bg: "bg-amber-50"  },
                    { icon: "redeem",              label: "Packs / bundles",count: promos.filter((p) => p.type === "bundle" && p.active).length, color: "text-purple-500", bg: "bg-purple-50" },
                  ].map((s) => (
                    <div key={s.label} className="bg-white rounded-2xl border border-gray-100 p-5 flex items-center gap-4">
                      <div className={`w-12 h-12 ${s.bg} rounded-2xl flex items-center justify-center shrink-0`}>
                        <span className={`material-icons text-2xl ${s.color}`}>{s.icon}</span>
                      </div>
                      <div>
                        <div className="text-2xl font-extrabold text-gray-900">{s.count}</div>
                        <div className="text-xs text-gray-500">{s.label} actifs</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Promo list */}
                <div className="bg-white rounded-2xl border border-gray-100 p-6">
                  <div className="flex items-center justify-between mb-5">
                    <h2 className="font-bold text-gray-900 flex items-center gap-2">
                      <span className="material-icons text-orange-500">local_offer</span>
                      Mes promotions
                    </h2>
                    <button onClick={openNewPromo}
                      className="flex items-center gap-1.5 text-sm text-white font-semibold bg-orange-500 px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors">
                      <span className="material-icons text-base">add</span>
                      Créer une promo
                    </button>
                  </div>

                  {promos.length === 0 ? (
                    <div className="text-center py-14 border-2 border-dashed border-gray-100 rounded-xl">
                      <span className="material-icons text-5xl text-gray-200 block mb-3">local_offer</span>
                      <p className="text-gray-500 font-semibold mb-1">Aucune promotion pour l'instant</p>
                      <p className="text-gray-400 text-sm">Créez des ventes flash, codes promo ou packs pour booster vos ventes.</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {promos.map((promo, i) => {
                        const typeInfo = {
                          flash:  { icon: "bolt",               label: "Vente Flash",  bg: "bg-amber-100",  text: "text-amber-700"  },
                          coupon: { icon: "confirmation_number", label: "Code Promo",   bg: "bg-blue-100",   text: "text-blue-700"   },
                          bundle: { icon: "redeem",              label: "Bundle",       bg: "bg-purple-100", text: "text-purple-700" },
                        }[promo.type];
                        const concerned = promo.productIds.length > 0
                          ? products.filter((p) => promo.productIds.includes(p.id)).map((p) => p.title).join(", ")
                          : "Tous les produits";
                        return (
                          <div key={promo.id || i} className={`p-4 border rounded-xl transition-colors ${promo.active ? "border-gray-100" : "border-gray-100 opacity-50"}`}>
                            <div className="flex items-start gap-3">
                              <div className={`w-10 h-10 ${typeInfo.bg} rounded-xl flex items-center justify-center shrink-0`}>
                                <span className={`material-icons ${typeInfo.text}`}>{typeInfo.icon}</span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-sm text-gray-900">{promo.label}</span>
                                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${typeInfo.bg} ${typeInfo.text}`}>{typeInfo.label}</span>
                                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">-{promo.discount}%</span>
                                  {promo.type === "coupon" && promo.code && (
                                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{promo.code}</span>
                                  )}
                                </div>
                                <p className="text-xs text-gray-400 mt-1 truncate">
                                  {concerned === "Tous les produits"
                                    ? "S'applique à TOUS vos produits"
                                    : `S'applique à : ${concerned}`}
                                </p>
                                {promo.endDate && (
                                  <p className="text-xs text-gray-400">
                                    {new Date(`${promo.endDate}T23:59:59`).getTime() < Date.now()
                                      ? `Terminée depuis le ${promo.endDate} (elle ne s'affiche plus)`
                                      : `Expire le ${promo.endDate}`}
                                  </p>
                                )}
                                {promo.type === "coupon" && promo.minOrder > 0 && (
                                  <p className="text-xs text-gray-400">Commande min. ${promo.minOrder}</p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button onClick={() => toggleActive(i)}
                                  className={`relative w-10 h-5 rounded-full transition-colors ${promo.active ? "bg-green-400" : "bg-gray-200"}`}>
                                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${promo.active ? "left-5" : "left-0.5"}`} />
                                </button>
                                <button onClick={() => openEditPromo(i)} className="p-1.5 hover:bg-blue-50 rounded-lg">
                                  <span className="material-icons text-blue-400 text-base">edit</span>
                                </button>
                                <button onClick={() => deletePromo(i)} className="p-1.5 hover:bg-red-50 rounded-lg">
                                  <span className="material-icons text-red-400 text-base">delete</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ════ BANDEAUX DYNAMIQUES ════ */}
            {tab === "bandeaux" && (
              <SellerBadgesPanel
                products={products}
                onNotice={(message, kind) => notify(message, kind)}
              />
            )}

            {/* ════ APERÇU ════ */}
            {tab === "apercu" && (
              <div className="flex flex-col gap-0 bg-gray-50 rounded-2xl overflow-hidden border border-gray-100">
                {/* Shop banner */}
                <div className="relative" style={{ background: theme.hex }}>
                  {shop.banner ? (
                    <img src={shop.banner} alt="banner" className="w-full h-44 object-cover" />
                  ) : (
                    <div className="w-full h-44" style={{ background: `linear-gradient(135deg, ${theme.hex}, ${theme.hex}cc)` }} />
                  )}
                  <div className="absolute inset-0 bg-black/30 flex flex-col justify-end p-6">
                    {shop.isLive && shop.tiktokUrl && (
                      <a href={shop.tiktokUrl} target="_blank" rel="noopener noreferrer"
                        className="absolute top-3 right-3 flex items-center gap-2 bg-red-500 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg hover:bg-red-600 transition-colors">
                        <span className="relative flex w-2 h-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
                        </span>
                        EN LIVE
                      </a>
                    )}
                    <div className="flex items-end gap-4">
                      <div className="relative shrink-0">
                        {settings.shopLogo ? (
                          <img src={settings.shopLogo} alt="logo" className="w-16 h-16 rounded-2xl object-cover border-4 border-white shadow-lg" />
                        ) : (
                          <div className="w-16 h-16 rounded-2xl bg-white flex items-center justify-center shadow-lg">
                            <span className="material-icons text-3xl" style={{ color: theme.hex }}>storefront</span>
                          </div>
                        )}
                        {shop.verified && (
                          <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 bg-blue-500 rounded-full border-2 border-white flex items-center justify-center shadow">
                            <span className="material-icons text-white" style={{ fontSize: "13px" }}>check</span>
                          </div>
                        )}
                      </div>
                      <div>
                        <h2 className="text-white font-extrabold text-xl">{settings.shopName || "Ma Boutique"}</h2>
                        <p className="text-white/80 text-sm">{shop.tagline}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Shop info bar */}
                <div className="bg-white border-b border-gray-100 px-6 py-3 flex flex-wrap gap-4 items-center">
                  <div className="flex items-center gap-2">
                    <Stars rating={autoRating} />
                    <span className="text-sm font-semibold text-gray-700">
                      {autoRating > 0 ? autoRating.toFixed(1) : "—"}
                    </span>
                    <span className="text-xs text-gray-400">({autoReviewCount} avis)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-gray-500">
                    <span className="material-icons text-base text-green-500">check_circle</span>
                    Vendeur vérifié
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-gray-500">
                    <span className="material-icons text-base">local_shipping</span>
                    Livraison rapide
                  </div>
                  {settings.contactPhone && (
                    <div className="flex items-center gap-1.5 text-sm text-gray-500">
                      <span className="material-icons text-base">phone</span>
                      {settings.contactPhone}
                    </div>
                  )}
                  {shop.location && (
                    <div className="flex items-center gap-1.5 text-sm text-gray-500">
                      {shop.locationUrl ? (
                        <a href={shop.locationUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 hover:text-orange-500 transition-colors">
                          <span className="material-icons text-base text-orange-400">location_on</span>
                          {shop.location}
                        </a>
                      ) : (
                        <>
                          <span className="material-icons text-base">location_on</span>
                          {shop.location}
                        </>
                      )}
                    </div>
                  )}
                  {shop.isLive && shop.tiktokUrl && (
                    <a href={shop.tiktokUrl} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-sm font-bold text-white bg-red-500 px-3 py-1 rounded-full ml-auto hover:bg-red-600 transition-colors">
                      <span className="relative flex w-2 h-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
                      </span>
                      LIVE TikTok
                    </a>
                  )}
                </div>

                {/* Stats row */}
                {(autoUnitsSold > 0 || autoRating > 0 || autoFollowers > 0 || autoMemberSince || shop.country || shop.responseTime || products.length > 0) && (
                  <div className="bg-white border-b border-gray-100 px-6 py-4 flex flex-wrap gap-6">
                    {[
                      { icon: "sell",           label: "Ventes",        value: autoUnitsSold > 0 ? formatNumber(autoUnitsSold) : null },
                      { icon: "star",           label: autoReviewCount > 0 ? `Note (${autoReviewCount})` : "Note", value: autoRating > 0 ? `${autoRating.toFixed(1)}/5` : null },
                      { icon: "group",          label: "Abonnés",       value: autoFollowers > 0 ? formatNumber(autoFollowers) : null },
                      { icon: "inventory_2",    label: "Produits",      value: products.length > 0 ? products.length : null },
                      { icon: "schedule",       label: "Réponse",       value: shop.responseTime || null },
                      { icon: "calendar_month", label: "Membre depuis", value: autoMemberSince || null },
                      { icon: "public",         label: "Pays",          value: shop.country || null },
                    ].filter(({ value }) => value !== null).map(({ icon, label, value }) => (
                      <div key={label} className="text-center min-w-[72px]">
                        <span className="material-icons text-orange-400" style={{ fontSize: "18px" }}>{icon}</span>
                        <p className="text-sm font-bold text-gray-900 leading-tight mt-0.5">{value}</p>
                        <p className="text-[11px] text-gray-400">{label}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-6 flex flex-col gap-6">
                  {/* Description */}
                  {settings.shopDescription && (
                    <div className="bg-white rounded-2xl border border-gray-100 p-5">
                      <h3 className="font-bold text-gray-900 mb-2">À propos de la boutique</h3>
                      <p className="text-gray-500 text-sm leading-relaxed">{settings.shopDescription}</p>
                    </div>
                  )}

                  {/* Shop photos */}
                  {shop.shopPhotos?.some((ph) => ph) && (
                    <div>
                      <h3 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                        <span className="material-icons text-gray-400">photo_library</span>
                        Notre boutique
                      </h3>
                      <div className="grid grid-cols-3 gap-2">
                        {shop.shopPhotos.filter((ph) => ph).map((ph, i) => (
                          <img key={i} src={ph} alt={`boutique ${i + 1}`}
                            className="w-full h-32 object-cover rounded-xl" />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Payment methods */}
                  {(shop.payments?.moov || shop.payments?.yas) && (
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mr-1">Paiement :</span>
                      {shop.payments?.moov && (
                        <div className="flex items-center gap-1.5 bg-blue-50 border border-blue-100 rounded-lg px-2.5 py-1">
                          <svg viewBox="0 0 100 100" className="w-5 h-5 shrink-0">
                            <rect width="100" height="100" rx="12" fill="#0066B3" />
                            <text x="50" y="38" textAnchor="middle" fill="white" fontSize="13" fontWeight="bold" fontFamily="Arial">MOOV</text>
                            <text x="50" y="58" textAnchor="middle" fill="#F47920" fontSize="11" fontWeight="bold" fontFamily="Arial">MONEY</text>
                            <rect x="15" y="64" width="70" height="4" rx="2" fill="#F47920" />
                          </svg>
                          <span className="text-xs font-semibold text-blue-800">Moov Money</span>
                        </div>
                      )}
                      {shop.payments?.yas && (
                        <div className="flex items-center gap-1.5 bg-yellow-50 border border-yellow-100 rounded-lg px-2.5 py-1">
                          <svg viewBox="0 0 100 100" className="w-5 h-5 shrink-0">
                            <rect width="100" height="100" rx="12" fill="#FFCC00" />
                            <text x="50" y="44" textAnchor="middle" fill="#222" fontSize="22" fontWeight="900" fontFamily="Arial">YAS</text>
                            <text x="50" y="64" textAnchor="middle" fill="#222" fontSize="10" fontWeight="bold" fontFamily="Arial">FLOOZ</text>
                          </svg>
                          <span className="text-xs font-semibold text-yellow-800">Yas Flooz</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1 opacity-40">
                        <svg viewBox="0 0 100 60" className="w-7 h-4 shrink-0">
                          <rect width="100" height="60" rx="8" fill="#1A1F71" />
                          <text x="50" y="40" textAnchor="middle" fill="white" fontSize="28" fontWeight="900" fontFamily="Arial" fontStyle="italic">VISA</text>
                        </svg>
                        <span className="text-[10px] text-gray-400">Bientôt</span>
                      </div>
                    </div>
                  )}

                  {/* Featured products */}
                  {shop.featured.length > 0 && (
                    <div>
                      <h3 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                        <span className="material-icons text-amber-400">star</span>
                        Produits phares
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {products.filter((p) => shop.featured.includes(p.id)).map((p) => (
                          <div key={p.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow">
                            {p.image ? (
                              <img src={p.image} alt={p.title} className="w-full h-32 object-cover" />
                            ) : (
                              <div className="w-full h-32 bg-gray-100 flex items-center justify-center">
                                <span className="material-icons text-gray-300 text-3xl">image</span>
                              </div>
                            )}
                            <div className="p-3">
                              <p className="text-xs font-semibold text-gray-800 truncate">{p.title}</p>
                              <p className="text-sm font-extrabold mt-1" style={{ color: theme.hex }}>{money(p.price, p.currency)}</p>
                            </div>
                            <ProductBadges p={p} promos={promos} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Collections */}
                  {shop.collections.map((col) => {
                    const colProducts = products.filter((p) => col.productIds.includes(p.id));
                    if (colProducts.length === 0) return null;
                    return (
                      <div key={col.id}>
                        <h3 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                          <span className="material-icons text-gray-400">folder</span>
                          {col.name}
                          <span className="text-xs font-normal text-gray-400">{colProducts.length} produits</span>
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                          {colProducts.map((p) => (
                            <div key={p.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow">
                              {p.image ? (
                                <img src={p.image} alt={p.title} className="w-full h-32 object-cover" />
                              ) : (
                                <div className="w-full h-32 bg-gray-100 flex items-center justify-center">
                                  <span className="material-icons text-gray-300 text-3xl">image</span>
                                </div>
                              )}
                              <div className="p-3">
                                <p className="text-xs font-semibold text-gray-800 truncate">{p.title}</p>
                                <p className="text-sm font-extrabold mt-1" style={{ color: theme.hex }}>{money(p.price, p.currency)}</p>
                              </div>
                              <ProductBadges p={p} promos={promos} />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {/* All products */}
                  <div>
                    <h3 className="font-bold text-gray-900 mb-3 flex items-center gap-2">
                      <span className="material-icons text-gray-400">grid_view</span>
                      Tous les produits
                      <span className="text-xs font-normal text-gray-400">{products.length} articles</span>
                    </h3>
                    {products.length === 0 ? (
                      <div className="text-center py-12 bg-white rounded-2xl border border-gray-100">
                        <span className="material-icons text-4xl text-gray-200 block mb-2">inventory_2</span>
                        <p className="text-gray-400 text-sm">Aucun produit ajouté.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {products.map((p) => {
                          // Seule une promotion réellement active aujourd'hui s'applique.
                          const activePromo = findActivePromo(promos, p.id);
                          const discountedPrice = activePromo ? (p.price * (1 - activePromo.discount / 100)).toFixed(2) : null;
                          return (
                            <div key={p.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow group relative">
                              {activePromo && (
                                <div className="absolute top-2 left-2 z-10 bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">-{activePromo.discount}%</div>
                              )}
                              {p.image ? (
                                <img src={p.image} alt={p.title} className="w-full h-32 object-cover group-hover:scale-105 transition-transform" />
                              ) : (
                                <div className="w-full h-32 bg-gray-100 flex items-center justify-center">
                                  <span className="material-icons text-gray-300 text-3xl">image</span>
                                </div>
                              )}
                              <div className="p-3">
                                <p className="text-xs font-semibold text-gray-800 truncate">{p.title}</p>
                                <div className="flex items-baseline gap-1.5 mt-1">
                                  {discountedPrice ? (
                                    <>
                                      <span className="text-sm font-extrabold" style={{ color: theme.hex }}>{money(discountedPrice, p.currency)}</span>
                                      <span className="text-xs text-gray-400 line-through">{money(p.price, p.currency)}</span>
                                    </>
                                  ) : (
                                    <span className="text-sm font-extrabold" style={{ color: theme.hex }}>{money(p.price, p.currency)}</span>
                                  )}
                                </div>
                              </div>
                              <ProductBadges p={p} promos={promos} />
                            </div>
                          );
                        })}
                      </div>
                    )}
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
