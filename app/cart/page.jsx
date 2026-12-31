"use client";
import {Suggestions} from "../components/benefits/Benefits"
import { useEffect, useState } from "react";
import Link from "next/link";
import MainLayout from "../components/layout/MainLayout";
import ChatModal from "../components/marketplace/ChatModal";
import {
  BASE_CURRENCY,
  CURRENCY_CODES,
  convertPrice,
  formatPrice,
} from "../lib/currency";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import { describeIncompleteAddress, formatDeliveryAddress } from "../lib/addresses/deliveryAddress";
import { countryName } from "../lib/countryNames";
import {
  createCheckout,
  deliveryApiFetch,
  fetchDeliveryCountries,
  fetchDeliveryOptions,
  formatApiDetails,
  getAccessToken,
} from "../lib/delivery/clientApi";
import { isProvisionalPrice } from "../lib/delivery/deliveryOptions";
import { isCountryServed, loadCoverages } from "../lib/delivery/sellerCoverage";
import { supabase } from "../lib/supabaseClient";
import { walletFundingCheck } from "../lib/wallet/rules";
import SearchSelect, { normalizeSearch } from "../components/delivery/SearchSelect";

/**
 * Le panier du site vit dans le stockage local du navigateur (comme avant).
 * « Passer la commande » appelle réellement le serveur (`POST /api/orders`), qui
 * relit les prix en base et crée la commande de façon atomique. Seuls les
 * articles réellement présents dans `public.products` peuvent être commandés :
 * les articles de démonstration de la vitrine bloquent la validation (jamais de
 * fausse commande).
 *
 * ── LIVRAISON : CE QUE LE CLIENT VOIT, ET RIEN D'AUTRE ──────────────────────
 * Les articles sont regroupés PAR VENDEUR, et chaque vendeur pose la même
 * question : « Comment souhaitez-vous recevoir ce produit ? ». Seules les
 * méthodes que CE vendeur a réellement activées apparaissent :
 *
 *   * Contacter le vendeur pour le prix de livraison  → ouvre la messagerie ;
 *   * Livraison par zone                              → ses zones, avec ses prix ;
 *   * Retrait chez le vendeur — Gratuit               → enregistré SELLER_PICKUP.
 *
 * Le PAIEMENT À LA LIVRAISON ne se choisit plus ici : le client le demande au
 * vendeur dans la messagerie, qui envoie une facture « espèces à la livraison »
 * avec le montant exact. La commande créée depuis cette facture suit ensuite le
 * processus d'encaissement à la remise (livreur).
 *
 * Les modes internes (réseau IBXpress, équipe du vendeur, transporteur) ne sont
 * jamais montrés : ils décrivent COMMENT le vendeur organise sa livraison, pas
 * ce que le client reçoit.
 *
 * L'estimation IBspress (tarif au kilomètre, distance approximative) est
 * affichée À PART et n'entre PAS dans le total : « Cette estimation n'est pas le
 * prix final de livraison. » Seuls les prix fermes (forfait, zone) sont ajoutés.
 */

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function itemKey(item) {
  return String(item.productId ?? item.id ?? "");
}

/**
 * VARIANTES : une ligne de panier peut viser une combinaison précise.
 * `lineId` (productId::variantId) distingue deux variantes du même produit.
 */
function lineIdOf(item) {
  return String(item.lineId ?? itemKey(item));
}

/** La clé reçue cible-t-elle CETTE ligne ? (repli sur productId pour l'ancien panier) */
function matchesLine(item, key) {
  const target = String(key ?? "");
  if (lineIdOf(item) === target) return true;
  return !item.lineId && itemKey(item) === target;
}

function isOrderable(item) {
  return UUID_RE.test(itemKey(item));
}

function itemPrice(item) {
  const value = item.priceSnapshot ?? item.price ?? 0;
  return Number.isFinite(value) ? value : 0;
}

/** Montant de livraison : toujours avec sa devise, jamais un nombre nu. */
function amountLabel(amount, currency) {
  return `${Number(amount).toLocaleString("fr-FR")} ${currency}`;
}

/**
 * Un prix FERME (forfait, zone) s'ajoute au total. Une estimation IBspress
 * (`isProvisionalPrice`) reste affichée à part : elle n'est pas facturée tant
 * que le vendeur ne l'a pas confirmée.
 */
function isFirmPrice(option) {
  return option.priceKind === "fixed";
}

export default function CartPage() {
  const [items, setItems] = useState([]);
  const [coupon, setCoupon] = useState("");
  /** Code promo RÉELLEMENT validé par le serveur (jamais un pourcentage codé en dur). */
  const [appliedPromo, setAppliedPromo] = useState(null);
  /** Motif affiché quand le code est refusé (existant, expiré, minimum non atteint…). */
  const [couponNotice, setCouponNotice] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  /**
   * Devise d'AFFICHAGE : elle vient du contexte global (`DisplayCurrencyProvider`).
   * Le FCFA est la devise de RÉFÉRENCE — les prix enregistrés et envoyés au
   * serveur ne changent jamais — et cette devise ne fait que convertir
   * l'affichage. Comme elle est partagée, un changement dans les Paramètres
   * s'applique immédiatement au panier aussi.
   */
  const { currency, setCurrency } = useDisplayCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [orderResult, setOrderResult] = useState(null);
  /** Adresse de livraison par défaut du compte (table `public.addresses`). */
  const [deliveryAddress, setDeliveryAddress] = useState(null);
  /**
   * SOLDE DU PORTEFEUILLE IBX (mode `customer`), lu côté serveur.
   *
   * Sert à proposer « Payer avec mon solde » : sans solde connu, le moyen reste
   * affiché mais DÉSACTIVÉ — on n'invite jamais à cliquer sur un bouton qui
   * échouera. `null` = pas encore lu (ou non connecté).
   */
  const [walletBalance, setWalletBalance] = useState(null);
  /** Compte connecté : nécessaire pour ouvrir la messagerie depuis le panier. */
  const [currentUserId, setCurrentUserId] = useState(null);

  /**
   * Livraison : les options viennent du SERVEUR (tarifs du vendeur + distance
   * vendeur → acheteur). Le client choisit une méthode par vendeur ; il ne
   * saisit jamais un montant.
   */
  const [deliverySellers, setDeliverySellers] = useState([]);
  const [deliveryChoices, setDeliveryChoices] = useState({});
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryNotice, setDeliveryNotice] = useState("");
  /**
   * Moyen de paiement du CLIENT : un seul paiement pour tout le panier.
   * Le paiement à la livraison n'est proposé que si TOUS les vendeurs du panier
   * l'acceptent — sinon une partie de la commande serait impossible à encaisser.
   */
  const [paymentMethod, setPaymentMethod] = useState("mobile_money");
  /** Zone choisie par le client, par vendeur (spec §7). */
  const [zoneChoices, setZoneChoices] = useState({});
  /** Popup de choix de zone : vendeur concerné (null = fermée). */
  const [zonePicker, setZonePicker] = useState(null);
  /** Recherche dans la liste des zones (elle peut en compter des dizaines). */
  const [zoneQuery, setZoneQuery] = useState("");
  /** Pays de livraison choisi par le client, par vendeur (spec §6). */
  const [sellerCountries, setSellerCountries] = useState({});
  /** COUVERTURE PAR VENDEUR : pays réellement desservis (chantier panier). */
  const [coverages, setCoverages] = useState([]);
  /** Pays que l'application connaît (table `delivery_countries`). */
  const [countries, setCountries] = useState([]);
  /** Destination calculée par le serveur (pays + ville de l'adresse). */
  const [destination, setDestination] = useState(null);
  /**
   * Messagerie ouverte avec un vendeur, pour convenir du prix de livraison.
   */
  const [chatTarget, setChatTarget] = useState(null);

  const catalog = useMarketplaceCatalog();

  /**
   * REFRESH DES PRIX — le panier conservait le prix du moment de l'ajout
   * (`priceSnapshot`) sans jamais le relire : un produit passé de 500 à 90 000
   * FCFA restait affiché à 500 FCFA, et le client croyait payer ce prix. Le
   * catalogue est la source de vérité : à l'ouverture du panier, chaque article
   * est comparé au produit réel.
   *
   * Le catalogue de DÉMONSTRATION est ignoré : sans données réelles, aucun prix
   * n'est modifié. Un produit absent est SIGNALÉ (jamais retiré à la place du
   * client), et un article dont le prix change est marqué « prix mis à jour ».
   */
  const [priceUpdates, setPriceUpdates] = useState({});
  const [unavailableIds, setUnavailableIds] = useState([]);

  useEffect(() => {
    // Rien à faire tant que le catalogue réel n'est pas chargé.
    if (catalog.loading || catalog.isDemo || (catalog.products ?? []).length === 0) return;
    if (items.length === 0) return;

    const changes = {};
    const missing = [];
    let touched = false;

    const next = items.map((item) => {
      const key = itemKey(item);
      const product = catalog.products.find((row) => String(row.id) === key);

      if (!product) {
        // Seul un vrai produit (identifiant UUID) peut « disparaître ».
        if (isOrderable(item)) missing.push(key);
        return item;
      }

      const livePrice = Number(product.price);
      if (!Number.isFinite(livePrice)) return item;

      const liveCurrency = product.currency || BASE_CURRENCY;
      const snapshot = Number(item.priceSnapshot ?? item.price ?? 0);

      if (livePrice === snapshot && liveCurrency === (item.currency || BASE_CURRENCY)) return item;

      changes[key] = {
        title: item.title ?? product.title ?? product.name ?? "Cet article",
        from: snapshot,
        to: livePrice,
        currency: liveCurrency,
      };
      touched = true;
      return {
        ...item,
        priceSnapshot: livePrice,
        price: livePrice,
        currency: liveCurrency,
      };
    });

    if (!touched) {
      // Aucun prix à corriger : on ne réécrit que si la liste des indisponibles a
      // réellement changé (jamais de rendu inutile).
      setUnavailableIds((prev) =>
        prev.length === missing.length && prev.every((value, index) => value === missing[index])
          ? prev
          : missing,
      );
      return;
    }

    try {
      localStorage.setItem("ibx_cart", JSON.stringify(next));
    } catch {
      // Stockage indisponible : l'affichage corrigé reste valable pour la session.
    }

    setPriceUpdates(changes);
    setUnavailableIds(missing);
    setItems(next);
  }, [items, catalog.loading, catalog.isDemo, catalog.products]);

  useEffect(() => {
    const load = () => {
      try {
        const data = JSON.parse(localStorage.getItem("ibx_cart") || "[]");
        setItems(data);
      } catch {}
    };
    load();
    window.addEventListener("cart-updated", load);
    return () => window.removeEventListener("cart-updated", load);
  }, []);

  /**
   * L'adresse n'est plus « décorative » : elle est lue dans la base
   * (`public.addresses`) et son identifiant est transmis à la commande, pour que
   * la livraison dispose du point exact et du contact.
   */
  useEffect(() => {
    let active = true;

    const loadAddress = async () => {
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      const userId = data?.session?.user?.id;
      if (!userId) return;
      if (active) setCurrentUserId(userId);

      /**
       * SOLDE DU PORTEFEUILLE IBX : lu une fois la session connue, pour proposer
       * « Payer avec mon solde » avec le montant réellement disponible.
       *
       * Un échec (migration 65 non exécutée, réseau) laisse le solde INCONNU : le
       * moyen de paiement reste affiché mais désactivé, et on ne prétend jamais
       * qu'un solde est disponible.
       */
      try {
        const token = await getAccessToken();
        if (token) {
          const response = await fetch("/api/wallet", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
          const payload = await response.json().catch(() => null);
          const available = payload?.ok ? payload?.data?.customer?.summary?.available : null;
          if (active) {
            setWalletBalance(Number.isFinite(Number(available)) ? Number(available) : null);
          }
        }
      } catch {
        if (active) setWalletBalance(null);
      }

      const { data: rows } = await supabase
        .from("addresses")
        .select("id, label, street, city, country, contact_name, contact_phone, lat, lng, is_default")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1);

      if (active) setDeliveryAddress((rows && rows[0]) || null);
    };

    void loadAddress();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Devise d'AFFICHAGE : lue par le contexte global (préférence de l'appareil puis
   * `profiles.preferred_currency`). Le panier n'a donc plus à la relire lui-même.
   */

  /** Changement de devise : appliqué partout, mémorisé sur l'appareil. */
  function changeCurrency(next) {
    setCurrency(next);
  }


  /**
   * Pays proposés au client : ceux que l'application dessert réellement
   * (`delivery_countries`). Aucun pays n'est inventé ici.
   */
  useEffect(() => {
    let active = true;

    void (async () => {
      const result = await fetchDeliveryCountries();
      if (!active || !result.ok) return;
      setCountries(
        (result.data?.countries ?? [])
          .filter((entry) => entry.isActive)
          .map((entry) => ({ countryCode: entry.countryCode, name: entry.name })),
      );
    })();

    return () => {
      active = false;
    };
  }, []);

  /**
   * Options de livraison pour l'adresse choisie, PAR VENDEUR.
   *
   * Rechargées quand le panier, l'adresse ou le pays de livraison changent.
   * AUCUNE méthode n'est cochée d'avance : c'est le client qui décide comment il
   * reçoit sa commande. Seule la zone reconnue d'après sa ville est proposée
   * d'office (il peut en changer).
   */
  useEffect(() => {
    const orderableItems = items.filter(isOrderable);
    if (orderableItems.length === 0 || !deliveryAddress?.id) {
      setDeliverySellers([]);
      setDeliveryChoices({});
      setZoneChoices({});
      setDeliveryNotice("");
      return undefined;
    }

    let active = true;
    setDeliveryLoading(true);

    void (async () => {
      const result = await fetchDeliveryOptions({
        items: orderableItems.map((item) => ({
          productId: itemKey(item),
          quantity: item.qty || 1,
          /* Variante exacte : le serveur revalide appartenance, activité et stock. */
          variantId: item.variantId || undefined,
          /* Image choisie par l'acheteur (produit à plusieurs images). */
          selectedImage: item.selectedImage || undefined,
        })),
        addressId: deliveryAddress.id,
        countryBySeller: sellerCountries,
      });

      if (!active) return;
      setDeliveryLoading(false);

      if (!result.ok) {
        setDeliverySellers([]);
        setDeliveryChoices({});
        setZoneChoices({});
        setDeliveryNotice(
          `Livraison : ${result.error}. Impossible de payer sans moyen de réception : réessayez dans un instant.`,
        );
        return;
      }

      const sellers = result.data?.sellers ?? [];
      setDeliverySellers(sellers);
      setDestination(result.data?.destination ?? null);
      setDeliveryNotice("");

      // Les choix déjà faits sont CONSERVÉS tant que la méthode existe encore
      // pour ce vendeur : un rechargement (pays, adresse) ne doit pas effacer
      // la décision du client.
      setDeliveryChoices((current) => {
        const next = {};
        for (const seller of sellers) {
          const kind = current[seller.sellerId];
          if (kind !== "delivery" && kind !== "pickup") continue;
          const usable = (seller.options ?? []).filter((option) => option.available);
          const stillOffered =
            kind === "pickup"
              ? usable.some((option) => option.kind === "pickup")
              : usable.some((option) => option.kind === "delivery" || option.kind === "zone");
          if (stillOffered) next[seller.sellerId] = kind;
        }
        return next;
      });

      setZoneChoices((current) => {
        const next = {};
        for (const seller of sellers) {
          const zones = seller.zones ?? [];
          const chosen = current[seller.sellerId];
          if (chosen && zones.some((zone) => zone.id === chosen)) {
            next[seller.sellerId] = chosen;
            continue;
          }
          // Zone reconnue d'après la ville du client : proposée d'office.
          const matched = zones.find((zone) => zone.matched);
          if (matched) next[seller.sellerId] = matched.id;
        }
        return next;
      });
    })();

    return () => {
      active = false;
    };
    /**
     * `sellerCountries` ne change d'identité QUE lorsque le client choisit un
     * pays : le recalcul ne se déclenche donc jamais tout seul.
     */
  }, [items, deliveryAddress?.id, sellerCountries]);

  function save(next) {
    setItems(next);
    localStorage.setItem("ibx_cart", JSON.stringify(next));
    window.dispatchEvent(new Event("cart-updated"));
  }

  function updateQty(lineKey, qty) {
    // Le panier change : un code validé pourrait ne plus l'être (montant minimum).
    setAppliedPromo(null);
    setCouponNotice("");
    save(
      items.map((i) =>
        matchesLine(i, lineKey) ? { ...i, qty: Math.max(1, qty) } : i,
      ),
    );
  }

  function removeItem(lineKey) {
    const removed=items.find(i=>matchesLine(i,lineKey));if(removed)void import("../components/benefits/Smart").then(m=>m.signal("remove",itemKey(removed),"cart")).catch(()=>{});
    setAppliedPromo(null);
    setCouponNotice("");
    save(items.filter((i) => !matchesLine(i, lineKey)));
  }

  /**
   * Code promo réel : validé par le SERVEUR (`POST /api/promos/validate`), avec
   * les mêmes règles que la commande (actif, non expiré, montant minimum,
   * produits concernés).
   */
  useEffect(()=>{const saved=sessionStorage.getItem("ibx-selected-promo");if(saved){setCoupon(saved);sessionStorage.removeItem("ibx-selected-promo")}},[]);
  async function applyCoupon(explicit) {
    const code = (typeof explicit==="string"?explicit:coupon).trim();
    setCouponNotice("");
    setAppliedPromo(null);

    if (!code) {
      setCouponNotice("Saisissez un code promo.");
      return;
    }

    const orderable = items.filter(isOrderable);
    if (orderable.length === 0) {
      setCouponNotice("Aucun article commandable dans le panier.");
      return;
    }

    setCouponLoading(true);
    const result = await deliveryApiFetch("/api/promos/validate", {
      method: "POST",
      body: JSON.stringify({
        code,
        items: orderable.map((item) => ({
          productId: itemKey(item),
          quantity: item.qty || 1,
          variantId: item.variantId || undefined,
          /* Image choisie par l'acheteur (produit à plusieurs images). */
          selectedImage: item.selectedImage || undefined,
        })),
      }),
    });
    setCouponLoading(false);

    if (!result.ok) {
      setCouponNotice(`${result.error} ${formatApiDetails(result.details)}`.trim());
      return;
    }

    setAppliedPromo({
      ...result.data.promo,
      discountAmount: result.data.discountAmount,
    });
  }

  /**
   * Commande réelle : le serveur recalcule les prix et le total. Aucun montant
   * n'est envoyé depuis le navigateur.
   */
  async function placeOrder() {
    setCheckoutError("");
    setOrderResult(null);

    const orderable = items.filter(isOrderable);
    if (orderable.length === 0) {
      setCheckoutError(
        "Aucun article commandable dans le panier : les articles affichés sont des articles de démonstration de la vitrine.",
      );
      return;
    }

    /**
     * Adresse de livraison EXIGÉE : sans rue, ville, pays, nom et téléphone du
     * destinataire, la commande ne peut être ni expédiée ni livrée. Le serveur
     * refuse de toute façon — on l'annonce ici, avant l'envoi, avec le champ
     * exact qui manque.
     */
    if (addressProblem) {
      setCheckoutError(addressProblem);
      return;
    }

    /**
     * SOLUTION DE RÉCEPTION EXIGÉE (E3) : aucun paiement si un vendeur du panier
     * n'a pas de méthode résolue (aucun tarif applicable, zone non choisie) ou si
     * le calcul de livraison a échoué. Le serveur refuse ces cas de toute façon
     * (`createCheckout`) : on évite simplement un aller-retour inutile.
     */
    if (deliveryNotice.length > 0) {
      setCheckoutError(deliveryNotice);
      return;
    }
    if (deliveryNeedsZone) {
      setCheckoutError("Choisissez votre zone de livraison chez chaque vendeur concerné.");
      return;
    }
    if (deliveryMissingChoice) {
      setCheckoutError(
        "Choisissez comment recevoir chaque commande (Livraison ou Retrait chez le vendeur). "
          + "Si aucun tarif ne couvre votre adresse, demandez un devis au vendeur.",
      );
      return;
    }

    /**
     * PAIMENT PAR LE SOLDE : on bloque AVANT d'appeler le serveur. Le serveur
     * revérifie de toute façon (le solde peut changer entre l'affichage et l'envoi),
     * mais autant ne pas créer une commande qu'on sait impossible à régler.
     */
    if (paymentMethod === "wallet" && !walletCheck.sufficient) {
      setCheckoutError(
        walletBalance === null
          ? "Solde IBX indisponible : ouvrez votre portefeuille ou choisissez un autre moyen "
            + "de paiement."
          : `Solde IBX insuffisant : il vous manque ${formatPrice(
              convertPrice(walletCheck.shortfall, BASE_CURRENCY, currency),
              currency,
            )} (disponible ${formatPrice(
              convertPrice(walletCheck.available, BASE_CURRENCY, currency),
              currency,
            )} pour ${formatPrice(convertPrice(walletCheck.needed, BASE_CURRENCY, currency), currency)} à régler).`,
      );
      return;
    }

    setSubmitting(true);
    /**
     * UN paiement global → UNE commande par vendeur.
     *
     * Le serveur regroupe les articles par vendeur, recalcule chaque livraison
     * (tarifs du vendeur + distance), valide le code promo une seule fois puis
     * en répartit la remise. Le navigateur n'envoie que des identifiants, les
     * méthodes choisies et le code promo : aucun montant.
     */
    const result = await createCheckout({
      items: orderable.map((item) => ({ productId: itemKey(item), quantity: item.qty || 1 })),
      // Le serveur vérifie que l'adresse appartient bien au compte connecté.
      addressId: deliveryAddress?.id ?? "",
      // Livraison : seul le MODE choisi est transmis. Le serveur recalcule le
      // prix à partir des tarifs du vendeur et de la distance.
      deliveries: chosenDeliveries.map((entry) => ({
        sellerId: entry.sellerId,
        mode: entry.option.mode,
        // Méthode de réception choisie (livraison / retrait) : le serveur s'en sert
        // pour retrouver l'option, jamais pour deviner un prix.
        kind: entry.option.kind ?? null,
        // Zone uniquement pour une LIVRAISON réellement tarifée par zone.
        zoneId: entry.zone ? entry.zone.id : null,
        // Pays de livraison choisi : enregistré avec la destination (spec §6).
        countryCode: sellerCountries[entry.sellerId] ?? destination?.countryCode ?? null,
      })),
      // Le paiement à la livraison n'est PAS un moyen de ce panier : il se
      // convient avec le vendeur dans la messagerie (facture « espèces à la
      // livraison »). On n'envoie donc jamais `cash_on_delivery` ici.
      // `wallet` est transmis : le serveur vérifie le solde, débite EXACTEMENT le
      // total du panier, et refuse sans rien débiter s'il est insuffisant.
      paymentMethod: paymentMethod === "cash_on_delivery" ? null : paymentMethod,
      promoCode: appliedPromo?.code ?? null,
    });
    setSubmitting(false);

    if (!result.ok) {
      if (result.status === 401) {
        setCheckoutError(
          "Connectez-vous avec votre compte IBXpress pour passer commande (le panier est conservé).",
        );
      } else {
        setCheckoutError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      }
      return;
    }

    // Le panier est vidé uniquement après confirmation du serveur.
    save([]);
    setOrderResult(result.data);
  }

  const demoItems = items.filter((item) => !isOrderable(item));

  /** Ce qui manque à l'adresse, ou le fait qu'il n'y en ait aucune. */
  const addressProblem = deliveryAddress
    ? describeIncompleteAddress(deliveryAddress)
    : "Adresse de livraison requise : ajoutez une adresse complète (rue, ville, pays, nom et téléphone du destinataire) avant de commander.";

  /**
   * Tous les prix du catalogue sont enregistrés en FCFA (devise de référence) :
   * les calculs partent donc de cette base, puis l'affichage convertit dans la
   * devise choisie par l'acheteur (`profiles.preferred_currency`).
   */
  const subtotalBase = items.reduce((s, i) => s + itemPrice(i) * i.qty, 0);
  // Pourcentage RÉEL du code validé (le montant définitif reste recalculé par
  // le serveur au moment de la commande : aucun total n'est envoyé).
  const discount = appliedPromo?.discountAmount ?? 0;
  const totalBase = subtotalBase - discount;
  const total = convertPrice(totalBase, BASE_CURRENCY, currency);

  /**
   * REGROUPEMENT PAR VENDEUR.
   *
   * Les articles du panier ne portent pas le vendeur : c'est le serveur qui le
   * connaît (il relit `products.seller_id`). On rattache donc chaque article au
   * vendeur que le serveur a désigné pour lui (`productIds`).
   */
  const affiliateItems = items.filter((i) => i.source === "affiliate");
  const groupOrder = [];
  const groupsByKey = new Map();

  for (const item of items) {
    if (item.source === "affiliate") continue;
    const sellerId =
      deliverySellers.find((seller) => (seller.productIds ?? []).includes(itemKey(item)))?.sellerId ??
      null;
    const key = sellerId ?? "__other__";
    if (!groupsByKey.has(key)) {
      const group = { key, sellerId, seller: null, items: [] };
      groupsByKey.set(key, group);
      groupOrder.push(group);
    }
    groupsByKey.get(key).items.push(item);
  }

  for (const group of groupOrder) {
    if (group.sellerId) {
      group.seller = deliverySellers.find((seller) => seller.sellerId === group.sellerId) ?? null;
    }
  }

  // Le vendeur en tête, puis les articles sans vendeur identifié (démonstration).
  const sellerGroups = [
    ...groupOrder.filter((group) => group.seller),
    ...groupOrder.filter((group) => !group.seller),
  ];

  /**
   * LIVRAISON RÉELLE, vendeur par vendeur.
   *
   * Le client a choisi une MÉTHODE (`delivery` ou `pickup`) ; la zone n'est
   * qu'un sous-choix de « Livraison ». `amount` est alors le tarif APPLICABLE
   * (zone choisie, sinon forfait du vendeur) ; `firm` dit s'il entre dans le
   * total. Le retrait est gratuit et n'a jamais de prix de livraison.
   *
   * Aucun prix n'est inventé : un vendeur sans tarif exploitable ne produit
   * aucune ligne, donc aucune commande (voir `deliveryMissingChoice`).
   */
  const chosenDeliveries = deliverySellers
    .map((seller) => {
      const kind = deliveryChoices[seller.sellerId] ?? null;
      if (kind !== "delivery" && kind !== "pickup") return null;

      const usable = (seller.options ?? []).filter((entry) => entry.available);

      /* RETRAIT : gratuit, aucun tarif de livraison (le code de retrait suffit). */
      if (kind === "pickup") {
        const pickup = usable.find((entry) => entry.kind === "pickup") ?? null;
        if (!pickup) return null;
        return {
          sellerId: seller.sellerId,
          shopName: seller.shopName,
          option: pickup,
          zone: null,
          amount: 0,
          currency: pickup.currency,
          firm: true,
          needsZone: false,
        };
      }

      /* LIVRAISON : la zone choisie fait le prix ; sinon le tarif général. */
      const zone =
        (seller.zones ?? []).find((entry) => entry.id === zoneChoices[seller.sellerId]) ?? null;

      const option =
        (zone
          ? usable.find((entry) => entry.kind === "zone" && entry.zoneId === zone.id) ?? null
          : null) ??
        usable.find((entry) => entry.kind === "delivery") ??
        null;

      if (!option) return null;

      const amount = zone ? zone.amount : option.amount;
      const currency = zone ? zone.currency : option.currency;
      const firm = zone ? zone.priceKind === "fixed" : isFirmPrice(option);

      return {
        sellerId: seller.sellerId,
        shopName: seller.shopName,
        option,
        zone,
        amount,
        currency,
        firm,
        // Vendeur à zones : sans zone choisie, aucun tarif ne peut s'appliquer.
        needsZone: option.kind === "zone" && !zone,
      };
    })
    .filter(Boolean);

  /** Livraisons au prix FERME : seules celles-là entrent dans le total. */
  const firmDeliveries = chosenDeliveries.filter((entry) => entry.firm && entry.amount !== null);
  const deliveryFixed = firmDeliveries.reduce((sum, entry) => sum + (entry.amount ?? 0), 0);

  /**
   * MONTANT RÉELLEMENT DÛ, EN FCFA (devise du registre) : produits remisés +
   * livraisons fermes. C'est ce montant — et rien d'autre — qui est débité du
   * solde IBX, et c'est lui qui sert à calculer ce qui manque au client.
   */
  const payableBase = Math.max(0, totalBase + deliveryFixed);

  /**
   * Le solde IBX couvre-t-il ce panier ? `walletBalance === null` (non connecté,
   * ou lecture impossible) laisse le moyen de paiement affiché mais DÉSACTIVÉ :
   * on n'invite jamais à cliquer sur un bouton qui échouera.
   */
  const walletCheck = walletFundingCheck(walletBalance ?? 0, payableBase);

  const deliveryCurrency =
    firmDeliveries.find((entry) => entry.currency)?.currency ??
    chosenDeliveries.find((entry) => entry.currency)?.currency ??
    "XOF";

  /**
   * Une méthode choisie sans prix ferme : le vendeur confirmera.
   * (Le PAIEMENT À LA LIVRAISON n'est PAS géré ici : il se convient avec le
   * vendeur dans la messagerie, qui envoie une facture « espèces à la
   * livraison » avec le montant exact — voir R7 du fichier de suivi.)
   */
  const deliveryHasUnconfirmed = chosenDeliveries.some((entry) => !entry.needsZone && !entry.firm);
  /** Une zone reste à choisir : on ne facture pas tant que ce n'est pas fait. */
  const deliveryNeedsZone = chosenDeliveries.some((entry) => entry.needsZone);

  /**
   * Une méthode proposée mais AUCUNE résolue — OU aucune méthode possible.
   *
   * Le contrôle porte sur le RÉSULTAT (`chosenDeliveries`), pas sur un simple
   * drapeau : un choix « Livraison » sans zone (ou sans tarif applicable) ne
   * produit aucune entrée, donc la commande est bloquée. Aucune commande ne peut
   * partir sans livraison définie.
   */
  const deliveryMissingChoice = deliverySellers.some((seller) => {
    if ((seller.productIds ?? []).length === 0) return false;

    const usable = (seller.options ?? []).filter((option) => option.available);
    const canChoose = usable.some(
      (option) => option.kind === "delivery" || option.kind === "zone" || option.kind === "pickup",
    );
    if (!canChoose) return true;

    return !chosenDeliveries.some((entry) => entry.sellerId === seller.sellerId);
  });

  /**
   * Peut-on commander ? Adresse complète, méthode de réception choisie chez
   * chaque vendeur, et aucune zone en attente de choix.
   * (Déclaré APRÈS le calcul de livraison : ces valeurs n'existent pas avant, et
   * une référence trop tôt lèverait une erreur d'exécution.)
   */
  /**
   * Peut-on commander ? Adresse complète, méthode de réception choisie chez
   * chaque vendeur, aucune zone en attente de choix — et un calcul de livraison
   * qui a bien abouti.
   *
   * Si le calcul des options a échoué, le client ne VERRAIT aucune méthode : on
   * l'empêche de payer, au lieu de créer une commande sans solution (le serveur
   * refuse de toute façon : voir `createCheckout`).
   */
  /**
   * COUVERTURE PAR VENDEUR : chargée une fois par liste de vendeurs.
   * Sert à AFFICHER les pays desservis AVANT le paiement.
   */
  useEffect(() => {
    const ids = deliverySellers.map((entry) => entry.sellerId);
    if (ids.length === 0) return;
    let active = true;
    void loadCoverages(ids).then((value) => {
      if (active) setCoverages(value);
    });
    return () => {
      active = false;
    };
  }, [deliverySellers]);

  /**
   * VENDEURS QUI NE LIVRENT PAS dans le pays choisi.
   * Le serveur reste la référence (`servesDestination`) ; à défaut, la
   * couverture publiée de la boutique. Vérification INDÉPENDANTE par vendeur.
   */
  const blockedSellers = deliverySellers
    .filter((entry) => {
      const code =
        sellerCountries[entry.sellerId] ??
        deliveryAddress?.country ??
        entry.countryCode ??
        "";
      if (!code) return false;
      if (typeof entry.servesDestination === "boolean") return entry.servesDestination === false;
      const coverage = coverages.find((item) => item.sellerId === entry.sellerId) ?? null;
      return !isCountryServed(coverage, code);
    })
    .map((entry) => ({
      sellerId: entry.sellerId,
      shopName: entry.shopName ?? "Boutique",
      countryCode:
        sellerCountries[entry.sellerId] ?? deliveryAddress?.country ?? entry.countryCode ?? "",
    }));

  const canOrder =
    items.length > 0 &&
    demoItems.length === 0 &&
    addressProblem === null &&
    !deliveryNeedsZone &&
    !deliveryMissingChoice &&
    deliveryNotice.length === 0 &&
    /* Livraison impossible vers le pays choisi, pour AU MOINS un vendeur. */
    blockedSellers.length === 0;

  /** Message pré-rempli quand le client veut convenir du prix avec un vendeur. */
  function deliveryRequestMessage(seller, group) {
    const products = (group?.items ?? []).map((item) => item.title).filter(Boolean);
    const where = deliveryAddress
      ? ` Ma livraison est à ${deliveryAddress.city ?? "—"} (${sellerCountries[seller.sellerId] ?? destination?.countryCode ?? deliveryAddress.country ?? "—"}).`
      : "";
    return `Bonjour, je souhaite connaître le prix de la livraison pour : ${products.join(", ") || "ma commande"}.${where} Merci de me faire une proposition (produits + livraison).`;
  }

  /** Le chat a besoin d'un produit : on prend le premier du vendeur. */
  function chatProductFor(sellerId) {
    const group = sellerGroups.find((entry) => entry.sellerId === sellerId);
    const first = group?.items?.[0] ?? null;
    if (!first) return { productId: null, productName: null };
    return { productId: itemKey(first), productName: first.title ?? null };
  }

  const chatGroup = chatTarget
    ? sellerGroups.find((group) => group.sellerId === chatTarget.sellerId) ?? null
    : null;

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-extrabold text-gray-900 mb-8 flex items-center gap-2">
          <span className="material-icons text-orange-500" aria-hidden="true">shopping_cart</span>
          Mon panier
          <span className="text-lg font-normal text-gray-400">({items.length} article{items.length > 1 ? "s" : ""})</span>
        </h1>

        {/* ── PRIX ACTUALISÉS ────────────────────────────────────────────────
            Le panier affiche le prix ACTUEL du vendeur. Quand un prix a changé
            depuis l'ajout, on le dit au client — avec l'ancien et le nouveau
            montant — au lieu de laisser une surprise au moment de payer. */}
        {Object.keys(priceUpdates).length > 0 && (
          <div className="mb-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
            <p className="font-bold mb-2 flex items-center gap-2">
              <span className="material-icons text-base" aria-hidden="true">info</span>
              {Object.keys(priceUpdates).length > 1
                ? `${Object.keys(priceUpdates).length} prix ont été mis à jour`
                : "Un prix a été mis à jour"}
            </p>
            <ul className="flex flex-col gap-1">
              {Object.entries(priceUpdates).map(([id, change]) => (
                <li key={id}>
                  <span className="font-semibold">{change.title}</span> :{" "}
                  <span className="line-through">
                    {formatPrice(change.from, change.currency)}
                  </span>{" "}
                  → <span className="font-bold">{formatPrice(change.to, change.currency)}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs mt-2 text-amber-800">
              Le total ci-dessous utilise ces prix actuels : c&apos;est le montant qui sera
              enregistré à la commande.
            </p>
          </div>
        )}

        {unavailableIds.length > 0 && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-2xl p-4 text-sm text-red-700">
            <p className="font-bold mb-1 flex items-center gap-2">
              <span className="material-icons text-base" aria-hidden="true">error_outline</span>
              {unavailableIds.length > 1
                ? `${unavailableIds.length} articles ne sont plus au catalogue`
                : "Un article n'est plus au catalogue"}
            </p>
            <p className="text-xs">
              Le vendeur les a retirés ou dépubliés. Retirez-les du panier pour continuer :
              ils ne seront pas commandés.
            </p>
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-6">
            <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center">
              <span className="material-icons text-orange-300 text-5xl" aria-hidden="true">shopping_cart</span>
            </div>
            <div className="text-center">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Votre panier est vide</h2>
              <p className="text-gray-500">Découvrez nos milliers de produits et commencez vos achats.</p>
            </div>
            <Link
              href="/dashboard"
              className="px-8 py-3 bg-orange-500 text-white font-bold rounded-full hover:bg-orange-600 transition-colors"
            >
              Explorer la marketplace
            </Link>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row gap-8">
            {/* ── Articles, regroupés PAR VENDEUR ── */}
            <div className="flex-1 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500 font-medium">Devise :</span>
                {CURRENCY_CODES.map((c) => (
                  <button
                    key={c}
                    onClick={() => changeCurrency(c)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                      currency === c ? "bg-orange-500 text-white border-orange-500" : "border-gray-200 text-gray-600 hover:border-orange-300"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              {sellerGroups.map((group) => {
                const seller = group.seller;
                const zones = seller?.zones ?? [];
                /** Live: le vendeur a-t-il configuré des zones de livraison ? */
                const hasZones = zones.length > 0;
                const chosenZone = seller
                  ? zones.find((zone) => zone.id === zoneChoices[seller.sellerId]) ?? null
                  : null;

                /**
                 * Méthode de réception retenue pour ce vendeur : `"delivery"` ou
                 * `"pickup"`. La ZONE n'est pas une méthode : c'est un sous-choix
                 * de « Livraison » (stocké à part dans `zoneChoices`).
                 */
                const deliveryChoice = seller ? deliveryChoices[seller.sellerId] ?? null : null;

                /**
                 * MÉTHODES DE RÉCEPTION PROPOSÉES — DEUX, et rien d'autre.
                 *
                 *   * « Livraison »  → tarif applicable du vendeur (zone ou forfait) ;
                 *   * « Retrait chez le vendeur » → gratuit, sans livreur.
                 *
                 * La zone n'est PAS une méthode concurrente : c'est une règle de
                 * tarification de « Livraison » (le client choisit sa zone à
                 * l'intérieur de cette méthode).
                 *
                 * Le DEVIS n'est pas une méthode non plus : c'est un bouton qui
                 * ouvre la messagerie. Il ne crée aucune commande et ne s'enregistre
                 * jamais comme mode d'expédition.
                 */
                const usableOptions = seller
                  ? (seller.options ?? []).filter((option) => option.available)
                  : [];
                const deliveryRow =
                  usableOptions.find((option) => option.kind === "zone") ??
                  usableOptions.find((option) => option.kind === "delivery") ??
                  null;
                const pickupRow = usableOptions.find((option) => option.kind === "pickup") ?? null;

                /**
                 * Un TARIF APPLICABLE existe-t-il ? Le serveur tranche
                 * (`hasApplicableTariff`) ; on ne devine pas un prix à sa place.
                 */
                const hasApplicableTariff =
                  seller?.hasApplicableTariff === true &&
                  deliveryRow !== null &&
                  deliveryRow.amount !== null;

                /**
                 * ESTIMATION IBSPRESS (spec §4) : un tarif au kilomètre donne un
                 * montant indicatif. Il est affiché À PART du total.
                 */
                const estimate =
                  seller?.options?.find(
                    (option) =>
                      option.available &&
                      isProvisionalPrice(option) &&
                      option.amount !== null &&
                      option.amount > 0,
                  ) ??
                  (seller?.zones ?? []).find(
                    (zone) => zone.priceKind === "estimated" && zone.amount !== null && zone.amount > 0,
                  ) ??
                  null;
                const estimateAmount = estimate ? estimate.amount : null;
                const estimateCurrency = estimate ? estimate.currency : deliveryCurrency;
                const distanceKm = seller?.distance?.distanceKm ?? estimate?.distanceKm ?? null;

                const chosen = seller ? chosenDeliveries.find((entry) => entry.sellerId === seller.sellerId) : null;
                /** Pays proposés : ceux de l'application + l'adresse + le vendeur. */
                const countryOptions = (() => {
                  const map = new Map(countries.map((entry) => [entry.countryCode, entry.name]));
                  const fromAddress = destination?.countryCode ?? deliveryAddress?.country ?? null;
                  if (fromAddress && !map.has(fromAddress)) {
                    map.set(fromAddress, `Mon adresse (${fromAddress})`);
                  }
                  if (seller?.countryCode && !map.has(seller.countryCode)) {
                    map.set(seller.countryCode, `Pays du vendeur (${countryName(seller.countryCode)})`);
                  }
                  return [...map.entries()].map(([code, name]) => ({ code, name }));
                })();
                const countryValue = seller
                  ? sellerCountries[seller.sellerId] ??
                    destination?.countryCode ??
                    deliveryAddress?.country ??
                    seller.countryCode ??
                    ""
                  : "";

                const groupProductsBase = group.items.reduce((sum, item) => sum + itemPrice(item) * item.qty, 0);

                return (
                  <section
                    key={group.key}
                    className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden"
                  >
                    {/* Vendeur */}
                    <header className="flex items-center gap-2 px-4 py-3 bg-gray-50/70 border-b border-gray-100">
                      <span className="material-icons text-base text-orange-500" aria-hidden="true">
                        storefront
                      </span>
                      <span className="font-bold text-sm text-gray-800 truncate">
                        {seller?.shopName ?? "Autres articles"}
                      </span>
                      <span className="ml-auto text-xs text-gray-500 shrink-0">
                        {group.items.length} article{group.items.length > 1 ? "s" : ""}
                      </span>
                    </header>

                    {/* Les produits de CE vendeur */}
                    <div className="p-3 flex flex-col gap-2">
                      {group.items.map((item, idx) => (
                        <CartItem
                          key={item.lineId ?? item.productId ?? item.id ?? idx}
                          item={item}
                          currency={currency}
                          updateQty={updateQty}
                          removeItem={removeItem}
                          embedded
                        />
                      ))}
                    </div>

                    {/* ── Comment recevoir CE produit ── */}
                    {seller && (
                      <div className="px-4 pb-4">
                        <p className="text-sm font-bold text-gray-900">
                          Comment souhaitez-vous recevoir ce produit ?
                        </p>
                        <p className="text-[11px] text-gray-400 mb-2">
                          Vous pouvez changer à tout moment, tant que vous n&apos;avez pas payé.
                        </p>

                        {!seller.servesDestination && (
                          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 mb-2">
                            {seller.reason}
                          </p>
                        )}

                        {/* ── 1. LIVRAISON : tarif applicable, sinon devis obligatoire ── */}
                        {hasApplicableTariff && deliveryRow ? (
                          <label
                            className={`flex items-start gap-2 border rounded-xl px-3 py-2 mb-1.5 cursor-pointer transition-colors ${
                              deliveryChoice === "delivery"
                                ? "border-orange-400 bg-orange-50"
                                : "border-gray-200 hover:bg-gray-50"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`reception-${seller.sellerId}`}
                              checked={deliveryChoice === "delivery"}
                              onChange={() => {
                                setDeliveryChoices((current) => ({
                                  ...current,
                                  [seller.sellerId]: "delivery",
                                }));
                                // Une zone reste à choisir : on ouvre la liste tout de suite.
                                if (hasZones && !chosenZone) {
                                  setZonePicker({ sellerId: seller.sellerId });
                                }
                              }}
                              className="mt-1 accent-orange-500"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-gray-800">Livraison</span>
                                <span className="text-sm font-extrabold shrink-0 text-orange-500">
                                  {chosenZone
                                    ? amountLabel(chosenZone.amount ?? 0, chosenZone.currency)
                                    : hasZones
                                      ? /* Sans zone choisie, aucun tarif n'est présenté : on ne
                                           montre pas le prix d'une AUTRE zone. */
                                        "Choisir ma zone"
                                      : amountLabel(deliveryRow.amount ?? 0, deliveryRow.currency)}
                                </span>
                              </span>

                              <span className="block text-[11px] text-gray-500">
                                Tarif applicable du vendeur
                                {hasZones ? " selon la zone de destination" : ""}.
                              </span>

                              {/* LA ZONE EST UN SOUS-CHOIX DE « LIVRAISON », pas une méthode. */}
                              {deliveryChoice === "delivery" && hasZones && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    setZonePicker({ sellerId: seller.sellerId });
                                  }}
                                  className="mt-1 text-[11px] font-bold text-orange-600 underline"
                                >
                                  {chosenZone
                                    ? `Zone : ${chosenZone.name} — ${amountLabel(chosenZone.amount ?? 0, chosenZone.currency)}. Modifier`
                                    : "Choisir ma zone"}
                                </button>
                              )}

                              {deliveryChoice === "delivery" && hasZones && !chosenZone && (
                                <span className="mt-1 block text-[11px] font-semibold text-amber-700">
                                  Choisissez votre zone : sans zone, aucun tarif ne peut s&apos;appliquer.
                                </span>
                              )}
                            </span>
                          </label>
                        ) : (
                          /* AUCUN TARIF APPLICABLE : jamais un faux prix, jamais une commande sans livraison. */
                          <div className="mb-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                            <p className="text-sm font-semibold text-amber-800">
                              Aucun tarif applicable pour votre adresse
                            </p>
                            <p className="text-[11px] text-amber-700">
                              {seller.servesDestination
                                ? "Ce vendeur n'a pas configuré de tarif pour cette destination."
                                : (seller.reason ?? "Ce vendeur ne livre pas vers cette destination.")}{" "}
                              Demandez-lui un devis : il vous proposera un prix que vous pourrez accepter.
                            </p>
                          </div>
                        )}

                        {/* ── 2. RETRAIT CHEZ LE VENDEUR (aucun livreur) ── */}
                        {pickupRow ? (
                          <label
                            className={`flex items-start gap-2 border rounded-xl px-3 py-2 mb-1.5 cursor-pointer transition-colors ${
                              deliveryChoice === "pickup"
                                ? "border-orange-400 bg-orange-50"
                                : "border-gray-200 hover:bg-gray-50"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`reception-${seller.sellerId}`}
                              checked={deliveryChoice === "pickup"}
                              onChange={() =>
                                setDeliveryChoices((current) => ({
                                  ...current,
                                  [seller.sellerId]: "pickup",
                                }))
                              }
                              className="mt-1 accent-orange-500"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-gray-800">
                                  Retrait chez le vendeur
                                </span>
                                <span className="text-sm font-extrabold shrink-0 text-orange-500">
                                  Gratuit
                                </span>
                              </span>
                              <span className="block text-[11px] text-gray-500">
                                Vous récupérez votre colis sur place, avec le code de retrait que le
                                vendeur vous communiquera.
                              </span>
                            </span>
                          </label>
                        ) : null}

                        {/* ── 3. DEVIS : une conversation, PAS une méthode de livraison ── */}
                        <button
                          type="button"
                          onClick={() =>
                            setChatTarget({
                              sellerId: seller.sellerId,
                              shopName: seller.shopName,
                              kind: "quote",
                            })
                          }
                          className="mt-1 flex w-full items-start gap-2 rounded-xl border border-dashed border-orange-300 bg-orange-50/60 px-3 py-2 text-left transition-colors hover:bg-orange-50"
                        >
                          <span className="material-icons text-base text-orange-500" aria-hidden="true">
                            forum
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[12px] font-bold text-orange-700">
                              Demander un devis au vendeur
                            </span>
                            <span className="block text-[11px] text-gray-600">
                              Ouvre la messagerie : vous convenez du prix, le vendeur vous
                              l&apos;envoie, et vous payez une fois d&apos;accord. Aucune commande
                              n&apos;est créée maintenant.
                            </span>
                          </span>
                        </button>

                        {/* ── ESTIMATION IBXpress : strictement INDICATIVE, JAMAIS dans le total ── */}
                        {estimateAmount !== null || distanceKm !== null ? (
                          <div className="mt-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-3 py-2">
                            {estimateAmount !== null && (
                              <p className="text-[12px] font-semibold text-gray-700">
                                Estimation IBXpress (indicative) : ≈{" "}
                                {amountLabel(estimateAmount, estimateCurrency)}
                              </p>
                            )}
                            {distanceKm !== null && (
                              <p className="text-[11px] text-gray-500">
                                Distance estimée : {Number(distanceKm).toLocaleString("fr-FR")} km
                                {seller.distance?.approximate ? " (à vol d'oiseau)" : ""}
                              </p>
                            )}
                            <p className="text-[10px] italic text-gray-500">
                              Estimation calculée par IBXpress : elle n&apos;est ni un tarif
                              applicable, ni le prix payé. Seul le tarif du vendeur est facturé.
                            </p>
                          </div>
                        ) : null}

                        {/* ── Pays de livraison : choisi AVANT de payer (spec §6) ── */}
                        {countryOptions.length > 1 && (
                          <div className="mt-2 sm:max-w-xs">
                            <SearchSelect
                              label="Pays de livraison"
                              value={countryValue}
                              options={countryOptions.map((entry) => ({
                                value: entry.code,
                                label: entry.name,
                                hint: entry.code,
                              }))}
                              onChange={(code) =>
                                setSellerCountries((current) => ({
                                  ...current,
                                  [seller.sellerId]: code,
                                }))
                              }
                              placeholder="Choisir un pays"
                              searchPlaceholder="Rechercher un pays…"
                            />
                          </div>
                        )}

                        {/* ── PAYS DESSERVIS (chantier panier) : visible AVANT
                            le paiement, avec explication et contact vendeur. ── */}
                        {(() => {
                          const coverage =
                            coverages.find((entry) => entry.sellerId === seller.sellerId) ?? null;
                          const blocked =
                            blockedSellers.find((entry) => entry.sellerId === seller.sellerId) ??
                            null;
                          return (
                            <div className="mt-2 space-y-2">
                              <p className="flex items-start gap-1.5 text-[11px] text-gray-500">
                                <span
                                  className="material-icons text-[13px] text-gray-400"
                                  aria-hidden="true"
                                >
                                  local_shipping
                                </span>
                                <span>
                                  {coverage && coverage.configured && coverage.countries.length > 0
                                    ? `Livre à : ${coverage.countries
                                        .map((code) => countryName(code))
                                        .join(", ")}`
                                    : "Aucune zone de livraison publiée par ce vendeur"}
                                </span>
                              </p>

                              {blocked && (
                                <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                                  <p className="text-[12px] font-extrabold text-red-700">
                                    Livraison impossible vers {countryName(blocked.countryCode)}
                                  </p>
                                  <p className="mt-1 text-[11px] leading-relaxed text-red-800">
                                    Cette boutique ne livre pas dans ce pays. Demandez-lui une
                                    solution ou un devis : la commande reste bloquée tant
                                    qu&apos;il n&apos;a pas ajouté ce pays à ses zones.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setChatTarget({
                                        sellerId: blocked.sellerId,
                                        shopName: blocked.shopName,
                                      })
                                    }
                                    className="mt-2 inline-flex items-center gap-1 rounded-lg bg-orange-500 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-orange-600"
                                  >
                                    <span className="material-icons text-[13px]" aria-hidden="true">
                                      chat
                                    </span>
                                    Contacter le vendeur
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* ── Paiement à la livraison : il se convient avec le
                            VENDEUR dans la messagerie. Il envoie alors une facture
                            « espèces à la livraison » avec le montant exact à
                            régler à la remise — le panier ne décide donc aucun
                            montant d'encaissement. ── */}
                        {seller.acceptsCod && (
                          <p className="mt-2 text-[11px] text-gray-500">
                            Vous préférez ne régler que les <span className="font-semibold">frais de
                            livraison</span> à la réception ? Demandez-le au vendeur avec
                            « Demander un devis » ci-dessus : il vous enverra une facture avec ces
                            frais, que le livreur encaissera à la remise — le prix du produit se
                            règle sur IBXpress.
                          </p>
                        )}

                        {chosen && !chosen.needsZone && (
                          <p className="mt-2 text-[11px] text-gray-500">
                            {chosen.option?.kind === "pickup"
                              ? "Réception retenue : retrait chez le vendeur (gratuit)."
                              : chosen.firm && chosen.amount !== null
                                ? `Tarif applicable retenu : ${amountLabel(chosen.amount, chosen.currency)}.`
                                : "Ce montant est une estimation : seul le tarif du vendeur est facturé."}
                          </p>
                        )}

                        {/* Total de CE vendeur : le client ne paie pas un vendeur pour un autre. */}
                        <p className="mt-2 text-[11px] font-semibold text-gray-600">
                          Total {seller.shopName ?? "vendeur"} :{" "}
                          {formatPrice(convertPrice(groupProductsBase, BASE_CURRENCY, currency), currency)}
                          {chosen?.firm && chosen.amount !== null && chosen.amount > 0
                            ? ` + ${amountLabel(chosen.amount, chosen.currency)} de livraison`
                            : ""}
                        </p>
                      </div>
                    )}
                  </section>
                );
              })}

              {/* Produits affiliés : achetés sur le site du vendeur, hors commande. */}
              {affiliateItems.length > 0 && (
                <div>
                  <h2 className="text-sm font-bold text-gray-700 mb-3 flex items-center gap-2">
                    <span className="material-icons text-base text-purple-500" aria-hidden="true">open_in_new</span>
                    Produits affiliés ({affiliateItems.length})
                  </h2>
                  <div className="flex flex-col gap-3">
                    {affiliateItems.map((item, idx) => (
                      <CartItem
                        key={item.productId ?? item.id ?? idx}
                        item={item}
                        currency={currency}
                        updateQty={updateQty}
                        removeItem={removeItem}
                        isAffiliate
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── Résumé ── */}
            <div className="lg:w-80 shrink-0">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sticky top-20">
                <h2 className="font-bold text-gray-900 text-lg mb-6">Résumé</h2>

                <Suggestions items={items.filter(isOrderable).map(x=>({productId:itemKey(x),quantity:x.qty||1}))} choose={code=>{setCoupon(code);void applyCoupon(code)}}/>
                {/* Coupon */}
                <div className="flex gap-2 mb-2">
                  <input
                    value={coupon}
                    onChange={(e) => setCoupon(e.target.value)}
                    placeholder="Code promo"
                    className="flex-1 px-4 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                  <button
                    onClick={applyCoupon}
                    disabled={couponLoading}
                    className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors ${couponLoading ? "bg-gray-300 text-white" : "bg-orange-500 text-white hover:bg-orange-600"}`}
                  >
                    {couponLoading ? "Vérification…" : "Appliquer"}
                  </button>
                </div>
                {couponNotice && (
                  <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-2.5 text-xs mb-4">
                    <span className="material-icons text-base" aria-hidden="true">error_outline</span>
                    <span>{couponNotice}</span>
                  </div>
                )}
                {appliedPromo && (
                  <div className="flex items-center gap-2 bg-green-50 border border-green-200 text-green-700 rounded-xl p-2.5 text-sm mb-4">
                    <span className="material-icons text-base" aria-hidden="true">check_circle</span>
                    {appliedPromo.label} ({appliedPromo.code}) : -{appliedPromo.discountPercent}%
                  </div>
                )}

                {/* Lines */}
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Sous-total</span>
                    <span>{formatPrice(convertPrice(subtotalBase, BASE_CURRENCY, currency), currency)}</span>
                  </div>
                  {appliedPromo && (
                    <div className="flex justify-between text-green-600">
                      <span>Réduction (-{appliedPromo.discountPercent}%)</span>
                      <span>-{formatPrice(convertPrice(discount, BASE_CURRENCY, currency), currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>Livraison</span>
                    {deliveryLoading ? (
                      <span className="text-gray-400">Calcul…</span>
                    ) : firmDeliveries.length === 0 ? (
                      <span className="text-gray-400">
                        {chosenDeliveries.some((entry) => entry.option?.kind === "pickup")
                          ? "Retrait (gratuit)"
                          : "Aucun tarif applicable"}
                      </span>
                    ) : deliveryFixed === 0 ? (
                      <span className="text-green-600 font-semibold">Offerte</span>
                    ) : (
                      <span>{amountLabel(deliveryFixed, deliveryCurrency)}</span>
                    )}
                  </div>
                  {/* L'estimation IBXpress n'est PAS ajoutée : elle est annoncée à part. */}
                  {chosenDeliveries.some((entry) => !entry.firm && !entry.needsZone && entry.amount !== null) && (
                    <div className="flex justify-between text-gray-400 text-xs">
                      <span>Estimation IBXpress (indicative)</span>
                      <span>
                        ≈{" "}
                        {amountLabel(
                          chosenDeliveries
                            .filter((entry) => !entry.firm && !entry.needsZone && entry.amount !== null)
                            .reduce((sum, entry) => sum + (entry.amount ?? 0), 0),
                          chosenDeliveries.find((entry) => !entry.firm && entry.currency)?.currency ??
                            deliveryCurrency,
                        )}
                      </span>
                    </div>
                  )}
                  {/* Ce qui est réglé au moment de la commande : les frais de
                      livraison connus (les prix de zone du vendeur).
                      Le paiement à la livraison, lui, se convient dans la
                      messagerie et porte alors sur le total de la facture. */}
                  <div className="flex justify-between text-gray-500 text-xs border-t border-gray-100 pt-2">
                    <span>À payer maintenant</span>
                    <span>
                      {formatPrice(convertPrice(payableBase, BASE_CURRENCY, currency), currency)}
                    </span>
                  </div>
                </div>

                <div className="border-t border-gray-100 mt-4 pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                      <span className="material-icons text-base text-orange-500" aria-hidden="true">location_on</span>
                      Livraison
                    </span>
                    <Link href="/addresses" className="text-xs font-semibold text-orange-500 hover:underline">
                      {deliveryAddress ? "Modifier" : "Ajouter une adresse"}
                    </Link>
                  </div>
                  {deliveryAddress ? (
                    <>
                      <p className="text-sm text-gray-700">
                        {deliveryAddress.contact_name ? `${deliveryAddress.contact_name} · ` : ""}
                        {deliveryAddress.street}, {deliveryAddress.city} ({deliveryAddress.country})
                      </p>
                      {deliveryAddress.lat && deliveryAddress.lng ? (
                        <a
                          href={`https://www.google.com/maps?q=${deliveryAddress.lat},${deliveryAddress.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-blue-500 hover:underline mt-1"
                        >
                          <span className="material-icons text-xs" aria-hidden="true">map</span>
                          Voir la position exacte sur la carte
                        </a>
                      ) : (
                        <p className="text-xs text-gray-400 mt-1">
                          Position exacte non renseignée : modifiez l&apos;adresse pour la mesurer.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-gray-500">
                      Aucune adresse enregistrée : la commande sera créée sans adresse de livraison.
                      Ajoutez-en une pour que le livreur dispose du point exact.
                    </p>
                  )}
                </div>

                {deliveryNotice && (
                  <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                    {deliveryNotice}
                  </p>
                )}

                {deliveryMissingChoice && (
                  <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                    {deliverySellers.some(
                      (seller) =>
                        (seller.productIds ?? []).length > 0 &&
                        !(seller.options ?? []).some(
                          (option) =>
                            option.available &&
                            (option.kind === "delivery" ||
                              option.kind === "zone" ||
                              option.kind === "pickup"),
                        ),
                    )
                      ? "Aucun tarif ne couvre votre adresse pour l'un des vendeurs : demandez-lui un devis (bouton « Demander un devis »). Aucune commande ne sera créée tant que le prix n'est pas convenu."
                      : "Choisissez comment recevoir chaque commande (Livraison ou Retrait chez le vendeur) pour continuer."}
                  </p>
                )}

                {deliveryNeedsZone && (
                  <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                    Choisissez votre zone de livraison : le tarif du vendeur s&apos;ajoutera au total.
                  </p>
                )}

                <div className="border-t border-gray-100 mt-4 pt-4 flex justify-between font-extrabold text-gray-900">
                  <span>Total produits</span>
                  <span className="text-orange-500">{formatPrice(total, currency)}</span>
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  {firmDeliveries.length > 0 && deliveryFixed > 0
                    ? `Livraison ajoutée : ${amountLabel(deliveryFixed, deliveryCurrency)}.`
                    : firmDeliveries.length > 0
                      ? "Aucun frais de livraison (retrait ou livraison offerte)."
                      : deliveryHasUnconfirmed
                        ? "La livraison estimée n'est pas comprise dans ce total : seul un tarif applicable est facturé."
                        : "Le total ci-dessus ne comprend pas encore la livraison."}
                </p>

                {orderResult && (
                  <div className="bg-green-50 border border-green-200 rounded-xl p-3 text-sm mb-4 mt-4">
                    <p className="font-bold text-green-800">
                      {(orderResult.orders?.length ?? 0) > 1
                        ? `Paiement enregistré · ${orderResult.orders.length} commandes vendeurs`
                        : "Commande enregistrée"}
                    </p>
                    {(orderResult.orders ?? []).map((order) => (
                      <p key={order.id} className="text-green-700 mt-1 break-all">
                        N° {String(order.id).slice(0, 8).toUpperCase()} ·{" "}
                        {formatPrice(order.totalAmount, order.currency)}
                        {order.delivery
                          ? ` · ${order.delivery.label}${
                              order.delivery.amount === null
                                ? " (prix à confirmer)"
                                : ` (${amountLabel(order.delivery.amount, order.delivery.currency)})`
                            }`
                          : ""}{" "}
                        · {order.items?.length ?? 0} ligne(s)
                      </p>
                    ))}
                    {orderResult.group ? (
                      <p className="text-green-900 font-extrabold mt-2">
                        {orderResult.paymentStatus === "cod_pending"
                          ? "Total à préparer pour la livraison :"
                          : orderResult.paymentStatus === "paid"
                            ? "Total payé :"
                            : "Total à régler :"}{" "}
                        {formatPrice(orderResult.group.totalAmount, orderResult.group.currency)}
                        {orderResult.group.discountAmount > 0
                          ? ` (remise ${amountLabel(orderResult.group.discountAmount, orderResult.group.currency)} répartie entre les vendeurs)`
                          : ""}
                      </p>
                    ) : null}
                    {orderResult.paymentStatus === "cod_pending" && (
                      <p className="text-green-700 mt-1">
                        Paiement à la livraison : le livreur encaisse ce montant à la remise. Il est
                        enregistré avec votre commande — vous n&apos;avez rien à calculer.
                      </p>
                    )}

                    {/* Paiement par le SOLDE IBX : on dit ce qui s'est réellement
                        passé. Soit le montant exact a été débité, soit rien ne l'a
                        été et on affiche ce qu'il manque. */}
                    {orderResult.wallet?.paid === true && (
                      <p className="text-green-800 font-semibold mt-1">
                        Payé avec votre solde IBX :{" "}
                        {formatPrice(orderResult.wallet.needed, orderResult.group?.currency ?? "XOF")}{" "}
                        débités. Nouveau solde :{" "}
                        {formatPrice(orderResult.wallet.available, orderResult.group?.currency ?? "XOF")}.
                      </p>
                    )}
                    {orderResult.wallet && orderResult.wallet.paid === false && (
                      <div className="mt-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2 text-xs">
                        <p className="font-bold">
                          Commande enregistrée, mais votre solde IBX ne couvrait pas le montant.
                        </p>
                        <p className="mt-1">
                          Il manquait{" "}
                          <span className="font-extrabold">
                            {formatPrice(orderResult.wallet.shortfall, orderResult.group?.currency ?? "XOF")}
                          </span>{" "}
                          (disponible {formatPrice(orderResult.wallet.available, orderResult.group?.currency ?? "XOF")} pour{" "}
                          {formatPrice(orderResult.wallet.needed, orderResult.group?.currency ?? "XOF")} à régler).
                          <span className="font-semibold"> Rien n&apos;a été débité.</span> Rechargez
                          votre portefeuille, puis réglez la commande depuis « Commandes à régler ».
                        </p>
                        <Link
                          href="/wallet"
                          className="inline-block mt-2 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold text-[11px] hover:bg-amber-700"
                        >
                          Recharger mon portefeuille
                        </Link>
                      </div>
                    )}

                    <Link href="/my-orders" className="inline-block mt-2 text-green-800 font-bold underline">
                      Suivre mes commandes
                    </Link>
                  </div>
                )}

                {checkoutError && (
                  <div className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-3 text-sm mb-4 mt-4">
                    {checkoutError}
                  </div>
                )}

                {demoItems.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-xs mb-4">
                    {demoItems.length} article(s) de démonstration dans ce panier : ils proviennent de la
                    vitrine et n&apos;existent pas dans la base IBXpress. Retirez-les pour pouvoir
                    commander les articles réels.
                  </div>
                )}

                {/* Moyen de paiement du panier : uniquement ce qui se règle
                    MAINTENANT. Le paiement à la livraison se demande au vendeur
                    dans la messagerie, qui envoie une facture dédiée. */}
                {!addressProblem && (
                  <div className="border-t border-gray-100 mt-4 pt-4">
                    <p className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-1.5">
                      <span className="material-icons text-base text-orange-500" aria-hidden="true">
                        payments
                      </span>
                      Moyen de paiement
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: "mobile_money", label: "Mobile Money" },
                        { id: "card", label: "Carte bancaire" },
                        { id: "bank_transfer", label: "Virement" },
                        {
                          id: "wallet",
                          label: "Payer avec mon solde IBX",
                          /**
                           * Le solde est en FCFA, comme le montant débité. Le bouton
                           * n'est actif que si le solde couvre réellement le panier.
                           */
                          disabled: !walletCheck.sufficient,
                          hint:
                            walletBalance === null
                              ? "solde inconnu"
                              : `solde ${formatPrice(convertPrice(walletCheck.available, BASE_CURRENCY, currency), currency)}`,
                        },
                      ].map((method) => {
                        const active = paymentMethod === method.id;
                        return (
                          <button
                            key={method.id}
                            type="button"
                            disabled={method.disabled === true}
                            onClick={() => setPaymentMethod(method.id)}
                            className={`px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${
                              method.disabled === true
                                ? "border-gray-200 text-gray-400 cursor-not-allowed"
                                : active
                                  ? "border-orange-400 bg-orange-50 text-orange-600"
                                  : "border-gray-200 text-gray-600 hover:bg-gray-50"
                            }`}
                          >
                            {method.label}
                            {method.hint ? (
                              <span className="block text-[10px] font-normal text-gray-400">
                                {method.hint}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    {/*
                      SOLDE IBX INSUFFISANT : on dit EXACTEMENT combien il manque,
                      plutôt qu'un refus sec au moment de valider.
                    */}
                    {paymentMethod === "wallet" && !walletCheck.sufficient && (
                      <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs">
                        <p className="font-bold">
                          {walletBalance === null
                            ? "Solde IBX indisponible"
                            : "Solde IBX insuffisant"}
                        </p>
                        {walletBalance === null ? (
                          <p className="mt-1">
                            Votre solde n&apos;a pas pu être lu (connexion ou portefeuille
                            indisponible).{" "}
                            <Link href="/wallet" className="font-semibold underline">
                              Ouvrir mon portefeuille
                            </Link>
                          </p>
                        ) : (
                          <>
                            <p className="mt-1">
                              Il vous manque{" "}
                              <span className="font-extrabold">
                                {formatPrice(
                                  convertPrice(walletCheck.shortfall, BASE_CURRENCY, currency),
                                  currency,
                                )}
                              </span>
                              .
                            </p>
                            <p className="mt-0.5">
                              Disponible : {formatPrice(convertPrice(walletCheck.available, BASE_CURRENCY, currency), currency)} ·
                              à payer : {formatPrice(convertPrice(walletCheck.needed, BASE_CURRENCY, currency), currency)}
                            </p>
                            <Link
                              href="/wallet"
                              className="inline-block mt-2 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold text-[11px] hover:bg-amber-700"
                            >
                              Recharger mon portefeuille
                            </Link>
                          </>
                        )}
                      </div>
                    )}

                    {paymentMethod === "wallet" && walletCheck.sufficient && (
                      <p className="mt-2 text-[11px] text-green-700">
                        Le montant exact de {formatPrice(convertPrice(walletCheck.needed, BASE_CURRENCY, currency), currency)} sera
                        débité de votre solde IBX, immédiatement après la commande. Il vous
                        restera{" "}
                        {formatPrice(
                          convertPrice(walletCheck.available - walletCheck.needed, BASE_CURRENCY, currency),
                          currency,
                        )}.
                      </p>
                    )}

                    {/* Le paiement à la livraison n'est PAS un moyen de ce panier : il se
                        limite aux FRAIS DE LIVRAISON, accordés par le vendeur dans la
                        messagerie (facture). Le produit se paie ici, sur IBXpress. */}
                    <p className="mt-2 text-[11px] text-gray-500">
                      Vous préférez régler les <span className="font-semibold">frais de livraison</span>{" "}
                      à la réception ? Demandez-le au vendeur dans la messagerie (« Contacter le
                      vendeur ») : s&apos;il accepte, il vous envoie une facture avec ces frais, que le
                      livreur encaissera à la remise.
                    </p>
                  </div>
                )}

                {addressProblem && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-xs mb-4">
                    <p className="font-semibold">{addressProblem}</p>
                    <Link href="/addresses" className="inline-block mt-1 font-bold underline">
                      Renseigner mon adresse de livraison
                    </Link>
                  </div>
                )}

                {!addressProblem && deliveryAddress && (
                  <div className="bg-gray-50 border border-gray-100 text-gray-600 rounded-xl p-3 text-xs mb-4 flex items-start gap-2">
                    <span className="material-icons text-base text-orange-500" aria-hidden="true">
                      location_on
                    </span>
                    <span>
                      <span className="block font-semibold text-gray-800">Livraison</span>
                      {formatDeliveryAddress(deliveryAddress)}
                      <span className="block">
                        {deliveryAddress.contact_name} · {deliveryAddress.contact_phone}
                      </span>
                      <Link href="/addresses" className="inline-block mt-1 font-semibold text-orange-600 underline">
                        Changer d&apos;adresse
                      </Link>
                    </span>
                  </div>
                )}

                <button
                  onClick={placeOrder}
                  disabled={submitting || !canOrder}
                  className={`w-full mt-6 py-3 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 ${
                    submitting || !canOrder
                      ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                      : "bg-orange-500 hover:bg-orange-600 text-white"
                  }`}
                >
                  <span className="material-icons text-base" aria-hidden="true">lock</span>
                  {submitting ? "Enregistrement…" : "Passer la commande"}
                </button>
                <a href="/trust?context=checkout" target="_blank" rel="noreferrer" className="block text-center text-sm text-orange-700 mt-3 underline">Conditions de vente, protection et recours</a>

                <div className="flex items-center justify-center gap-2 mt-4 text-xs text-gray-400">
                  <span className="material-icons text-sm" aria-hidden="true">verified_user</span>
                  Vérifiez le montant avant de payer
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Popup : les zones configurées par le vendeur, avec leurs prix ── */}
      {zonePicker && (() => {
        const seller = deliverySellers.find((entry) => entry.sellerId === zonePicker.sellerId);
        if (!seller) return null;
        /**
         * Seules les zones à TARIF APPLICABLE sont sélectionnables : une zone
         * « sur devis » (ou estimée au kilomètre) ne peut pas être payée — elle
         * relève de la conversation avec le vendeur.
         */
        const zones = (seller.zones ?? []).filter(
          (zone) => zone.priceKind === "fixed" && zone.amount !== null,
        );
        const needle = normalizeSearch(zoneQuery);
        const visibleZones =
          needle.length === 0
            ? zones
            : zones.filter((zone) => normalizeSearch(String(zone.name ?? "")).includes(needle));

        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={(event) => {
              if (event.target === event.currentTarget) setZonePicker(null);
            }}
          >
            <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <div>
                  <p className="font-bold text-gray-900 text-sm">Où se trouve votre livraison ?</p>
                  <p className="text-[11px] text-gray-500">
                    Zones de {seller.shopName ?? "ce vendeur"} — le tarif affiché est un tarif
                    APPLICABLE défini par le vendeur : il s&apos;ajoute au total.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setZonePicker(null)}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"
                  aria-label="Fermer"
                >
                  <span className="material-icons text-base" aria-hidden="true">close</span>
                </button>
              </div>

              {/* Recherche : un vendeur peut couvrir des dizaines de zones. */}
              {zones.length > 6 && (
                <div className="px-3 pt-3">
                  <div className="relative">
                    <span
                      className="material-icons absolute left-2.5 top-1/2 -translate-y-1/2 text-base text-gray-400"
                      aria-hidden="true"
                    >
                      search
                    </span>
                    <input
                      value={zoneQuery}
                      onChange={(event) => setZoneQuery(event.target.value)}
                      placeholder="Rechercher ma zone…"
                      className="w-full border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                  </div>
                </div>
              )}

              <div className="max-h-80 overflow-y-auto p-3">
                {zones.length === 0 ? (
                  <p className="text-sm text-gray-600 px-1 py-3">
                    Le vendeur n&apos;a pas configuré la livraison par zone.
                  </p>
                ) : visibleZones.length === 0 ? (
                  <p className="text-sm text-gray-600 px-1 py-3">
                    {`Aucune zone ne correspond à « ${zoneQuery.trim()} ».`}
                  </p>
                ) : (
                  visibleZones.map((zone) => {
                    const selected = zoneChoices[seller.sellerId] === zone.id;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => {
                          setZoneChoices((current) => ({ ...current, [seller.sellerId]: zone.id }));
                          setZoneQuery("");
                          setZonePicker(null);
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 mb-1.5 rounded-xl border text-left transition-colors ${
                          selected ? "border-orange-400 bg-orange-50" : "border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-gray-800">
                            {zone.name}
                            {zone.matched ? (
                              <span className="ml-2 text-[10px] font-bold text-orange-600">
                                recommandée
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-sm font-extrabold ${
                            zone.amount === null ? "text-gray-400" : "text-orange-500"
                          }`}
                        >
                          {zone.amount === null
                            ? "Prix à convenir"
                            : `${zone.priceKind === "estimated" ? "≈ " : ""}${amountLabel(zone.amount, zone.currency)}`}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="px-4 py-3 border-t border-gray-100 text-[11px] text-gray-400">
                Votre zone n&apos;est pas listée ? Choisissez « Contacter le vendeur pour le prix de
                livraison » : il vous donnera un prix.
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Messagerie : convenir du prix de livraison avec le vendeur ── */}
      {chatTarget && (
        <ChatModal
          open
          onClose={() => setChatTarget(null)}
          currentUserId={currentUserId}
          sellerId={chatTarget.sellerId}
          sellerName={chatTarget.shopName ?? "Vendeur"}
          productId={chatProductFor(chatTarget.sellerId).productId}
          productName={chatProductFor(chatTarget.sellerId).productName}
          initialText={
            chatGroup
              ? deliveryRequestMessage(
                  { sellerId: chatTarget.sellerId },
                  chatGroup,
                )
              : "Bonjour, je souhaite connaître le prix de la livraison de ma commande."
          }
        />
      )}
    </MainLayout>
  );
}

function CartItem({ item, currency, updateQty, removeItem, isAffiliate, embedded = false }) {
  const price = convertPrice(itemPrice(item), item.currency || BASE_CURRENCY, currency);
  const total = price * item.qty;
  const key = itemKey(item);

  return (
    <div
      className={
        embedded
          ? "rounded-xl border border-gray-100 p-3 flex gap-3"
          : "bg-white rounded-2xl border border-gray-100 p-4 flex gap-4 hover:shadow-md transition-shadow"
      }
    >
      <Link href={`/marketplace/product/${key}`} className="shrink-0">
        <img
          src={item.image || "https://via.placeholder.com/80"}
          alt={item.title}
          className={`${embedded ? "w-16 h-16" : "w-20 h-20"} object-cover rounded-xl bg-gray-50`}
        />
      </Link>
      <div className="flex-1 min-w-0">
        <Link href={`/marketplace/product/${key}`} className="text-sm font-semibold text-gray-800 hover:text-orange-500 line-clamp-2 block">
          {item.title}
        </Link>
        {/* Variante exacte choisie (instantané conservé dans le panier). */}
        {item.variantLabel ? (
          <p className="mt-0.5 text-[11px] font-semibold text-orange-600">{item.variantLabel}</p>
        ) : null}
        <div className="flex items-center gap-2 mt-1">
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{item.category}</span>
          {isAffiliate && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-600">Affilié</span>
          )}
          {!isOrderable(item) && (
            <span
              className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700"
              title="Article de démonstration : il n'existe pas dans la base IBXpress et ne peut pas être commandé."
            >
              Démo — non commandable
            </span>
          )}
        </div>
        <div className="flex items-center justify-between mt-3">
          {isAffiliate ? (
            <a
              href={item.affiliateUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-purple-600 font-semibold flex items-center gap-1 hover:underline"
            >
              Acheter sur le site vendeur
              <span className="material-icons text-sm" aria-hidden="true">open_in_new</span>
            </a>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => updateQty(item.lineId ?? key, item.qty - 1)}
                className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center hover:bg-gray-100 transition-colors"
              >
                <span className="material-icons text-base" aria-hidden="true">remove</span>
              </button>
              <span className="text-sm font-bold text-gray-800 w-6 text-center">{item.qty}</span>
              <button
                onClick={() => updateQty(item.lineId ?? key, item.qty + 1)}
                className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center hover:bg-gray-100 transition-colors"
              >
                <span className="material-icons text-base" aria-hidden="true">add</span>
              </button>
            </div>
          )}
          <div className="flex items-center gap-3">
            <span className="font-extrabold text-orange-500">{formatPrice(total, currency)}</span>
            <button
              onClick={() => removeItem(item.lineId ?? key)}
              className="w-8 h-8 rounded-full hover:bg-red-50 flex items-center justify-center transition-colors"
            >
              <span className="material-icons text-base text-red-400" aria-hidden="true">delete</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
