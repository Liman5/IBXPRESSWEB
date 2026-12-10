/**
 * IBXpress – BOUTIQUE : fiche publique (résumé « infos boutique »).
 *
 * GET /api/shops/{sellerId}
 *   → identité, ancienneté, vérification, note, ventes, produits les plus
 *     vendus, abonnés, contact. Alimenté par la base : aucun chiffre inventé.
 *
 * Utilisée par le chat (bouton « Infos boutique ») pour que l'acheteur sache à
 * qui il parle : depuis quand la boutique existe, sa note, ce qu'elle vend le
 * plus, comment la joindre.
 *
 * Accès : tout compte connecté (les données sont publiques côté marketplace),
 * mais aucune information privée (pas d'e-mail personnel, pas d'adresse exacte).
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { isPublicProduct, sellerIsPublic } from "../../../lib/products/visibility";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const TOP_PRODUCTS = 5;

interface RouteContext {
  params: Promise<{ sellerId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireUser(request);
    const { sellerId } = await context.params;
    if (!UUID_RE.test(sellerId)) return jsonError(400, "Boutique inconnue.");

    const supabase = createServiceClient();

    const { data: seller, error } = await supabase
      .from("seller_profiles")
      .select(
        "id, user_id, shop_name, description, logo_url, banner_url, contact_phone, application_country, application_status, is_verified, is_banned, created_at",
      )
      .eq("id", sellerId)
      .maybeSingle();

    if (error) throw new Error(`Boutique illisible : ${error.message}`);
    if (!seller) return jsonError(404, "Cette boutique n'existe plus.");

    const row = seller as Record<string, unknown>;

    /*
     * BOUTIQUE NON PUBLIQUE : vendeur refusé, suspendu ou banni. Elle disparaît
     * des espaces publics (même règle que le catalogue : `lib/products/visibility.js`).
     */
    if (
      !sellerIsPublic({
        applicationStatus: (row.application_status as string | null) ?? null,
        isBanned: row.is_banned === true,
      })
    ) {
      return jsonError(404, "Cette boutique n'est plus disponible.");
    }
    const userId = typeof row.user_id === "string" ? row.user_id : null;

    /*
     * PHOTOS DU LIEU : elles vivent dans la VITRINE (`seller_shop_settings`,
     * colonne `shop_photos`), pas dans `seller_profiles`.
     *
     * Requête SÉPARÉE et tolérante : une vitrine absente (ou une colonne
     * optionnelle manquante) ne doit JAMAIS faire échouer la fiche — c'est
     * exactement ce qui provoquait « erreur » au clic sur le bouton boutique.
     */
    const settingsRes = await supabase
      .from("seller_shop_settings")
      .select("banner_url, shop_photos")
      .eq("seller_id", sellerId)
      .maybeSingle();

    const settings = (settingsRes.error ? null : settingsRes.data) as Record<string, unknown> | null;

    /* Photo : logo de la boutique, sinon photo du compte (jamais un avatar vide). */
    const account = userId
      ? await supabase.from("profiles").select("avatar_url, full_name").eq("id", userId).maybeSingle()
      : { data: null };

    const [productsRes, followersRes, zonesRes, deliverySettingsRes] = await Promise.all([
      supabase
        .from("products")
        .select("id, name, price, image_url, images, rating, sold, stock, category, is_active")
        .eq("seller_id", sellerId)
        .eq("is_active", true)
        .limit(200),
      supabase.from("seller_follows").select("user_id", { count: "exact", head: true }).eq("seller_id", sellerId),
      /*
       * COUVERTURE DE LIVRAISON (chantier panier) : les zones réellement
       * configurées par le vendeur. Requête TOLÉRANTE : si la table ou une
       * colonne manque, la fiche boutique continue de fonctionner.
       */
      supabase
        .from("delivery_zones")
        .select("country_code, coverage_level, is_active")
        .eq("seller_id", sellerId),
      supabase
        .from("delivery_settings")
        .select("supports_local, supports_national, supports_international, country_code")
        .eq("seller_id", sellerId)
        .maybeSingle(),
    ]);

    const rawProducts = (productsRes.data ?? []) as Array<Record<string, unknown>>;

    /*
     * RÈGLE DE VISIBILITÉ PUBLIQUE (identique au catalogue) : produits sans image
     * ou en rupture de stock exclus de la fiche boutique, ainsi que du compteur
     * de produits et des ventes affichés.
     */
    const variantRows =
      rawProducts.length > 0
        ? (
            await supabase
              .from("product_variants")
              .select("product_id, stock, is_active")
              .in(
                "product_id",
                rawProducts.map((item) => String(item.id)),
              )
          ).data ?? []
        : [];

    const variantsByProduct = new Map<string, Array<{ stock: number; isActive: boolean }>>();
    for (const variant of variantRows as Array<Record<string, unknown>>) {
      const key = String(variant.product_id);
      const list = variantsByProduct.get(key) ?? [];
      list.push({ stock: Number(variant.stock ?? 0), isActive: variant.is_active !== false });
      variantsByProduct.set(key, list);
    }

    const sellerView = {
      applicationStatus: (row.application_status as string | null) ?? null,
      isBanned: row.is_banned === true,
    };

    const products = rawProducts.filter((item) =>
      isPublicProduct(
        {
          ...item,
          imageUrl: (item.image_url as string | null) ?? null,
          variants: variantsByProduct.get(String(item.id)) ?? [],
        },
        sellerView,
      ),
    );

    /* Note : moyenne des produits notés (aucune note inventée si personne n'a noté). */
    const rated = products.filter((item) => Number(item.rating) > 0);
    const rating =
      rated.length > 0
        ? rated.reduce((sum, item) => sum + Number(item.rating), 0) / rated.length
        : null;

    const totalSold = products.reduce((sum, item) => sum + Math.max(0, Number(item.sold) || 0), 0);

    const topProducts = [...products]
      .sort((a, b) => Number(b.sold ?? 0) - Number(a.sold ?? 0))
      .slice(0, TOP_PRODUCTS)
      .map((item) => ({
        id: String(item.id),
        name: String(item.name ?? ""),
        price: Number(item.price ?? 0),
        imageUrl: (item.image_url as string | null) ?? null,
        rating: Number(item.rating ?? 0),
        sold: Number(item.sold ?? 0),
        stock: Number(item.stock ?? 0),
      }));

    /*
     * PAYS DESSERVIS : union des zones ACTIVES du vendeur et de son pays de
     * base. Aucun pays n'est ajouté d'office : un vendeur sans zone ne livre
     * nulle part, et le panier doit le dire clairement.
     */
    const zoneRows = zonesRes.error ? [] : ((zonesRes.data ?? []) as Array<Record<string, unknown>>);
    const deliverySettings = (deliverySettingsRes.error ? null : deliverySettingsRes.data) as Record<
      string,
      unknown
    > | null;

    const served = new Set<string>();
    for (const zone of zoneRows) {
      if (zone.is_active === false) continue;
      const code = String(zone.country_code ?? "").trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code)) served.add(code);
    }
    const baseCountry = String(deliverySettings?.country_code ?? row.application_country ?? "")
      .trim()
      .toUpperCase();
    if (/^[A-Z]{2}$/.test(baseCountry)) served.add(baseCountry);
    const deliveryCountries = [...served].sort();

    return jsonOk({
      shop: {
        id: String(row.id),
        name: String(row.shop_name ?? "Boutique"),
        description: (row.description as string | null) ?? null,
        logoUrl:
          (row.logo_url as string | null) ??
          ((account.data as { avatar_url?: string | null } | null)?.avatar_url ?? null),
        bannerUrl:
          (row.banner_url as string | null) ?? ((settings?.banner_url as string | null) ?? null),
        /* Photos réelles du lieu, publiées par la boutique (jamais inventées). */
        photos: Array.isArray(settings?.shop_photos)
          ? (settings?.shop_photos as unknown[]).filter((url): url is string => typeof url === "string").slice(0, 8)
          : [],
        contactPhone: (row.contact_phone as string | null) ?? null,
        country: (row.application_country as string | null) ?? null,
        verified: row.is_verified === true && row.application_status === "approved",
        banned: row.is_banned === true,
        createdAt: (row.created_at as string | null) ?? null,
        rating: rating === null ? null : Math.round(rating * 10) / 10,
        ratingCount: rated.length,
        productCount: products.length,
        totalSold,
        followers: Number(followersRes.count ?? 0),
      },
      /*
       * COUVERTURE DE LIVRAISON exposée aux deux plateformes : le panier s'en
       * sert pour avertir AVANT le paiement, vendeur par vendeur.
       */
      delivery: {
        countries: deliveryCountries,
        configured: deliveryCountries.length > 0,
        supportsLocal: deliverySettings?.supports_local === true,
        supportsNational: deliverySettings?.supports_national === true,
        supportsInternational: deliverySettings?.supports_international === true,
      },
      topProducts,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
