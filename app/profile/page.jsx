"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../lib/AuthContext";
import MainLayout from "../components/layout/MainLayout";
import AvatarUploader from "../components/storage/AvatarUploader";
import { fetchMyAvatar } from "../lib/storage/clientProfile";
import { getAccessToken } from "../lib/delivery/clientApi";
import { supabase } from "../lib/supabaseClient";
import { accountTypeLabel } from "../lib/accountType";
import SearchSelect from "../components/delivery/SearchSelect";
import NotificationPreferencesPanel from "../components/notifications/NotificationPreferencesPanel";
import { CURRENCY_OPTIONS } from "../lib/currency";
import { useDisplayCurrency } from "../lib/useDisplayCurrency";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";

const TABS = ["profil", "commandes", "paramètres"];

export default function ProfilePage() {
  const { user, logout, saveProfile } = useAuth() || {};
  const [tab, setTab] = useState("profil");
  const [displayName, setDisplayName] = useState(user?.displayName || "");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [sellerProfile, setSellerProfile] = useState(null);
  const [language, setLanguage] = useState("fr");
  const [orderAlerts, setOrderAlerts] = useState(true);
  const [promoEmails, setPromoEmails] = useState(false);
  /** Photo de profil enregistrée dans `profiles.avatar_url` (bucket R2 public). */
  const [avatarUrl, setAvatarUrl] = useState("");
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

  const initials = user ? (user.displayName || user.email || "U").slice(0, 2).toUpperCase() : "?";

  useEffect(() => {
    setDisplayName(user?.displayName || "");
  }, [user?.displayName]);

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
      await saveProfile({
        full_name: displayName.trim(),
        displayName: displayName.trim(),
        preferred_currency: next,
      });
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

  const handleSaveProfile = async () => {
    if (!user || !saveProfile) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      await saveProfile({
        full_name: displayName.trim(),
        displayName: displayName.trim(),
        preferred_currency: currency,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err.message || "Impossible d'enregistrer le nom du profil.");
    } finally {
      setSaving(false);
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

        <div className="bg-gradient-to-r from-orange-500 to-amber-500 rounded-3xl p-8 text-white mb-6 flex flex-col sm:flex-row items-center gap-6">
          {/* Photo de profil : téléversement direct vers Cloudflare R2 */}
          <AvatarUploader
            url={avatarUrl || user?.photoURL || ""}
            initials={initials}
            name={user?.displayName}
            onUploaded={(next) => setAvatarUrl(next || "")}
            onRefresh={async () => {
              const result = await fetchMyAvatar();
              if (result.avatarUrl) setAvatarUrl(result.avatarUrl);
              return result.avatarUrl ?? "";
            }}
          />
          <div className="text-center sm:text-left flex-1">
            <h1 className="text-2xl font-extrabold">
              {user?.displayName || (user ? "Utilisateur" : "Visiteur")}
            </h1>
            <p className="text-orange-100">{user?.email || "Non connecté"}</p>
            <div className="flex flex-wrap gap-2 mt-3 justify-center sm:justify-start">
              <span className="bg-white/20 text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1">
                <span className="material-icons text-sm" aria-hidden="true">
                  badge
                </span>
                {user ? accountLabel : "Invité"}
              </span>
              <span className="bg-white/20 text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1">
                <span className="material-icons text-sm" aria-hidden="true">
                  local_shipping
                </span>
                Livraison rapide
              </span>
            </div>
          </div>
          {user && (
            <button
              onClick={() => logout?.()}
              className="shrink-0 px-5 py-2.5 bg-white/20 hover:bg-white/30 rounded-full text-sm font-bold transition-colors flex items-center gap-2"
            >
              <span className="material-icons text-base" aria-hidden="true">
                logout
              </span>
              Déconnexion
            </button>
          )}
        </div>

        {user ? (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-gray-100 bg-white p-4">
            <span className="material-icons text-orange-500" aria-hidden="true">
              visibility
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-gray-900">Apparaître dans les lives</p>
              <p className="text-xs text-gray-500">
                Votre nom et votre photo peuvent s&apos;afficher dans les avatars récents et les
                messages d&apos;arrivée. Le compteur de spectateurs reste exact.
              </p>
              {liveVisibilityError ? (
                <p className="mt-1 text-xs font-semibold text-red-600">{liveVisibilityError}</p>
              ) : null}
            </div>
            <input
              type="checkbox"
              checked={showInLive}
              disabled={liveVisibilityBusy}
              onChange={(event) => void toggleShowInLive(event.target.checked)}
              aria-label="Apparaître dans les avatars et messages d'arrivée du live"
              className="mt-1 h-5 w-5 shrink-0 accent-orange-500"
            />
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
              {t}
            </button>
          ))}
        </div>

        {tab === "profil" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-6">Détails du compte</h2>
            {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">
                  Nom affiché
                </label>
                <input
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setSaved(false);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">Email</label>
                <input
                  value={user?.email || ""}
                  readOnly
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-gray-500 text-sm cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">
                  Type de compte
                </label>
                <div className="px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-sm text-gray-700">
                  {accountLabel}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-1.5">
                  Adresse de livraison
                </label>
                <div className="px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50 text-sm text-gray-500">
                  Gérez vos adresses dans la section adresses.
                </div>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row items-center gap-3 mt-6">
              <button
                onClick={handleSaveProfile}
                disabled={saving || !user}
                className="px-6 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors"
              >
                {saving ? "Enregistrement.." : "Enregistrer"}
              </button>
              {saved && (
                <span className="flex items-center gap-2 text-green-600 text-sm font-medium">
                  <span className="material-icons text-base">check_circle</span>
                  Modifications enregistrées
                </span>
              )}
            </div>
            {sellerProfile?.application_status === "approved" && !sellerProfile.is_banned && (
              <Link
                href="/seller-dashboard"
                className="mt-5 flex items-center justify-center gap-2 w-full sm:w-fit px-6 py-2.5 bg-green-500 text-white font-bold rounded-xl hover:bg-green-600 transition-colors"
              >
                <span className="material-icons text-base" aria-hidden="true">
                  storefront
                </span>
                Accéder à mon espace vendeur
              </Link>
            )}
            {sellerProfile?.application_status === "pending" && (
              <p className="mt-5 text-sm text-orange-600">
                Votre candidature vendeur est en cours d&apos;examen.
              </p>
            )}
            {sellerProfile?.is_banned && (
              <p className="mt-5 text-sm text-red-600">
                Votre statut vendeur a été suspendu par l&apos;administration.
              </p>
            )}
          </div>
        )}

        {tab === "commandes" && (
          <div className="flex flex-col gap-6">
            <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center py-10">
              <span className="material-icons text-4xl text-gray-300 mb-3 block" aria-hidden="true">
                receipt_long
              </span>
              <h3 className="font-bold text-gray-700 mb-2">Suivez vos commandes</h3>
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
          </div>
        )}

        {tab === "paramètres" && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6">
            <h2 className="font-bold text-gray-900 mb-6">Paramètres du compte</h2>
            <div className="grid gap-4">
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
                      Recevez une alerte lorsque votre commande est expédiée.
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
                  onChange={(e) => setLanguage(e.target.value)}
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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          {[
            { href: "/wallet", icon: "account_balance_wallet", label: "Portefeuille" },
            { href: "/my-orders", icon: "receipt_long", label: "Commandes" },
            { href: "/addresses", icon: "location_on", label: "Adresses" },
            { href: "/cart", icon: "shopping_cart", label: "Panier" },
            { href: "/seller-space", icon: "storefront", label: "Vendre" },
            { href: "/promotion", icon: "campaign", label: "Promouvoir" },
            { href: "/driver-dashboard", icon: "delivery_dining", label: "Espace livreur" },
            { href: "/notifications", icon: "notifications", label: "Notifications" },
          ].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex flex-col items-center gap-2 p-4 bg-white rounded-2xl border border-gray-100 hover:border-orange-200 hover:shadow-md transition-all group"
            >
              <span
                className="material-icons text-2xl text-gray-400 group-hover:text-orange-500 transition-colors"
                aria-hidden="true"
              >
                {link.icon}
              </span>
              <span className="text-xs font-semibold text-gray-600">{link.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </MainLayout>
  );
}
