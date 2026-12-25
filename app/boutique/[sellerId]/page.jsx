"use client";

/**
 * IBXpress – BOUTIQUE (page publique web).
 *
 * Même source que le mobile : `GET /api/shops/{sellerId}`. Elle répond aux
 * questions légitimes d'un acheteur avant d'acheter — depuis quand la boutique
 * existe, est-elle vérifiée, sa note, ses ventes, ce qu'elle vend le plus,
 * comment la joindre.
 *
 * Aucun chiffre inventé : une note absente reste absente, et une erreur est
 * affichée telle quelle.
 */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";

import MainLayout from "../../components/layout/MainLayout";
import ChatAvatar from "../../components/chat/ChatAvatar";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";

function yearsLabel(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const months = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
  if (months < 12) return "< 1 an";
  const years = Math.floor(months / 12);
  return `${years} an${years > 1 ? "s" : ""}`;
}

export default function ShopPage() {
  const params = useParams();
  const sellerId = typeof params?.sellerId === "string" ? params.sellerId : null;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!sellerId) return;
    setLoading(true);
    const result = await deliveryApiFetch(`/api/shops/${sellerId}`);
    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Boutique indisponible.");
      return;
    }
    setError("");
    setData(result.data);
  }, [sellerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const shop = data?.shop ?? null;

  return (
    <MainLayout>
      <div className="mx-auto max-w-3xl px-4 py-8">
        {loading && <p className="text-sm text-gray-500">Chargement de la boutique…</p>}

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        {shop && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-5">
              <ChatAvatar url={shop.logoUrl} name={shop.name} kind="shop" size={64} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-xl font-extrabold text-gray-900">{shop.name}</h1>
                  {shop.verified && (
                    <span className="material-icons text-base text-blue-500" aria-hidden="true">
                      verified
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  {[
                    shop.rating !== null
                      ? `★ ${shop.rating.toFixed(1)} (${shop.ratingCount} avis)`
                      : "Pas encore notée",
                    `${shop.totalSold} vente${shop.totalSold > 1 ? "s" : ""}`,
                    shop.country ?? null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Produits", value: shop.productCount },
                { label: "Abonnés", value: shop.followers },
                { label: "Ancienneté", value: yearsLabel(shop.createdAt) },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border border-gray-100 bg-white p-4 text-center">
                  <p className="text-lg font-extrabold text-gray-900">{item.value}</p>
                  <p className="text-[11px] text-gray-500">{item.label}</p>
                </div>
              ))}
            </div>

            {shop.verified && (
              <p className="rounded-xl bg-green-50 px-3 py-2 text-xs text-green-700">
                Boutique vérifiée par IBXpress · paiement protégé jusqu&apos;à la réception.
              </p>
            )}

            <a href={"/coupons?shop="+sellerId} className="block font-bold text-orange-800 rounded-xl p-3 bg-orange-50">Coupons de la boutique →</a>
            {shop.description ? (
              <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-700">
                {shop.description}
              </p>
            ) : null}

            {/* Photos réelles du lieu, publiées par la boutique. */}
            {(shop.bannerUrl || shop.photos.length > 0) && (
              <div className="rounded-2xl border border-gray-100 bg-white p-4">
                <h2 className="mb-3 text-sm font-bold text-gray-900">La boutique</h2>
                <div className="flex gap-2 overflow-x-auto">
                  {[shop.bannerUrl, ...shop.photos]
                    .filter(Boolean)
                    .map((url) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={url}
                        src={url}
                        alt=""
                        loading="lazy"
                        className="h-24 w-32 shrink-0 rounded-xl object-cover bg-gray-100"
                      />
                    ))}
                </div>
              </div>
            )}

            {data.topProducts.length > 0 && (
              <div className="rounded-2xl border border-gray-100 bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-gray-900">Les plus vendus</h2>
                <ul className="divide-y divide-gray-50">
                  {data.topProducts.map((product) => (
                    <li key={product.id} className="flex items-center gap-3 py-2">
                      {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl}
                          alt=""
                          loading="lazy"
                          className="h-12 w-12 shrink-0 rounded-lg object-cover bg-gray-100"
                        />
                      ) : (
                        <span className="h-12 w-12 shrink-0 rounded-lg bg-gray-100" />
                      )}
                      <Link
                        href={`/product/${product.id}`}
                        className="min-w-0 flex-1 truncate text-sm text-gray-800 hover:text-orange-600"
                      >
                        {product.name}
                      </Link>
                      <span className="shrink-0 text-[11px] text-gray-500">
                        {product.price.toLocaleString("fr-FR")} FCFA · {product.sold} vendu
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {shop.contactPhone && (
              <a
                href={`tel:${shop.contactPhone}`}
                className="flex items-center gap-2 rounded-2xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm font-bold text-orange-700"
              >
                <span className="material-icons text-base" aria-hidden="true">
                  call
                </span>
                {shop.contactPhone}
              </a>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
