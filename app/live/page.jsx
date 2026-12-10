"use client";

/**
 * IBXpress – Live shopping : FIL VERTICAL des lives (« reel »).
 *
 * On n'affiche PLUS une grille de vignettes : en ouvrant l'onglet Lives, la
 * personne tombe DIRECTEMENT sur un live qui joue, en plein écran, et fait
 * défiler vers le haut pour passer au suivant — comme un fil de vidéos.
 *
 * - un seul live est connecté à la fois (celui qui est visible) : pas de data
 *   gaspillée, pas de salle LiveKit inutile ;
 * - les autres sont de simples affiches avec « Regarder » ;
 * - s'il n'y a aucun live, un écran calme et rassurant s'affiche (et la liste
 *   se rafraîchit toute seule toutes les 15 s).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import LiveStage from "../components/live/LiveStage";
import PresentationFeed from "../components/live/PresentationFeed";
import { startPolling } from "../lib/client/polling";
import { loadLives } from "../lib/live/client";

function priceLabel(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString("fr-FR")} FCFA` : "";
}

function sinceLabel(iso) {
  const started = new Date(iso).getTime();
  if (!Number.isFinite(started)) return "";
  const minutes = Math.max(0, Math.round((Date.now() - started) / 60000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `depuis ${minutes} min`;
  return `depuis ${Math.floor(minutes / 60)} h`;
}

export default function LiveFeedPage() {
  const [lives, setLives] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  /**
   * Le VENDEUR seul voit « Passer au live ». Un visiteur ne voit que les lives
   * et les présentations. La vérification est faite par le serveur
   * (`/api/live/mine` répond 200 uniquement pour un vendeur connecté).
   */
  const [canStart, setCanStart] = useState(false);
  const scrollRef = useRef(null);

  const refresh = useCallback(async () => {
    const result = await loadLives();
    if (!result.ok) {
      setError(result.reason || "Impossible de charger les lives.");
      setLoading(false);
      return;
    }
    setLives(result.data?.lives ?? []);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /* Statut vendeur : détermine si le bouton « Passer au live » est proposé. */
  useEffect(() => {
    let active = true;
    void fetch("/api/live/mine", { cache: "no-store" })
      .then((response) => {
        if (active) setCanStart(response.ok);
      })
      .catch(() => {
        if (active) setCanStart(false);
      });
    return () => {
      active = false;
    };
  }, []);

  /*
   * Rafraîchissement UNIQUEMENT quand il n'y a rien à regarder : dès qu'un live
   * est affiché, le temps réel (LiveKit) prend le relais et aucun appel
   * périodique n'est fait.
   */
  useEffect(() => {
    if (loading || lives.length > 0) return;
    const handle = startPolling(refresh, { intervalMs: 15_000 });
    return () => handle.stop();
  }, [loading, lives.length, refresh]);

  const scrollToIndex = (index) => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: index * element.clientHeight, behavior: "smooth" });
    setActiveIndex(index);
  };

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const height = element.clientHeight || 1;
    const next = Math.round(element.scrollTop / height);
    if (next !== activeIndex && next >= 0 && next < lives.length) setActiveIndex(next);
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black">
        <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/25 border-t-white" />
      </div>
    );
  }

  /* Aucun live : message calme, sans crispation, et la liste se met à jour seule. */
  if (lives.length === 0) {
    return (
      <div className="min-h-screen w-full overflow-y-auto bg-white">
        {/*
          AUCUN DIRECT : les PRÉSENTATIONS PRODUIT (vidéos enregistrées) occupent
          la section. Elles ne sont jamais présentées comme un direct.
        */}
        <div className="px-4 pt-4">
          <h1 className="text-base font-extrabold text-gray-900">Présentations produit</h1>
          <p className="text-[12px] text-gray-500">
            Aucun direct en ce moment — voici les vidéos produit publiées par les vendeurs.
          </p>
        </div>
        <PresentationFeed />
        <div className="flex flex-col items-center justify-center gap-3 bg-zinc-900 px-8 py-10 text-center text-white">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10">
          <span className="material-icons text-3xl text-orange-400">live_tv</span>
        </span>
        <p className="text-lg font-extrabold">Aucun live pour le moment</p>
        <p className="max-w-sm text-sm leading-relaxed text-white/60">
          C&apos;est calme pour l&apos;instant. Nos vendeurs vérifiés préparent leurs prochaines
          ventes en direct — revenez dans un moment.
        </p>
        {error ? (
          <p className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-white/70">
            {error}
          </p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/dashboard"
            className="rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/15"
          >
            Continuer mes achats
          </Link>
          {canStart ? (
            <Link
              href="/live/start"
              className="rounded-xl bg-orange-500 px-3 py-2 text-xs font-bold hover:bg-orange-600"
            >
              Passer au live
            </Link>
          ) : null}
        </div>
        <p className="text-[10px] text-white/35">Cette page se met à jour automatiquement.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-black text-white">
      {/* Fil vertical : un live par écran, défilement « collant » comme un reel. */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
      >
        {lives.map((live, index) => (
          <section key={live.id} className="relative h-full w-full snap-start snap-always">
            {index === activeIndex ? (
              <LiveStage
                liveId={live.id}
                backHref="/dashboard"
                backLabel="Quitter les lives"
              />
            ) : (
              <LivePoster live={live} onWatch={() => scrollToIndex(index)} />
            )}
          </section>
        ))}
      </div>

      {/* Position dans le fil */}
      {lives.length > 1 ? (
        <div className="pointer-events-none absolute right-1.5 top-1/2 z-50 flex -translate-y-1/2 flex-col items-center gap-1">
          {lives.map((live, index) => (
            <span
              key={live.id}
              className={`w-1.5 rounded-full transition-all ${
                index === activeIndex ? "h-3 bg-white" : "h-1.5 bg-white/35"
              }`}
            />
          ))}
        </div>
      ) : null}

      {/* Rappel discret du geste */}
      {lives.length > 1 && activeIndex === 0 ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-2 z-50 text-center text-[10px] font-semibold text-white/45">
          Glissez vers le haut pour le live suivant
        </p>
      ) : null}

      {/* VENDEUR uniquement : passage au direct par un geste explicite. */}
      {canStart ? (
        <Link
          href="/live/start"
          prefetch={false}
          className="absolute right-3 top-3 z-50 inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-2 text-[11px] font-bold text-white backdrop-blur hover:bg-white/25"
        >
          <span className="material-icons text-[15px]" aria-hidden="true">
            videocam
          </span>
          Passer au live
        </Link>
      ) : null}
    </div>
  );
}

/** Affiche d'un live non sélectionné : aucune connexion, aucune data consommée. */
function LivePoster({ live, onWatch }) {
  const cover = live.featured?.imageUrl || live.seller.logoUrl;

  return (
    <div className="relative h-full w-full overflow-hidden bg-zinc-950">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" className="h-full w-full object-cover opacity-40 blur-[2px]" />
      ) : null}

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
        <span className="flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold">
          <span className="h-1 w-1 rounded-full bg-white" />
          EN DIRECT
        </span>
        <p className="line-clamp-2 text-base font-extrabold">{live.title}</p>
        <p className="text-xs font-semibold text-white/70">{live.seller.shopName}</p>
        {live.featured ? (
          <p className="text-sm font-extrabold text-orange-400">
            {priceLabel(live.featured.price)}
          </p>
        ) : null}
        <p className="text-[10px] text-white/45">{sinceLabel(live.startedAt)}</p>
        <button
          type="button"
          onClick={onWatch}
          className="mt-1 rounded-xl bg-orange-500 px-4 py-2 text-xs font-extrabold hover:bg-orange-600"
        >
          Regarder ce live
        </button>
      </div>
    </div>
  );
}
