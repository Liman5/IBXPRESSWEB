"use client";

/**
 * IBXpress – « Mes détails » (`/profile/details`).
 *
 * Page de CONSULTATION du compte, ouverte depuis la carte d'identité de la page
 * Profil. Elle remplace l'ancienne carte « Détails du compte » qui occupait
 * toute la hauteur de la page : mêmes informations, beaucoup moins de place, et
 * la modification du nom se fait à la demande (« Modifier »).
 *
 * Aucune donnée inventée : le nom, l'email, le téléphone, le rôle et la
 * candidature vendeur viennent de `profiles` / `seller_profiles`, et l'accès
 * livreur de `delivery_drivers` (via la route protégée `/api/delivery/drivers/me`).
 */

import { useEffect, useState } from "react";
import Link from "next/link";

import { useAuth } from "../../lib/AuthContext";
import MainLayout from "../../components/layout/MainLayout";
import AvatarUploader from "../../components/storage/AvatarUploader";
import { fetchMyAvatar } from "../../lib/storage/clientProfile";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { supabase } from "../../lib/supabaseClient";
import { updateOwnProfile } from "../../lib/supabaseAuth";
import { accountTypeLabel } from "../../lib/accountType";

/** Ligne « libellé / valeur » en lecture seule. */
function InfoRow({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</dt>
      <dd className="mt-0.5 break-words text-[13px] font-semibold text-gray-900">
        {value || "non renseigné"}
      </dd>
    </div>
  );
}

export default function ProfileDetailsPage() {
  const { user, logout, saveProfile } = useAuth() || {};
  const [avatarUrl, setAvatarUrl] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [accountRole, setAccountRole] = useState(null);
  const [phone, setPhone] = useState("");
  /** Saisie du téléphone en cours d'édition (enregistrée avec le nom). */
  const [phoneDraft, setPhoneDraft] = useState("");
  const [sellerProfile, setSellerProfile] = useState(null);
  const [isDriver, setIsDriver] = useState(false);

  const initials = user ? (user.displayName || user.email || "U").slice(0, 2).toUpperCase() : "?";

  // Le nom suit le profil restauré, sans écraser une saisie en cours.
  useEffect(() => {
    setDisplayName(user?.displayName || "");
  }, [user?.displayName]);

  // Photo enregistrée côté serveur (source de vérité).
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

  // Rôle, téléphone et candidature vendeur.
  useEffect(() => {
    if (!supabase || !user?.uid) return;
    let active = true;

    supabase
      .from("profiles")
      .select("role, phone")
      .eq("id", user.uid)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        setAccountRole(typeof data?.role === "string" ? data.role : null);
        const nextPhone = typeof data?.phone === "string" ? data.phone : "";
        setPhone(nextPhone);
        setPhoneDraft(nextPhone);
      });

    supabase
      .from("seller_profiles")
      .select("application_status, is_banned, shop_name")
      .eq("user_id", user.uid)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setSellerProfile(data || null);
      });

    return () => {
      active = false;
    };
  }, [user?.uid]);

  // Espace livreur : seule une fiche livreur existante renvoie 200.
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
        /* silencieux : sans réponse, le badge livreur reste masqué */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  const sellerApproved =
    sellerProfile?.application_status === "approved" && sellerProfile?.is_banned !== true;

  const accountLabel = accountTypeLabel({ role: accountRole, sellerApproved });

  /**
   * Enregistre le nom ET le téléphone.
   *
   * Le nom passe par `saveProfile` (métadonnées du compte + `profiles.full_name`) ;
   * le téléphone est écrit dans `profiles.phone` par `updateOwnProfile`, la fonction
   * prévue pour cela (RLS `profiles_update_own`). L'e-mail n'est jamais modifiable ici.
   */
  async function handleSaveName() {
    if (!user || !saveProfile) return;
    const name = displayName.trim();
    const nextPhone = phoneDraft.trim();
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      await saveProfile({ full_name: name, displayName: name });
      if (nextPhone !== phone) {
        await updateOwnProfile({ fullName: name, phone: nextPhone });
        setPhone(nextPhone);
      }
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err.message || "Impossible d'enregistrer vos informations.");
    } finally {
      setSaving(false);
    }
  }


  return (
    <MainLayout>
      <div className="mx-auto max-w-3xl px-4 py-6">
        <Link
          href="/profile"
          className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-orange-600"
        >
          <span className="material-icons text-base" aria-hidden="true">
            chevron_left
          </span>
          Mon compte
        </Link>

        <div className="rounded-2xl border border-gray-100 bg-white p-4">
          {/* Identité : photo modifiable + nom + email, sur une seule bande. */}
          <div className="flex items-center gap-4">
            <AvatarUploader
              url={avatarUrl || user?.photoURL || ""}
              initials={initials}
              name={user?.displayName}
              size={64}
              onUploaded={(next) => setAvatarUrl(next || "")}
              onRefresh={async () => {
                const result = await fetchMyAvatar();
                if (result.avatarUrl) setAvatarUrl(result.avatarUrl);
                return result.avatarUrl ?? "";
              }}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-extrabold text-gray-900">
                {user?.displayName || (user ? "Utilisateur" : "Visiteur")}
              </p>
              <p className="truncate text-xs text-gray-500">{user?.email || "Non connecté"}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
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
                    Livreur IBXpress
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {error ? <p className="mt-3 text-xs font-semibold text-red-600">{error}</p> : null}

          {/* Consultation : tout est en lecture seule, sauf le nom sur demande. */}
          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-gray-100 pt-4 sm:grid-cols-2">
            <InfoRow label="Nom affiché" value={user?.displayName} />
            <InfoRow label="Email" value={user?.email} />
            <InfoRow label="Téléphone" value={phone} />
            <InfoRow label="Type de compte" value={user ? accountLabel : "Invité"} />
          </dl>

          {editing ? (
            <div className="mt-4 rounded-xl bg-gray-50 p-3">
              <label className="block text-[11px] font-bold uppercase tracking-wide text-gray-400">
                Nom affiché
              </label>
              <input
                value={displayName}
                onChange={(event) => {
                  setDisplayName(event.target.value);
                  setSaved(false);
                }}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <label className="mt-3 block text-[11px] font-bold uppercase tracking-wide text-gray-400">
                Téléphone
              </label>
              <input
                value={phoneDraft}
                onChange={(event) => {
                  setPhoneDraft(event.target.value);
                  setSaved(false);
                }}
                inputMode="tel"
                placeholder="Ex. +228 90 00 00 00"
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <p className="mt-1 text-[11px] text-gray-400">
                L&apos;e-mail ne peut pas être modifié depuis cette page.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveName()}
                  disabled={saving || displayName.trim().length < 2}
                  className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
                >
                  {saving ? "Enregistrement…" : "Enregistrer"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDisplayName(user?.displayName || "");
                    setPhoneDraft(phone);
                  }}
                  className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-gray-600"
                >
                  Annuler
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={!user}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold text-gray-700 transition-colors hover:border-orange-200 hover:text-orange-600 disabled:opacity-50"
            >
              <span className="material-icons" style={{ fontSize: "15px" }} aria-hidden="true">
                edit
              </span>
              Modifier mes informations
            </button>
          )}

          {saved ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-green-600">
              <span className="material-icons" style={{ fontSize: "15px" }} aria-hidden="true">
                check_circle
              </span>
              Modifications enregistrées
            </p>
          ) : null}

          {sellerProfile?.application_status === "pending" ? (
            <p className="mt-3 text-xs font-semibold text-orange-600">
              Votre candidature vendeur est en cours d&apos;examen.
            </p>
          ) : null}
          {sellerProfile?.is_banned ? (
            <p className="mt-3 text-xs font-semibold text-red-600">
              Votre statut vendeur a été suspendu par l&apos;administration.
            </p>
          ) : null}

          {/* Raccourcis propres au profil : adresses et déconnexion. */}
          <div className="mt-4 flex flex-col gap-2 border-t border-gray-100 pt-4 sm:flex-row">
            <Link
              href="/addresses"
              className="inline-flex flex-1 items-center gap-2 rounded-xl bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-700 transition-colors hover:bg-orange-100"
            >
              <span className="material-icons" style={{ fontSize: "16px" }} aria-hidden="true">
                location_on
              </span>
              Gérer mes adresses de livraison
              <span className="material-icons ml-auto" style={{ fontSize: "16px" }} aria-hidden="true">
                chevron_right
              </span>
            </Link>
            {user ? (
              <button
                type="button"
                onClick={() => logout?.()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-600 transition-colors hover:bg-red-100"
              >
                <span className="material-icons" style={{ fontSize: "16px" }} aria-hidden="true">
                  logout
                </span>
                Déconnexion
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </MainLayout>
  );
}

