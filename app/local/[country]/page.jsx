"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";

import MainLayout from "../../components/layout/MainLayout";
import ProductCard from "../../components/marketplace/ProductCard";
import SkeletonCard from "../../components/marketplace/SkeletonCard";
import { useCart } from "../../lib/CartContext";
import { useMarketplaceCatalog } from "../../lib/products/useMarketplaceCatalog";

/**
 * IBXpress – PRODUITS LOCAUX D'UN PAYS (web).
 *
 * Ouverte par un drapeau de la page Internationale (`/local/TG`, `/local/BJ`…).
 * Affiche les produits réellement publiés par les vendeurs de CE pays
 * (`seller_profiles.country`) : aucune donnée n'est inventée.
 */

const COUNTRY_LABELS = {
  TG: "Togo",
  BJ: "Bénin",
  BF: "Burkina Faso",
  CI: "Côte d'Ivoire",
  SN: "Sénégal",
  ML: "Mali",
  NE: "Niger",
  GH: "Ghana",
  NG: "Nigeria",
  CM: "Cameroun",
  FR: "France",
  BE: "Belgique",
  US: "États-Unis",
  CA: "Canada",
  CN: "Chine",
  TR: "Turquie",
  AE: "Émirats arabes unis",
  IN: "Inde",
  MA: "Maroc",
  DZ: "Algérie",
};

const countryLabel = (code) => COUNTRY_LABELS[code] || code;

/** Drapeau à partir du code ISO-2 (aucune image à maintenir). */
const flagOf = (code) => {
  const value = String(code ?? "").toUpperCase();
  if (value.length !== 2) return "🌍";
  return String.fromCodePoint(...[...value].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
};

export default function LocalCountryPage() {
  /* `useParams` : même approche que les autres pages du site (`/category/[name]`). */
  const params = useParams();
  const code = String(params?.country ?? "").toUpperCase();

  const catalog = useMarketplaceCatalog();
  const cart = useCart();
  const [addedId, setAddedId] = useState(null);

  const countryBySeller = useMemo(() => {
    const map = new Map();
    for (const seller of catalog.sellers || []) {
      map.set(String(seller.id), String(seller.country || "").toUpperCase());
    }
    return map;
  }, [catalog.sellers]);

  const products = useMemo(
    () =>
      (catalog.products || []).filter(
        (product) => countryBySeller.get(String(product.sellerId)) === code,
      ),
    [catalog.products, countryBySeller, code],
  );

  const addToCart = (product) => {
    cart?.addItem?.(
      {
        id: product.id,
        title: product.name,
        image: product.image,
        price: product.price,
        currency: "XOF",
        category: product.category || "Général",
      },
      1,
    );
    setAddedId(product.id);
    setTimeout(() => setAddedId(null), 1600);
  };

  return (
    <MainLayout>
      <div className="min-h-screen bg-white">
        <div className="bg-gradient-to-b from-[#F7C7C7] via-[#FBDDDD] to-white">
          <div className="mx-auto max-w-7xl px-4 py-6">
            <Link
              href="/international"
              className="inline-flex items-center gap-1 text-[12px] font-bold text-gray-600 hover:text-orange-600"
            >
              <span className="material-icons text-[16px]" aria-hidden="true">
                arrow_back
              </span>
              Produits internationaux
            </Link>
            <div className="mt-3 flex items-center gap-3">
              <span className="text-4xl" aria-hidden="true">
                {flagOf(code)}
              </span>
              <div>
                <h1 className="text-xl font-extrabold text-gray-900">
                  Produits locaux — {countryLabel(code)}
                </h1>
                <p className="text-[12px] text-gray-500">
                  Publiés par les vendeurs de ce pays
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-7xl px-4 py-5">
          <p className="mb-3 text-[12px] font-semibold text-gray-500">
            {catalog.loading ? "Chargement…" : `${products.length} produit(s)`}
          </p>

          {catalog.loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, index) => (
                <SkeletonCard key={index} />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20">
              <span className="material-icons text-5xl text-gray-300" aria-hidden="true">
                public_off
              </span>
              <h2 className="text-lg font-bold text-gray-700">
                Aucun vendeur de {countryLabel(code)} n&apos;a encore publié de produit
              </h2>
              <Link
                href="/international"
                className="rounded-xl bg-orange-500 px-5 py-2 text-sm font-bold text-white hover:bg-orange-600"
              >
                Voir les produits internationaux
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onAddToCart={addToCart}
                  addedId={addedId}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </MainLayout>
  );
}
