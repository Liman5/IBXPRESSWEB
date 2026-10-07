"use client";

/**
 * IBXpress – Profil : lecture de la photo de profil (client).
 *
 * POINT IMPORTANT : `GET /api/profile/avatar` exige un jeton d'authentification
 * (`Authorization: Bearer …`). Un appel `fetch` sans ce jeton reçoit 401 : la photo
 * disparaissait donc après rechargement alors qu'elle était bien stockée et que son
 * URL publique fonctionnait. Le jeton est désormais toujours transmis.
 *
 * Repli : si l'API est injoignable, la valeur est lue directement dans
 * `profiles.avatar_url` (le propriétaire y a accès via la politique RLS).
 */

import { getFreshAccessToken } from "../auth/accessToken";
import { supabase } from "../supabaseClient";

async function accessToken() {
  if (!supabase) return null;
  // Jeton FRAIS : la photo de profil ne doit pas échouer après une veille d'onglet.
  return getFreshAccessToken();
}

export async function fetchMyAvatar() {
  const token = await accessToken();

  if (token) {
    try {
      const response = await fetch("/api/profile/avatar", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (response.ok && payload?.ok) {
        return {
          avatarUrl: payload.data?.avatarUrl ?? null,
          repaired: payload.data?.repaired === true,
          via: "api",
        };
      }
    } catch {
      // On tente la lecture directe ci-dessous.
    }
  }

  // Repli : lecture directe autorisée au propriétaire du profil.
  if (!supabase) return { avatarUrl: null, repaired: false, via: "none" };

  try {
    const { data: session } = await supabase.auth.getSession();
    const userId = session?.session?.user?.id;
    if (!userId) return { avatarUrl: null, repaired: false, via: "none" };

    const { data } = await supabase
      .from("profiles")
      .select("avatar_url")
      .eq("id", userId)
      .maybeSingle();

    return {
      avatarUrl: typeof data?.avatar_url === "string" ? data.avatar_url : null,
      repaired: false,
      via: "supabase",
    };
  } catch {
    return { avatarUrl: null, repaired: false, via: "none" };
  }
}
