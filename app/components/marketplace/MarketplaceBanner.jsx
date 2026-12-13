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
 *
 * ROTATION : quand plusieurs campagnes diffusent sur le même emplacement, elles
 * défilent SEULES l'une après l'autre (un bandeau tourne toutes les 6 s), avec
 * des points pour aller directement à celle que l'on veut. C'est la rotation de
 * la régie rendue visible — même règle et même délai que l'application mobile.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { BANNER_CTA_LABELS } from "../../lib/banners/constants";

/**
 * Délai de la ROTATION AUTOMATIQUE des bannières (ms).
 *
 * Quand plusieurs campagnes diffusent sur le même emplacement, elles défilent
 * seules l'une après l'autre : c'est la « rotation » de la régie, cette fois
 * VISIBLE sur le site comme sur l'application mobile (même délai, mêmes règles).
 */
const BANNER_ROTATE_MS = 6000;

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

export default function MarketplaceBanner({
  banners,
  maxHeight: maxHeightPx = BANNER_MAX_HEIGHT_PX,
  rotationMs = BANNER_ROTATE_MS,
  animation = "slide",
  /**
   * `fill` : le bandeau REMPLIT la case de son conteneur.
   *
   * Utilisé par la COMPOSITION VEDETTE, où c'est la grille qui impose la hauteur
   * de chaque case. Sans ce mode, la hauteur découle du rapport de l'emplacement
   * (comportement du bandeau pleine largeur, inchangé).
   */
  fill = false,
  /**
   * `false` : n'enregistre NI impression NI clic.
   *
   * Utilisé par les aperçus de l'administration : sans cela, le simple fait
   * d'ouvrir l'écran de configuration comptait de vraies impressions auprès des
   * campagnes vendeurs — les statistiques mentaient alors au vendeur.
   */
  track = true,
}) {
  const list = useMemo(
    () => (banners ?? []).filter((banner) => banner && banner.imageUrl),
    [banners],
  );

  const tracked = useRef(new Set());
  const section = useRef(null);
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);
  const currentCampaign = list[active % list.length];
  const campaignId = currentCampaign?.bannerCampaignId;
  const placementCode = currentCampaign?.placementCode;
  useEffect(()=>{
    if(!list.length||!section.current||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting&&entry.intersectionRatio>=0.5),{threshold:0.5});
    observer.observe(section.current);
    const preference=window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>setReduced(preference.matches);
    sync();
    preference.addEventListener("change",sync);
    return ()=>{observer.disconnect();preference.removeEventListener("change",sync)};
  },[list.length]);
  useEffect(()=>{
    if(!track||!visible||!campaignId||tracked.current.has(campaignId))return;
    let timer;
    function deliver(){
      if(document.hidden || tracked.current.has(campaignId))return;
      tracked.current.add(campaignId);
      void fetch("/api/banners/events",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({campaignId,placementCode:placementCode??null,kind:"impression",page:window.location.pathname})}).catch(()=>{tracked.current.delete(campaignId)});
    }
    timer=setTimeout(deliver,500);
    document.addEventListener("visibilitychange",deliver);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",deliver)};
  },[track,visible,campaignId,placementCode]);
  /** Vrai pendant un survol : la rotation laisse le temps de lire la bannière. */
  const paused = useRef(false);

  /**
   * ROTATION AUTOMATIQUE — déclarée AVANT tout retour anticipé.
   *
   * C'est exactement le piège rencontré sur mobile : un effet placé après un
   * `return` conditionnel change le nombre de hooks entre le rendu où les
   * bannières chargent (liste vide) et le suivant. React cesse alors d'exécuter
   * l'effet, et la rotation ne démarre JAMAIS. Le minuteur est recréé à chaque
   * changement de bannière : un choix manuel (point) repart donc sur un cycle
   * complet au lieu d'être coupé la seconde suivante.
   */
  useEffect(() => {
    if (list.length < 2 || !visible || reduced) return undefined;
    // Animation « aucune » : pas de rotation automatique du tout (l'acheteur
    // garde la main avec les points). On n'impose donc jamais un défilement.
    if (animation === "none") return undefined;

    const delay = Number.isFinite(Number(rotationMs)) && Number(rotationMs) >= 2000
      ? Number(rotationMs)
      : BANNER_ROTATE_MS;

    const timer = setInterval(() => {
      if (paused.current || document.hidden) return;
      setActive((current) => (current + 1) % list.length);
    }, delay);

    return () => clearInterval(timer);
  }, [list.length, active, animation, rotationMs, visible, reduced]);

  if (list.length === 0) return null;

  const multiple = list.length > 1;

  /** Bannière réellement affichée (recalée si la liste change de taille). */
  const safeActive = list.length > 0 ? active % list.length : 0;

  /** CLIC : enregistré AVANT la navigation (`keepalive`), sinon la requête meurt. */
  function trackClick(banner) {
    if (!track || !banner?.bannerCampaignId) return;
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

  /**
   * Carte d'une bannière : format de l'emplacement, photo ENTIÈRE, fond flouté
   * si nécessaire, pastille, titre et bouton. Le bandeau seul et la rotation
   * passent par CETTE fonction : le rendu ne peut donc pas diverger entre les deux.
   */
  function renderBanner(banner) {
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
        const studio = /\/banners\/[^/]+\/studio-[^/]+[.]webp(?:$|[?])/.test(banner.imageUrl);
        const width = Number(banner.width);
        const height = Number(banner.height);
        const format = fill
          ? { height: "100%" }
          : Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
            ? {
                aspectRatio: `${width} / ${height}`,
                maxHeight: `${maxHeightPx}px`,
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
              {banner.bannerCampaignId || banner.kind === "seller_campaign"
                ? `Sponsorisé${banner.sellerName ? ` · ${banner.sellerName}` : ""}`
                : "Publicité"}
            </span>
            {!studio && banner.badge && (
              <span className="absolute top-2 right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {banner.badge}
              </span>
            )}
            {!studio && (banner.title || banner.subtitle) && (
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
         * Le bandeau occupe TOUJOURS toute la largeur : seule sa hauteur est
         * bornée (BANNER_MAX_HEIGHT_PX). Bannière héritée sans dimensions →
         * ancien gabarit (128 px), comportement inchangé.
         */
        const className = `group relative block w-full overflow-hidden rounded-2xl bg-gray-100 ${
          fill ? "h-full" : format ? "" : "h-32"
        }`;

        return banner.linkUrl ? (
          <a
            href={banner.linkUrl}
            className={className}
            style={format ?? undefined}
            onClick={() => trackClick(banner)}
          >
            {content}
          </a>
        ) : (
          <div className={className} style={format ?? undefined}>
            {content}
          </div>
        );
  }

  return (
    <section ref={section}
      className={(fill ? "h-full " : "")+"motion-reduce:[&_*]:!transition-none"}
      onMouseEnter={() => {
        // Au survol, on laisse la bannière affichée à l'écran.
        paused.current = true;
      }}
      onMouseLeave={() => {
        paused.current = false;
      }}
    >
      {multiple && animation !== "none" ? (
        <>
          <div className={`overflow-hidden rounded-2xl ${fill ? "h-full" : ""}`}>
            {animation === "fade" ? (
              /*
               * FONDU : les bannières sont superposées et seule la bannière
               * active est visible. Aucune ne bouge : la mise en page reste donc
               * parfaitement stable sur grand écran comme sur mobile.
               */
              <div className={`relative ${fill ? "h-full" : ""}`}>
                {list.map((banner, index) => (
                  <div
                    key={banner.id}
                    className={`transition-opacity duration-700 ease-out ${
                      index === safeActive ? `opacity-100 relative ${fill ? "h-full" : ""}` : "opacity-0 absolute inset-0"
                    }`}
                    aria-hidden={index === safeActive ? undefined : "true"}
                  >
                    {renderBanner(banner)}
                  </div>
                ))}
              </div>
            ) : (
              /* GLISSEMENT (par défaut) : la piste se décale d'une bannière. */
              <div
                className={`flex transition-transform duration-700 ease-out ${fill ? "h-full" : ""}`}
                style={{ transform: `translateX(-${safeActive * 100}%)` }}
              >
                {list.map((banner) => (
                  <div key={banner.id} className={`w-full shrink-0 ${fill ? "h-full" : ""}`}>
                    {renderBanner(banner)}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Points de rotation : un appui va directement à la bannière voulue. */}
          <div className="flex items-center justify-center gap-1.5 mt-2">
            {list.map((banner, index) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => setActive(index)}
                aria-label={`Bannière ${index + 1} sur ${list.length}`}
                aria-current={index === safeActive ? "true" : undefined}
                className={`h-1.5 rounded-full transition-all ${
                  index === safeActive
                    ? "w-4 bg-orange-500"
                    : "w-1.5 bg-gray-300 hover:bg-orange-300"
                }`}
              />
            ))}
          </div>
        </>
      ) : (
        renderBanner(list[animation === "none" ? safeActive : 0])
      )}
    </section>
  );
}
