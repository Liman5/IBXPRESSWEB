"use client";
import {Preferences} from "../components/benefits/Smart"
import {ProfileBenefits} from "../components/benefits/Benefits"
import { useEffect, useState } from "react";
import Link from "next/link";
import {deliveryApiFetch} from "../lib/delivery/clientApi";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import { fetchMyAvatar } from "../lib/storage/clientProfile";
import { getAccessToken } from "../lib/delivery/clientApi";
import { supabase } from "../lib/supabaseClient";
import { accountTypeLabel } from "../lib/accountType";
import SearchSelect from "../components/delivery/SearchSelect";
import NotificationPreferencesPanel from "../components/notifications/NotificationPreferencesPanel";
import { CURRENCY_OPTIONS } from "../lib/currency";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";
import { useAllFavoriteProducts, toggleFavorite } from "../lib/products/favorites";
import {arrange,useSmart} from "../components/benefits/Smart";
import { buildRecommendations } from "../lib/products/recommendations";
import { useCardLanguage, setCardLanguage } from "../lib/products/cardLanguage";
import {Rail} from "../components/marketplace/Campaigns";
import ServiceIcon from "../components/profile/ServiceIcon";
import ProfileProductGrid from "../components/profile/ProfileProductGrid";

/**
 * Sections de la page Compte — trois, dans cet ordre : Service, Commande,
 * Paramètres.
 *
 * « Service » contient les tuiles de fonctionnalités, les produits FAVORIS puis
 * les RECOMMANDATIONS. « Commande » contient les commandes, les produits
 * récemment consultés et les recommandations. Les détails du compte vivent sur
 * leur page (`/profile/details`), ouverte depuis la carte d'identité.
 */
const TABS = ["service", "commande", "paramètres"];

export default function ProfilePage() {
  const { user, logout, saveProfile } = useAuth() || {};
  const [history,setHistory]=useState(null);
  const orders=user?.id && history?.id===user.id?history.orders:null;
  useEffect(()=>{
    let current=true;
    if(user?.id)void deliveryApiFetch("/api/orders").then(result=>{
      if(current&&result.ok&&Array.isArray(result.data.orders))setHistory({id:user.id,orders:result.data.orders});
    });
    return ()=>{current=false};
  },[user?.id]);
  const [tab, setTab] = useState("service");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  /**
   * Le compte a-t-il une fiche livreur (`public.delivery_drivers`) ? C'est la
   * seule condition d'affichage de « Espace livreur » : quelqu'un qui ne s'est
   * jamais inscrit comme livreur ne voit pas cet accès.
   */
  const [isDriver, setIsDriver] = useState(false);
  const [sellerProfile, setSellerProfile] = useState(null);
  const language = useCardLanguage();
  const [orderAlerts, setOrderAlerts] = useState(true);
  const [promoEmails, setPromoEmails] = useState(false);
  /** Photo de profil enregistrée dans `profiles.avatar_url` (bucket R2 public). */
  const [avatarUrl, setAvatarUrl] = useState("");
  /** L'URL de la photo ne répond plus : on retombe sur les initiales. */
  const [avatarBroken, setAvatarBroken] = useState(false);
  /** Préférence : apparaître (nom + photo) dans les avatars/arrivées du live. */
  const [showInLive, setShowInLive] = useState(true);
  const [liveVisibilityBusy, setLiveVisibilityBusy] = useState(false);
  const [liveVisibilityError, setLiveVisibilityError] = useState("");
  /**
   * Devise d'AFFICHAGE. Elle vit dans le contexte global (`DisplayCurrencyProvider`) :
   * `profiles.preferred_currency` fait foi, le navigateur en garde une copie, et
   * TOUS les prix du site la suivent — le changement est donc immédiat, sans
   * rechargement. Le FCFA reste la devise de référence des montants enregistrés.
   */
  const { currency, setCurrency: applyDisplayCurrency } = useDisplayCurrency();

  /**
   * Produits récemment consultés : identifiants conservés sur l'appareil par la
   * fiche produit, puis relus depuis le catalogue (mêmes données que le marketplace).
   */
  const catalog = useMarketplaceCatalog();
  const [recentIds, setRecentIds] = useState([]);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("ibx_recent") || "[]");
      setRecentIds(Array.isArray(stored) ? stored.slice(0, 8) : []);
    } catch {
      setRecentIds([]);
    }
  }, [tab]);

  const recentProducts = recentIds
    .map((id) => catalog.products.find((product) => String(product.id) === String(id)))
    .filter(Boolean);

  /** Favoris : liste locale, relue dans le catalogue réel (fiche supprimée = masquée). */
  const favorites = useAllFavoriteProducts();

  /**
   * Section « Mes produits favoris » : 2 produits MAXIMUM, puis « Voir tout ».
   * Un favori devenu indisponible garde sa carte, avec le badge « Indisponible ».
   */
  const favoriteCards = favorites.items.slice(0, 8).map((item) =>
    item.product
      ? { ...item.product, unavailable: !item.available }
      : { id: item.id, name: "Produit retiré", price: 0, image: "", unavailable: true }
  );

  /**
   * Recommandations calculées LOCALEMENT à partir de ce que la personne connaît
   * déjà (favoris + consultations) : aucune donnée envoyée, aucune invention.
   */
  const smartOrder=useSmart(catalog.products);
  const recommendations = smartOrder.length ? arrange(catalog.products.filter(p=>smartOrder.includes(p.id)),smartOrder).slice(0,8) : buildRecommendations({
    products: catalog.products,
    recentIds,
    favoriteIds: favorites.ids,
    limit: 8,
  });


  const initials = user ? (user.displayName || user.email || "U").slice(0, 2).toUpperCase() : "?";

  /** Photo affichée dans la carte d'identité (initiales si l'image ne charge pas). */
  const avatarSrc = avatarBroken ? "" : avatarUrl || user?.photoURL || "";

  // La photo enregistrée côté serveur est relue au chargement (source de vérité).
  // Le jeton de session est transmis : sans lui l'API répond 401 et la photo
  // semblait « disparaître » après rechargement.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      const result = await fetchMyAvatar();
      if (!cancelled && result.avatarUrl) setAvatarUrl(result.avatarUrl);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!supabase || !user?.uid) return;
    supabase
      .from("seller_profiles")
      .select("application_status, is_verified, is_banned, shop_name")
      .eq("user_id", user.uid)
      .maybeSingle()
      .then(({ data }) => setSellerProfile(data || null));
  }, [user?.uid]);

  /**
   * Espace livreur : la route `/api/delivery/drivers/me` est protégée côté
   * serveur. Un 403/404 signifie « aucune fiche livreur pour ce compte » — le
   * raccourci est alors masqué, sans message d'erreur.
   */
  useEffect(() => {
    if (!user?.uid) {
      setIsDriver(false);
      return;
    }
    let cancelled = false;

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const response = await fetch("/api/delivery/drivers/me", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!cancelled) setIsDriver(response.ok);
      } catch {
        /* silencieux : sans réponse, le raccourci reste masqué */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  /**
   * Rôle enregistré du compte (`public.profiles.role`) : c'est LUI qui décide du
   * type affiché. Sans cette lecture, un livreur IBXpress était présenté comme un
   * acheteur — seul le statut vendeur était regardé.
   */
  const [accountRole, setAccountRole] = useState(null);

  useEffect(() => {
    if (!supabase || !user?.uid) return;
    let active = true;
    supabase
      .from("profiles")
      .select("role, preferred_currency")
      .eq("id", user.uid)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        setAccountRole(typeof data?.role === "string" ? data.role : null);
        /**
         * Devise d'affichage : le contexte global lit déjà `profiles.preferred_currency`
         * (et la corrige ici aussi si elle vient d'être modifiée depuis un autre
         * appareil). Tant que la migration 63 n'est pas exécutée, la colonne est
         * absente : la préférence mémorisée reste utilisée, sans erreur affichée.
         */
        if (typeof data?.preferred_currency === "string" && data.preferred_currency.length === 3) {
          applyDisplayCurrency(data.preferred_currency);
        }
      });
    return () => {
      active = false;
    };
  }, [user?.uid, applyDisplayCurrency]);

  /**
   * La devise mémorisée sur l'appareil est appliquée par le contexte global
   * (`DisplayCurrencyProvider`) : plus besoin de la relire ici, une seule source
   * de vérité pour tout le site.
   */

  /** Libellé du type de compte — le rôle fait foi (voir `accountTypeLabel`). */
  const accountLabel = accountTypeLabel({
    role: accountRole,
    sellerApproved: sellerProfile?.application_status === "approved" && !sellerProfile.is_banned,
  });

  /** Vendeur réellement approuvé : ouvre la tuile verte « Espace vendeur ». */
  const sellerApproved =
    sellerProfile?.application_status === "approved" && sellerProfile?.is_banned !== true;

  /**
   * Devise d'affichage.
   *
   * Elle est appliquée immédiatement (appareil) puis enregistrée dans
   * `profiles.preferred_currency` quand un compte est connecté : c'est le profil
   * qui fait foi, sur le site comme sur l'application mobile.
   */
  const handleCurrencyChange = async (next) => {
    // 1) Application IMMÉDIATE partout (contexte global + appareil) : tous les prix
    // affichés basculent, même les composants déjà montés.
    applyDisplayCurrency(next);
    setError("");
    if (!user || !saveProfile) return;

    try {
      // Seule la devise est écrite : le nom se modifie depuis « Mes détails ».
      await saveProfile({ preferred_currency: next });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      const message = String(err?.message ?? "");
      setError(
        /preferred_currency/.test(message)
          ? "Votre devise reste appliquée sur cet appareil, mais elle n'a pas pu être enregistrée " +
            "sur votre compte. Réessayez dans quelques minutes ; si le message persiste, contactez " +
            "le support IBXpress."
          : message || "La devise n'a pas pu être enregistrée sur votre compte.",
      );
    }
  };

  /* Lecture de la préférence existante (migration 94). */
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const response = await fetch("/api/profile/live-visibility", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);
        if (!cancelled && payload?.ok) setShowInLive(payload.data?.show !== false);
      } catch {
        /* silencieux : la valeur par défaut (visible) reste affichée */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  /**
   * Visibilité dans le live : le nom et la photo ne sont envoyés aux autres
   * participants que si cette préférence est active. Le compteur reste exact.
   */
  const toggleShowInLive = async (next) => {
    setLiveVisibilityError("");
    setShowInLive(next);
    setLiveVisibilityBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Connectez-vous pour modifier ce réglage.");

      const response = await fetch("/api/profile/live-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ show: next }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Réglage non enregistré.");
      }
    } catch (err) {
      setShowInLive(!next);
      setLiveVisibilityError(err.message || "Réglage non enregistré.");
    } finally {
      setLiveVisibilityBusy(false);
    }
  };

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-8">
        {!user && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-4 flex items-center gap-3">
            <span className="material-icons text-orange-400" aria-hidden="true">
              info
            </span>
            <p className="text-sm text-orange-700 flex-1">
              Connectez-vous pour gérer votre compte et suivre vos commandes.
            </p>
            <Link
              href="/login"
              className="shrink-0 bg-orange-500 text-white text-sm font-bold px-4 py-2 rounded-xl hover:bg-orange-600 transition-colors"
            >
              Se connecter
            </Link>
          </div>
        )}

        {/*
          CARTE D'IDENTITÉ COMPACTE — avatar à gauche, nom (15 px), email (11 px)
          et badges sur une seule ligne. Toute la zone ouvre « Mes détails »
          (consultation du compte, vérifications, photo). La déconnexion reste
          accessible en un clic, à droite.
        */}
        <div className="mb-4 flex items-center gap-2">
          <Link
            href="/profile/details"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-gray-100 bg-white p-3 transition-colors hover:border-orange-200"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-orange-100">
              {avatarSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarSrc}
                  alt={user?.displayName || "Photo de profil"}
                  className="h-full w-full object-cover"
                  onError={() => setAvatarBroken(true)}
                />
              ) : (
                <span className="text-sm font-extrabold text-orange-600">{initials}</span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-extrabold leading-5 text-gray-900">
                {user?.displayName || (user ? "Utilisateur" : "Visiteur")}
              </span>
              <span className="block truncate text-[11px] leading-4 text-gray-500">
                {user?.email || "Non connecté"}
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                  <span className="material-icons" style={{ fontSize: "12px" }} aria-hidden="true">
                    badge
                  </span>
                  {user ? accountLabel : "Invité"}
                </span>
                {sellerApproved ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-700">
                    <span className="material-icons" style={{ fontSize: "12px" }} aria-hidden="true">
                      verified
                    </span>
                    Vendeur vérifié
                  </span>
                ) : null}
                {isDriver ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                    <span className="material-icons" style={{ fontSize: "12px" }} aria-hidden="true">
                      delivery_dining
                    </span>
                    Livreur
                  </span>
                ) : null}
              </span>
            </span>
            <span className="material-icons shrink-0 text-gray-300" aria-hidden="true">
              chevron_right
            </span>
          </Link>
          {user ? (
            <button
              type="button"
              onClick={() => logout?.()}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="shrink-0 rounded-2xl border border-gray-100 bg-white p-3 text-gray-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500"
            >
              <span className="material-icons" style={{ fontSize: "20px" }} aria-hidden="true">
                logout
              </span>
            </button>
          ) : null}
        </div>

        {error ? (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3">
            <span className="material-icons text-red-500" style={{ fontSize: "16px" }} aria-hidden="true">
              error_outline
            </span>
            <p className="flex-1 text-xs font-semibold text-red-700">{error}</p>
          </div>
        ) : null}
        {saved ? (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-green-100 bg-green-50 p-3">
            <span className="material-icons text-green-600" style={{ fontSize: "16px" }} aria-hidden="true">
              check_circle
            </span>
            <p className="flex-1 text-xs font-semibold text-green-700">Modifications enregistrées</p>
          </div>
        ) : null}

        <div className="flex gap-1 bg-gray-100 rounded-2xl p-1 mb-6">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors capitalize ${
                tab === t ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {t==="commande"?"Mes commandes"+(orders?" ("+orders.length+")":""):t==="service"?"Services":t}
            </button>
          ))}
        </div>

        {/* Les détails du compte sont désormais sur `/profile/details` (voir la
            carte d'identité en haut de page). */}

        {tab === "service" && (
          <div className="flex flex-col gap-6">
            {/* ── SERVICES : tuiles de fonctionnalités ── */}
            <section>
              <Rail step={342}>{[["/ai","Essayez le Mode IA","Trouvez et comparez les produits"],["/wallet","Mon portefeuille IBX","Consultez vos opérations"],["/addresses","Mes adresses","Gérez vos lieux de livraison"]].map(([href,title,hint])=><Link className="block snap-start shrink-0 w-[330px] max-w-full bg-gradient-to-r from-orange-50 to-indigo-50 p-4 rounded-xl" key={href} href={href}><strong className="text-orange-700">{title}</strong><p className="text-sm">{hint}</p></Link>)}</Rail><h2 className="my-3 text-sm font-extrabold text-gray-900">Services IBXpress</h2>



              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {[
                  { href: "/wallet", icon: "account_balance_wallet", label: "Portefeuille" },
                  { href: "/addresses", icon: "location_on", label: "Adresses" },
                  { href: "/seller-space", icon: "storefront", label: "Vendre" },
                  { href: "/promotion", icon: "campaign", label: "Promouvoir" },
                  ...(isDriver
                    ? [{ href: "/driver-dashboard", icon: "delivery_dining", label: "Espace livreur" }]
                    : []),
                  { href: "/blog", icon: "rss_feed", label: "Blog" },
                ].map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="group flex flex-col items-center gap-1.5 rounded-2xl border border-gray-100 bg-white px-2 py-3 transition-all hover:border-orange-200 hover:shadow-md"
                  >
                    <ServiceIcon name={link.icon}/>
                    <span className="text-center text-[11px] font-semibold leading-tight text-gray-600">
                      {link.label}
                    </span>
                  </Link>
                ))}
                {sellerApproved ? (
                  <Link
                    href="/seller-dashboard"
                    className="flex flex-col items-center gap-1.5 rounded-2xl border border-gray-100 bg-white px-2 py-3 hover:border-orange-200"
                  >
                    <ServiceIcon name="storefront"/>
                    <span className="text-center text-[11px] font-bold leading-tight text-gray-700">
                      Espace vendeur
                    </span>
                  </Link>
                ) : null}
              </div>
            </section>

            <ProfileBenefits/><Preferences/>
            {/* ── FAVORIS ── */}
            <div className="rounded-2xl border border-gray-100 bg-white p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                  <span aria-hidden="true" className="material-icons text-red-500 text-base">
                    favorite
                  </span>
                  Mes produits favoris
                </h2>
                {favorites.ids.length > 2 ? (
                  <Link
                    href="/favorites"
                    className="flex shrink-0 items-center gap-1 text-xs font-bold text-orange-600 hover:text-orange-700"
                  >
                    Voir tout ({favorites.ids.length})
                    <span aria-hidden="true" className="material-icons text-sm">
                      chevron_right
                    </span>
                  </Link>
                ) : null}
              </div>
              {favorites.loading ? (
                <p className="text-xs text-gray-400">Chargement…</p>
              ) : (
                <ProfileProductGrid
                  products={favoriteCards}
                  emptyLabel="Aucun favori pour le moment : ouvrez un produit et touchez le cœur pour le retrouver ici."
                  onRemove={(id) => toggleFavorite(id)}
                />
              )}
              {favorites.error ? (
                <p className="mt-2 text-[11px] text-red-500">{favorites.error}</p>
              ) : null}
            </div>

            {/* ── RECOMMANDATIONS ── */}
            <div className="rounded-2xl border border-gray-100 bg-white p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-gray-900">
                <span aria-hidden="true" className="material-icons text-orange-500 text-base">
                  shopping_bag
                </span>
                Recommandations pour vous
              </h2>
              <ProfileProductGrid
                products={recommendations}
                emptyLabel="Aucune recommandation pour le moment : elles apparaissent après vos premières consultations."
              />
            </div>
          </div>
        )}

        {tab === "commande" && (
          <div className="flex flex-col gap-6">
            <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center py-10">
              <span className="material-icons text-4xl text-gray-300 mb-3 block" aria-hidden="true">
                receipt_long
              </span>
              <h3 className="font-bold text-gray-700 mb-2">Mes commandes</h3>
              {orders&&<div className="flex justify-center flex-wrap gap-2 mb-3">{Object.entries({pending:"En attente",confirmed:"Confirmées",paid:"Payées",shipped:"En cours de livraison",delivered:"Livrées",cancelled:"Annulées",refunded:"Remboursées",ready_for_pickup:"À retirer",picked_up:"Récupérées"}).map(([key,label])=>{
                const n=orders.filter(order=>order.status===key).length;
                return n?<span className="rounded-xl bg-orange-50 text-orange-800 px-3 py-2 text-xs" key={key}>{label} · {n}</span>:null;
              })}</div>}
              <p className="text-gray-400 text-sm mb-6">
                Consultez le statut de vos achats et suivez la livraison.
              </p>
              <Link
                href="/my-orders"
                className="inline-block bg-orange-500 text-white font-bold px-6 py-2.5 rounded-xl hover:bg-orange-600 transition-colors"
              >
                Voir mes commandes
              </Link>
            </div>

            {/* ── PRODUITS RÉCEMMENT CONSULTÉS ── */}
            <div className="bg-white rounded-2xl border border-gray-100 p-6">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span aria-hidden="true" className="material-icons text-orange-500">
                  history
                </span>
                Produits récemment consultés
              </h2>
              {recentProducts.length === 0 ? (
                <p className="text-sm text-gray-400">
                  Aucun produit consulté pour le moment : les articles que vous ouvrez apparaîtront
                  ici.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {recentProducts.map((product) => (
                    <Link
                      key={product.id}
                      href={`/marketplace/product/${product.id}`}
                      className="group rounded-2xl border border-gray-100 overflow-hidden hover:shadow-md transition-shadow"
                    >
                      <div className="h-28 bg-gray-50 overflow-hidden">
                        {product.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={product.image}
                            alt={product.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <span className="w-full h-full flex items-center justify-center text-gray-300">
                            <span aria-hidden="true" className="material-icons">
                              image
                            </span>
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="text-xs font-semibold text-gray-800 truncate">
                          {product.name}
                        </p>
                        <p className="text-xs font-bold text-orange-600 mt-0.5">
                          {product.price.toLocaleString("fr-FR")}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* ── RECOMMANDATIONS (section Commande) ── */}
            <div className="bg-white rounded-2xl border border-gray-100 p-6">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span aria-hidden="true" className="material-icons text-orange-500">
                  shopping_bag
                </span>
                Recommandations pour vous
              </h2>
              <ProfileProductGrid
                products={recommendations}
                emptyLabel="Aucune recommandation pour le moment : consultez quelques produits et elles apparaîtront ici."
              />
            </div>
          </div>
        )}

        {tab === "paramètres" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-6">Paramètres du compte</h2>
            <a href="/trust" className="text-sm font-semibold text-orange-700 hover:underline">Centre de confiance et de sécurité</a>
            <div className="grid gap-4">
              {/* ── Apparition dans les lives (déplacé ici : c'est un réglage) ── */}
              {user ? (
                <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-gray-50">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="material-icons text-gray-500">visibility</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-gray-800">Apparaître dans les lives</div>
                      <div className="text-xs text-gray-500">
                        Nom et photo visibles dans les avatars récents et les messages d&apos;arrivée.
                      </div>
                      {liveVisibilityError ? (
                        <p className="mt-1 text-xs font-semibold text-red-600">{liveVisibilityError}</p>
                      ) : null}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={showInLive}
                    disabled={liveVisibilityBusy}
                    onChange={(event) => void toggleShowInLive(event.target.checked)}
                    aria-label="Apparaître dans les avatars et messages d'arrivée du live"
                    className="h-5 w-5 shrink-0 accent-orange-500"
                  />
                </div>
              ) : null}
              {/* ── Devise d'affichage (le FCFA reste la devise de référence) ── */}
              <div className="p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3 mb-3">
                  <span className="material-icons text-gray-500">payments</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">
                      Devise d&apos;affichage
                    </div>
                    <div className="text-xs text-gray-500">
                      Les prix sont enregistrés en FCFA : cette devise ne change que
                      l&apos;affichage sur votre compte.
                    </div>
                  </div>
                </div>
                <SearchSelect
                  label="Devise"
                  value={currency}
                  options={CURRENCY_OPTIONS}
                  onChange={handleCurrencyChange}
                  searchPlaceholder="Rechercher une devise (XOF, euro, dollar…)"
                  hint={
                    user
                      ? "Enregistrée sur votre compte : elle s'applique aussi dans l'application mobile."
                      : "Connectez-vous pour l'enregistrer sur votre compte ; elle reste appliquée sur cet appareil."
                  }
                />
              </div>
              <div className="flex items-center justify-between p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3">
                  <span className="material-icons text-gray-500">notifications</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">Alertes de commande</div>
                    <div className="text-xs text-gray-500">
                      Recevez une alerte lorsque votre commande part en livraison.
                    </div>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={orderAlerts}
                    onChange={(e) => setOrderAlerts(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-checked:bg-orange-500 rounded-full transition-colors peer-checked:after:translate-x-5 after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:w-5 after:h-5 after:transition-transform" />
                </label>
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3">
                  <span className="material-icons text-gray-500">local_offer</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">Promotions par email</div>
                    <div className="text-xs text-gray-500">
                      Recevez les meilleures offres et remises.
                    </div>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promoEmails}
                    onChange={(e) => setPromoEmails(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-checked:bg-orange-500 rounded-full transition-colors peer-checked:after:translate-x-5 after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:w-5 after:h-5 after:transition-transform" />
                </label>
              </div>

              {/* NOTIFICATIONS : catégories réglables par l'utilisateur (P3). */}
              <div className="p-4 rounded-xl bg-gray-50">
                <NotificationPreferencesPanel />
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-gray-50">
                <div className="flex items-center gap-3">
                  <span className="material-icons text-gray-500">language</span>
                  <div>
                    <div className="font-semibold text-sm text-gray-800">Langue</div>
                    <div className="text-xs text-gray-500">Interface en Français ou Anglais.</div>
                  </div>
                </div>
                <select
                  value={language}
                  onChange={(e) => setCardLanguage(e.target.value)}
                  className="text-sm border border-gray-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
                >
                  <option value="fr">Français</option>
                  <option value="en">English</option>
                </select>
              </div>

              {/* Les raccourcis « portefeuille / adresses / sécurité » ont été
                  retirés : ils faisaient doublon avec la navigation de gauche
                  (et « Sécurité du compte » renvoyait vers cette même page).
                  Ne restent ici que les actions propres au compte. */}
              <p className="text-xs text-gray-400">
                Le portefeuille, les adresses et les livraisons se trouvent dans la
                navigation, à gauche.
              </p>

              <button className="flex items-center gap-3 p-4 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-colors text-left">
                <span className="material-icons">delete_forever</span>
                <div>
                  <p className="font-semibold text-sm">Supprimer mon compte</p>
                  <p className="text-xs text-red-400">Cette action est irréversible.</p>
                </div>
              </button>
            </div>
          </div>
        )}

      </div>
    </MainLayout>
  );
}
