"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import MainLayout from "../components/layout/MainLayout";
import ExplorerHeader from "../components/marketplace/ExplorerHeader";
import InternationalSceneOverlay from "../components/marketplace/InternationalSceneOverlay";
import ProductCard from "../components/marketplace/ProductCard";
import SkeletonCard from "../components/marketplace/SkeletonCard";
import { useCart } from "../lib/CartContext";
import { useMarketplaceCatalog } from "../lib/products/useMarketplaceCatalog";

/**
 * IBXpress – page PRODUITS INTERNATIONAUX (web).
 *
 * Articles dont le VENDEUR est dans un autre pays que celui de la plateforme
 * (`seller_profiles.country`, seule donnée d'origine réellement disponible).
 * En-tête DÉGRADÉ blanc → bleu → rouge.
 */

const HOME_COUNTRY = "TG";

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
  GN: "Guinée",
  DZ: "Algérie",
};

const countryLabel = (code) => COUNTRY_LABELS[code] || code;

/**
 * PAYS PROPOSÉS EN FILTRE : les 12 pays demandés sont TOUJOURS visibles, même
 * sans produit. Un appui ouvre la page dédiée « produits locaux » du pays.
 */
const LOCAL_COUNTRIES = ["TG", "BJ", "CI", "BF", "ML", "GH", "NG", "SN", "CM", "NE", "GN", "FR"];

/** Drapeau à partir du code ISO-2 (aucune image à maintenir). */
const flagOf = (code) => {
  const value = String(code ?? "").toUpperCase();
  if (value.length !== 2) return "🌍";
  return String.fromCodePoint(...[...value].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
};

export default function InternationalPage() {
  const catalog = useMarketplaceCatalog();
  const cart = useCart();
  const router = useRouter();
  const [moreCountries, setMoreCountries] = useState(false);
  const [country, setCountry] = useState("all");
  const [addedId, setAddedId] = useState(null);

  /** Pays du vendeur pour chaque produit (jointure côté client, données réelles). */
  const countryBySeller = useMemo(() => {
    const map = new Map();
    for (const seller of catalog.sellers || []) {
      map.set(String(seller.id), String(seller.country || "").toUpperCase());
    }
    return map;
  }, [catalog.sellers]);

  const abroad = useMemo(
    () =>
      (catalog.products || []).filter((product) => {
        const code = countryBySeller.get(String(product.sellerId));
        return typeof code === "string" && code.length > 0 && code !== HOME_COUNTRY;
      }),
    [catalog.products, countryBySeller],
  );

  const countries = useMemo(() => {
    const counts = new Map();
    for (const product of abroad) {
      const code = countryBySeller.get(String(product.sellerId));
      if (!code) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => ({ code, count }));
  }, [abroad, countryBySeller]);

  /** Les 12 pays demandés, complétés par ceux réellement présents dans la base. */
  const countryFilters = useMemo(() => {
    const counts = new Map(countries.map((entry) => [entry.code, entry.count]));
    const list = LOCAL_COUNTRIES.map((code) => ({ code, count: counts.get(code) || 0 }));
    for (const entry of countries) {
      if (!LOCAL_COUNTRIES.includes(entry.code)) list.push(entry);
    }
    return list;
  }, [countries]);

  const visible = useMemo(
    () =>
      country === "all"
        ? abroad
        : abroad.filter((product) => countryBySeller.get(String(product.sellerId)) === country),
    [abroad, country, countryBySeller],
  );

  /* PROMOTIONS : un prix barré réellement supérieur au prix courant. */
  const promos = useMemo(
    () => visible.filter((product) => Number(product.originalPrice ?? product.oldPrice) > Number(product.price)).slice(0, 8),
    [visible],
  );

  /* RECOMMANDATIONS : les autres articles internationaux, les plus vendus d'abord. */
  const recommendations = useMemo(
    () =>
      visible
        .filter((product) => Number(product.originalPrice ?? product.oldPrice) <= Number(product.price))
        .slice()
        .sort((a, b) => Number(b.sold ?? 0) - Number(a.sold ?? 0))
        .slice(0, 4),
    [visible],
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
      <div>
        <InternationalSceneOverlay products={catalog.products || []} />
        <ExplorerHeader
          embedded
          title="Produits internationaux"
          subtitle={`${abroad.length} article(s) de ${countries.length} pays`}
          variant="world"
          active="international"
        />
      </div>

      <div className="mx-auto max-w-7xl px-2 py-3 sm:px-4">
        {/* Les filtres par pays sont placés PLUS BAS, sous les sections :
            ils ne font pas partie de l'en-tête. */}

        {/* RECOMMANDATIONS : articles internationaux les plus vendus. */}
        {!catalog.loading && recommendations.length > 0 ? (
          <section className="mt-3">
            <h2 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold text-gray-900">
              <span className="material-icons text-[18px] text-red-500" aria-hidden="true">
                shopping_bag
              </span>
              Recommandés pour vous
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {recommendations.map((product) => (
                <ProductCard
                  key={`reco-${product.id}`}
                  product={product}
                  onAddToCart={addToCart}
                  addedId={addedId}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* PROMOTIONS : seulement les articles qui ont un vrai prix barré. */}
        {!catalog.loading && promos.length > 0 ? (
          <section className="mt-4">
            <h2 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold text-gray-900">
              <span className="material-icons text-[18px] text-red-500" aria-hidden="true">
                local_fire_department
              </span>
              Promotions
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {promos.map((product) => (
                <ProductCard
                  key={`promo-${product.id}`}
                  product={product}
                  onAddToCart={addToCart}
                  addedId={addedId}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* FILTRES PAR PAYS : sous les sections, jamais dans l'en-tête.
            Un appui ouvre la page des produits locaux du pays. */}
        <section className="mt-4">
          <h2 className="mb-2 flex items-center gap-2 text-[13px] font-extrabold text-gray-900">
            <span className="material-icons text-[18px] text-red-500" aria-hidden="true">
              flag
            </span>
            Acheter dans un pays
          </h2>
          <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              onClick={() => setCountry("all")}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-extrabold transition ${
                country === "all"
                  ? "bg-orange-500 text-white"
                  : "border border-gray-200 bg-white text-gray-600 hover:bg-orange-50"
              }`}
            >
              Tous
            </button>
            {(moreCountries ? countryFilters : countryFilters.slice(0, 4)).map((entry) => {
              const active = country === entry.code;
              return (
                <button
                  key={entry.code}
                  type="button"
                  onClick={() => {
                    setCountry(entry.code);
                    router.push(`/local/${entry.code}`);
                  }}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-extrabold transition ${
                    active
                      ? "bg-orange-500 text-white"
                      : "border border-gray-200 bg-white text-gray-600 hover:bg-orange-50"
                  }`}
                >
                  {flagOf(entry.code)} {countryLabel(entry.code)}
                  {entry.count > 0 ? ` (${entry.count})` : ""}
                </button>
              );
            })}
            {countryFilters.length > 4 && <button type="button" aria-expanded={moreCountries} className="shrink-0 rounded-full border border-gray-200 px-3 py-1 text-xs font-bold" onClick={() => setMoreCountries(!moreCountries)}>{moreCountries ? "Moins" : "+ Plus"}</button>}
          </div>
        </section>

        {catalog.loading || catalog.isLoading ? (
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_value, index) => (
              <SkeletonCard key={`sk-${index}`} />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-gray-100 bg-white p-8 text-center shadow-sm">
            <span className="material-icons text-4xl text-gray-300" aria-hidden="true">
              public_off
            </span>
            <p className="mt-2 text-sm font-extrabold text-gray-900">Aucun produit international</p>
            <p className="mt-1 text-[12px] text-gray-500">
              Aucun vendeur n&apos;a encore renseigné un autre pays que le vôtre. Cette sélection
              se remplira dès qu&apos;un vendeur étranger publiera un article.
            </p>
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((product) => (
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
    </MainLayout>
  );
}
