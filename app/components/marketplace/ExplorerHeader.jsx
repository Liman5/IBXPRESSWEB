"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * IBXpress – EN-TÊTE DÉGRADÉ des pages d'exploration web.
 *
 *   · `variant="blue"`  → blanc → bleu clair (page Catégories)
 *   · `variant="world"` → violet → blanc (Produits internationaux)
 *
 * Il contient le retour, le titre, la RECHERCHE (qui mène au catalogue filtré)
 * et les pastilles d'accès rapide « Catégories / International ».
 */

const GRADIENTS = {
  blue: "bg-gradient-to-b from-white via-[#EAF2FF] to-[#DCE9FF]",
  /**
   * INTERNATIONAL : dégradé ROUGE qui part de la barre d'état et s'éteint vers le
   * blanc au tiers de l'écran (min-h 33vh sur le conteneur, voir plus bas).
   */
  world: "bg-gradient-to-b from-[#5031a5] via-[#8057d6] to-white",
};

export default function ExplorerHeader({
  title,
  subtitle = "",
  variant = "blue",
  active = "categories",
  embedded = false,
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  const submit = (event) => {
    event.preventDefault();
    const value = query.trim();
    router.push(value ? `/category/all?q=${encodeURIComponent(value)}` : "/category/all");
  };

  return (
    <div
      className={`${GRADIENTS[variant] ?? GRADIENTS.blue} border-b border-gray-100 ${
        variant === "world" && !embedded ? "min-h-[max(46vh,320px)] flex flex-col justify-end" : ""
      }`}
    >
      <div className={variant === "world" ? "relative z-30 mx-auto w-full max-w-2xl rounded-t-2xl bg-white/95 px-3 py-2 shadow-sm sm:px-4" : "mx-auto max-w-7xl px-3 sm:px-4 pt-3 pb-3"}>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Retour"
            className="rounded-lg p-2 text-gray-700 hover:bg-white/70"
          >
            <span className="material-icons text-[22px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base sm:text-lg font-extrabold text-gray-900">{title}</h1>
            {subtitle ? <p className="truncate text-[11px] text-gray-500">{subtitle}</p> : null}
          </div>
          <Link
            href={active === "international" ? "/categories" : "/international"}
            className="rounded-lg p-2 text-orange-600 hover:bg-white/70"
            aria-label={active === "international" ? "Catégories" : "Produits internationaux"}
          >
            <span className="material-icons text-[22px]" aria-hidden="true">
              {active === "international" ? "apps" : "public"}
            </span>
          </Link>
        </div>

        {/* Recherche : mène au catalogue complet filtré par le mot saisi. */}
        <form onSubmit={submit} className="mt-2 flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-2 shadow-sm">
            <span className="material-icons text-[18px] text-orange-500" aria-hidden="true">
              search
            </span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un produit, une marque…"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-gray-800 outline-none placeholder:text-gray-400"
              aria-label="Rechercher dans le catalogue"
            />
          </div>
          <button
            type="submit"
            className="rounded-full bg-orange-500 px-4 py-2 text-[12.5px] font-extrabold text-white shadow-sm hover:bg-orange-600"
          >
            Chercher
          </button>
        </form>

        {/* Pastilles d'accès rapide (entre la recherche et le contenu). */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Link
            href="/categories"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-extrabold ${
              active === "categories"
                ? "bg-orange-500 text-white"
                : "border border-[#BFD7FF] bg-white text-gray-700 hover:bg-blue-50"
            }`}
          >
            <span className="material-icons text-[14px]" aria-hidden="true">
              home
            </span>
            Catégories
          </Link>
          <Link
            href="/international"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-extrabold ${
              active === "international"
                ? "bg-orange-500 text-white"
                : "border border-[#BFD7FF] bg-white text-gray-700 hover:bg-blue-50"
            }`}
          >
            <span className="material-icons text-[14px]" aria-hidden="true">
              public
            </span>
            International
          </Link>
          <span className="ml-auto hidden text-[10px] text-gray-400 sm:block">
            Les prix et le stock affichés viennent de la base
          </span>
        </div>
      </div>
    </div>
  );
}
