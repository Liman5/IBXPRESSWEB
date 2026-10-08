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

/**
 * Hauteur d'affichage MAXIMALE d'une bannière (en pixels), sur grand écran.
 *
 * Le bandeau occupe toujours TOUTE la largeur disponible. Sa hauteur, elle,
 * découle du rapport de l'emplacement et ne dépasse jamais cette valeur :
 * le visuel apparaît donc à l'identique sur mobile (où la hauteur déduite du
 * rapport reste sous cette borne), et sous forme de bandeau compact pleine
 * largeur sur grand écran.
 *
 * C'est le seul réglage d'échelle : l'augmenter agrandit toutes les bannières,
 * le diminuer les rend plus compactes.
 */
const BANNER_MAX_HEIGHT_PX = 200;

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
    <section className={multiple ? "flex items-start gap-3 overflow-x-auto pb-1 scrollbar-none" : ""}>
      {list.map((banner) => {
        /*
         * FORMAT DE L'EMPLACEMENT : le Studio exporte la bannière au rapport
         * EXACT de son emplacement (1200 × 400, 1000 × 250…). On impose ce même
         * rapport ici, mais le bandeau reste PLEINE LARGEUR :
         *
         *   * tant que la hauteur déduite du rapport tient sous la borne (mobile,
         *     tablette) : le visuel apparaît exactement tel qu'il a été composé ;
         *   * sur grand écran : la hauteur est bornée, donc la PHOTO est
         *     légèrement recadrée en son centre. Le titre, la pastille et le
         *     bouton restent entiers : ils sont dessinés par le site PAR-DESSUS
         *     l'image, jamais fondus dedans.
         *
         * La largeur est explicitement fixée à 100 % : le navigateur ne peut donc
         * pas la réduire, il ne peut que borner la hauteur.
         */
        const width = Number(banner.width);
        const height = Number(banner.height);
        const format =
          Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
            ? {
                aspectRatio: `${width} / ${height}`,
                maxHeight: `${BANNER_MAX_HEIGHT_PX}px`,
              }
            : null;

        const content = (
          <>
            {/*
             * FOND : la MÊME photo, agrandie et floutée, comble les côtés quand
             * le rapport de l'image ne remplit pas tout le bandeau. Elle n'est
             * donc jamais rognée : la photo nette est visible EN ENTIER, centrée.
             */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={banner.imageUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-70"
            />

            {/* PHOTO NETTE, ENTIÈRE : `object-contain` = aucun recadrage. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={banner.imageUrl}
              alt={banner.title ?? "Bannière IBXpress"}
              className="relative w-full h-full object-contain transition-transform duration-500 group-hover:scale-105"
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
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-gray-900/80 to-transparent px-4 sm:px-6 py-3 sm:py-4">
                {banner.title && (
                  <span className="block text-white font-bold text-sm sm:text-lg truncate">
                    {banner.title}
                  </span>
                )}
                {banner.subtitle && (
                  <span className="block text-white/85 text-xs sm:text-sm truncate">
                    {banner.subtitle}
                  </span>
                )}
                {banner.linkUrl && (
                  <span className="inline-flex items-center gap-0.5 text-orange-300 text-[11px] sm:text-xs font-bold mt-1">
                    {BANNER_CTA_LABELS[banner.ctaLabel] || "Découvrir"}
                    <span aria-hidden="true" className="material-icons text-sm">chevron_right</span>
                  </span>
                )}
              </span>
            )}
          </>
        );

        /*
         * Bandeau SEUL : PLEINE LARGEUR — toute la longueur de l'écran — la
         * hauteur étant bornée par BANNER_MAX_HEIGHT_PX. Plusieurs bannières :
         * défilement côte à côte, chacune à largeur fixe (le rapport de
         * l'emplacement fixe alors sa hauteur). Bannière héritée sans dimensions
         * → ancien gabarit (128 px), comportement inchangé.
         */
        const sizeClass = multiple
          ? format
            ? "flex-shrink-0 w-80 sm:w-96"
            : "flex-shrink-0 w-72"
          : "w-full";

        const className = `group relative block overflow-hidden rounded-2xl bg-gray-100 ${
          format ? "" : "h-32"
        } ${sizeClass}`;

        return banner.linkUrl ? (
          <a
            key={banner.id}
            href={banner.linkUrl}
            className={className}
            style={format ?? undefined}
            onClick={() => trackClick(banner)}
          >
            {content}
          </a>
        ) : (
          <div key={banner.id} className={className} style={format ?? undefined}>
            {content}
          </div>
        );
      })}
    </section>
  );
}
