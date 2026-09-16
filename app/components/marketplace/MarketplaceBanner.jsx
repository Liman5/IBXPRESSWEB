"use client";

/**
 * IBXpress – Bannière horizontale du marketplace (publicité ou campagne vendeur).
 *
 * Les bannières proviennent de l'API : annonces placées par l'administration ou
 * campagnes de vendeurs **validées**. La provenance est toujours affichée
 * (« Publicité » ou « Sponsorisé · nom du vendeur ») par transparence.
 */

export default function MarketplaceBanner({ banners }) {
  const list = (banners ?? []).filter((banner) => banner && banner.imageUrl);
  if (list.length === 0) return null;

  const multiple = list.length > 1;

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
                    Découvrir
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
          <a key={banner.id} href={banner.linkUrl} className={className}>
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
