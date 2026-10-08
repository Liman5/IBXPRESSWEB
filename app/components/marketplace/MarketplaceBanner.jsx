"use client";

/**
 * IBXpress – Bannière horizontale du marketplace (publicité ou campagne vendeur).
 *
 * Les bannières proviennent de l'API : annonces placées par l'administration ou
 * campagnes de vendeurs **validées**. La provenance est toujours affichée
 * (« Publicité » ou « Sponsorisé · nom du vendeur ») par transparence.
 *
 * STATISTIQUES : chaque bannière issue de la régie publicitaire (migration 82)
 * enregistre une IMPRESSION à son affichage et un CLIC au clic. C'est la seule
 * source des chiffres montrés au vendeur — rien n'est estimé.
 */

import { useEffect, useMemo, useRef } from "react";

import { BANNER_CTA_LABELS } from "../../lib/banners/constants";

export default function MarketplaceBanner({ banners }) {
  const list = useMemo(
    () => (banners ?? []).filter((banner) => banner && banner.imageUrl),
    [banners],
  );

  /** Campagnes déjà comptées : une impression par affichage, jamais par rendu. */
  const tracked = useRef(new Set());

  useEffect(() => {
    for (const banner of list) {
      if (!banner.bannerCampaignId || tracked.current.has(banner.bannerCampaignId)) continue;
      tracked.current.add(banner.bannerCampaignId);

      void fetch("/api/banners/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId: banner.bannerCampaignId,
          kind: "impression",
          placementCode: banner.placementCode ?? null,
          page: typeof window !== "undefined" ? window.location.pathname : null,
        }),
      }).catch(() => {});
    }
  }, [list]);

  if (list.length === 0) return null;

  const multiple = list.length > 1;

  /** CLIC : enregistré AVANT la navigation (`keepalive`), sinon la requête meurt. */
  function trackClick(banner) {
    if (!banner?.bannerCampaignId) return;
    try {
      void fetch("/api/banners/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          campaignId: banner.bannerCampaignId,
          kind: "click",
          placementCode: banner.placementCode ?? null,
          page: typeof window !== "undefined" ? window.location.pathname : null,
        }),
      });
    } catch {
      // Un compteur ne doit jamais empêcher l'ouverture du lien.
    }
  }

  return (
    <section className={multiple ? "flex gap-3 overflow-x-auto pb-1 scrollbar-none" : ""}>
      {list.map((banner) => {
        const content = (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={banner.imageUrl}
              alt={banner.title ?? "Bannière IBXpress"}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <span className="absolute top-2 left-2 bg-gray-900/70 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
              {banner.kind === "seller_campaign"
                ? `Sponsorisé${banner.sellerName ? ` · ${banner.sellerName}` : ""}`
                : "Publicité"}
            </span>
            {banner.badge && (
              <span className="absolute top-2 right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {banner.badge}
              </span>
            )}
            {(banner.title || banner.subtitle) && (
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-gray-900/80 to-transparent px-4 py-3">
                {banner.title && (
                  <span className="block text-white font-bold text-sm truncate">{banner.title}</span>
                )}
                {banner.subtitle && (
                  <span className="block text-white/85 text-xs truncate">{banner.subtitle}</span>
                )}
                {banner.linkUrl && (
                  <span className="inline-flex items-center gap-0.5 text-orange-300 text-[11px] font-bold mt-1">
                    {BANNER_CTA_LABELS[banner.ctaLabel] || "Découvrir"}
                    <span aria-hidden="true" className="material-icons text-sm">chevron_right</span>
                  </span>
                )}
              </span>
            )}
          </>
        );

        const className = `group relative block overflow-hidden rounded-2xl bg-gray-100 h-32 ${
          multiple ? "flex-shrink-0 w-72" : "w-full"
        }`;

        return banner.linkUrl ? (
          <a
            key={banner.id}
            href={banner.linkUrl}
            className={className}
            onClick={() => trackClick(banner)}
          >
            {content}
          </a>
        ) : (
          <div key={banner.id} className={className}>
            {content}
          </div>
        );
      })}
    </section>
  );
}
