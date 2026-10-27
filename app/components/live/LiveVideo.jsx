"use client";

/**
 * IBXpress – Live shopping : surface video.
 *
 * Composant purement visuel : il ne decide de RIEN. Il affiche l'apercu local du
 * vendeur ou les pistes distantes du spectateur, et explique clairement les
 * etats (connexion, reconnexion, live termine, connexion coupee).
 *
 * MODE FAIBLE DEBIT : la video est masquee, mais le conteneur reste monte dans
 * la page — le son continue donc de jouer, et le produit s'affiche en grand.
 */

export default function LiveVideo({
  title,
  status,
  error,
  isPublisher = false,
  localVideoRef,
  remoteContainerRef,
  viewerCount = 0,
  audioBlocked = false,
  onResumeAudio,
  lowData = false,
  productPhoto = null,
  onRetry,
  /** "panel" (studio, 16/9 arrondi) ou "fullscreen" (plein écran type TikTok). */
  variant = "panel",
  /** false = les badges et le titre sont dessinés par la page (surimpression). */
  showChrome = true,
}) {
  const connecting = status === "connecting" || status === "idle";
  const reconnecting = status === "reconnecting";
  const ended = status === "ended";
  const disconnected = status === "disconnected";
  const fullscreen = variant === "fullscreen";

  return (
    <div
      className={
        fullscreen
          ? "absolute inset-0 h-full w-full overflow-hidden bg-black"
          : "relative w-full overflow-hidden rounded-2xl bg-black aspect-video"
      }
    >
      {/* Pistes distantes (spectateur) : le conteneur reste TOUJOURS monte. */}
      {!isPublisher && (
        <div
          ref={remoteContainerRef}
          className={`absolute inset-0 flex items-center justify-center ${
            lowData ? "opacity-0" : "opacity-100"
          }`}
          aria-hidden={lowData}
        />
      )}

      {/* Apercu local (vendeur) */}
      {isPublisher && (
        <video
          ref={localVideoRef}
          muted
          autoPlay
          playsInline
          className={`absolute inset-0 h-full w-full ${fullscreen ? "object-cover" : "object-contain"}`}
        />
      )}

      {/* Mode faible debit : la photo du produit remplace la video */}
      {lowData && productPhoto ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={productPhoto}
            alt="Produit présenté"
            className="max-h-full max-w-full object-contain"
          />
        </div>
      ) : null}

      {/* Badge direct + spectateurs */}
      {showChrome && (
        <div className="absolute left-3 top-3 flex items-center gap-2">
          <span
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold text-white ${
              ended || disconnected ? "bg-zinc-600" : "bg-red-600"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            {ended ? "TERMINÉ" : disconnected ? "HORS LIGNE" : "EN DIRECT"}
          </span>
          {!ended && !disconnected && (
            <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white">
              {viewerCount} spectateur{viewerCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
      )}

      {showChrome && title ? (
        <p className="absolute bottom-3 left-3 right-3 line-clamp-2 text-sm font-semibold text-white drop-shadow">
          {title}
        </p>
      ) : null}

      {/* Etats */}
      {connecting && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-white">
          <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          <p className="text-sm font-medium">Connexion au live…</p>
        </div>
      )}

      {connecting && error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 px-6 text-center text-white">
          <span className="material-icons text-4xl text-amber-400">error_outline</span>
          <p className="text-sm font-semibold">{error}</p>
        </div>
      )}

      {reconnecting && (
        <div className="absolute inset-x-0 top-14 mx-auto w-fit rounded-full bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">
          Connexion instable — nous vous reconnectons…
        </div>
      )}

      {ended && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-6 text-center text-white">
          <span className="material-icons text-4xl">live_tv</span>
          <p className="text-base font-bold">Ce live est terminé</p>
          <p className="text-sm text-white/80">
            Merci d&apos;avoir suivi la vente. Retrouvez les autres lives en cours.
          </p>
          <a
            href="/live"
            className="mt-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-bold hover:bg-orange-600"
          >
            Voir les lives
          </a>
        </div>
      )}

      {disconnected && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-6 text-center text-white">
          <span className="material-icons text-4xl">wifi_off</span>
          <p className="text-base font-bold">
            {isPublisher ? "Connexion perdue" : "Le vendeur revient bientôt"}
          </p>
          <p className="text-sm text-white/80">
            {isPublisher
              ? "Vérifiez votre réseau. Le live reste ouvert quelques instants."
              : "La connexion a été interrompue. Nous réessayons automatiquement."}
          </p>
          {typeof onRetry === "function" && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-bold hover:bg-orange-600"
            >
              Réessayer
            </button>
          )}
        </div>
      )}

      {audioBlocked && !ended && (
        <button
          type="button"
          onClick={onResumeAudio}
          className={`absolute right-3 flex items-center gap-2 rounded-xl bg-white/95 px-3 py-2 text-xs font-bold text-zinc-900 shadow ${
            fullscreen ? "bottom-40" : "bottom-12"
          }`}
        >
          <span className="material-icons text-base">volume_up</span>
          Activer le son
        </button>
      )}

      {error ? (
        <p
          className={`absolute inset-x-3 rounded-lg bg-red-600/90 px-3 py-2 text-xs font-semibold text-white ${
            fullscreen ? "top-20" : "bottom-3"
          } ${connecting ? "hidden" : ""}`}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
