"use client";

/**
 * IBXpress – Vignette d'une pièce jointe dans le fil (image / PDF / vidéo).
 *
 * VIDÉO : lecteur natif AVEC SON (l'utilisateur a cliqué sur lecture ; les
 * contrôles permettent de couper). Une seule vidéo joue à la fois : `pauseOtherVideos`
 * met en pause les autres lecteurs montés — sinon deux bandes-son se superposent
 * et une vidéo semble « entrer » dans une autre.
 */

/**
 * Met en pause toutes les AUTRES vidéos de la page (une seule bande-son à la fois).
 * Approche DOM volontairement simple : aucune instance partagée entre bulles.
 * Fichier `.jsx` → pas d'annotation TypeScript ici.
 */
export function pauseOtherVideos(current) {
  document.querySelectorAll("video").forEach((video) => {
    if (video === current) return;
    try {
      video.pause();
    } catch {
      /* lecteur déjà démonté */
    }
  });
}

import { useEffect, useState } from "react";

import ChatAudioPlayer from "./ChatAudioPlayer";
import { resolveAttachmentUrl } from "../../lib/chat/mediaCache";

/**
 * Pièce jointe d'une conversation : image OU document PDF.
 *
 * Les fichiers vivent dans le bucket PRIVÉ : il n'existe aucun lien public. Ce
 * composant demande donc au serveur une URL signée (5 minutes), qui n'est
 * délivrée qu'aux participants du fil — puis l'affiche.
 *
 * Un PDF ne peut pas être « zoomé » comme une image : il est présenté comme une
 * pièce jointe nommée, qui s'ouvre dans l'onglet du navigateur (le lecteur PDF
 * du système fait le reste).
 *
 * Composant défini au niveau du module (jamais dans le corps d'un autre
 * composant) : il ne doit pas être remonté à chaque rendu du fil.
 */
export default function ChatAttachmentImage({ attachment, onOpen, mine = false }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  const isPdf = attachment.mimeType === "application/pdf";
  const isAudio = String(attachment.mimeType ?? "").startsWith("audio/");
  const isVideo = String(attachment.mimeType ?? "").startsWith("video/");
  const name = attachment.name ?? (isPdf ? "Document PDF" : isAudio ? "Message vocal" : "Image");

  // Le composant est monté par clé d'objet (`key={attachment.objectKey}`) : son
  // état repart donc de zéro à chaque nouvelle image, sans remise à zéro dans
  // l'effet (et sans risque d'état intermédiaire affiché).
  //
  // CACHE : `resolveAttachmentUrl` réutilise la dernière URL signée (4 min) et
  // déduplique les demandes concurrentes. Défiler dans un fil ne redemande donc
  // plus une signature — ni le fichier — à chaque passage.
  useEffect(() => {
    let active = true;

    void resolveAttachmentUrl(attachment.objectKey).then((signed) => {
      if (!active) return;
      if (signed) setUrl(signed);
      else setFailed(true);
    });

    return () => {
      active = false;
    };
  }, [attachment.objectKey]);

  if (failed) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 bg-gray-100 rounded-xl px-3 py-2">
        <span className="material-icons text-base" aria-hidden="true">
          {isPdf ? "picture_as_pdf" : "broken_image"}
        </span>
        {isPdf ? `${name} (indisponible)` : "Image indisponible"}
      </div>
    );
  }

  if (!url) {
    return (
      <div
        className={`rounded-xl bg-gray-200 animate-pulse ${isPdf ? "w-52 h-14" : "w-40 h-40"}`}
        aria-label="Chargement de la pièce jointe"
      />
    );
  }

  /* ── Document PDF : carte nommée, ouverture dans un onglet ─────────────── */
  if (isPdf) {
    const sizeLabel =
      Number.isFinite(attachment.sizeBytes) && attachment.sizeBytes > 0
        ? `${Math.max(1, Math.round(attachment.sizeBytes / 1024))} Ko`
        : "";

    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2 max-w-[240px] rounded-xl border border-gray-200 bg-white px-3 py-2 hover:border-orange-300 transition-colors"
        title={name}
      >
        <span className="material-icons text-red-500" aria-hidden="true">
          picture_as_pdf
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-gray-800 truncate">{name}</span>
          <span className="block text-[10px] text-gray-500">
            PDF{sizeLabel ? ` · ${sizeLabel}` : ""} · appuyez pour ouvrir
          </span>
        </span>
        <span className="material-icons text-gray-400" style={{ fontSize: "16px" }} aria-hidden="true">
          open_in_new
        </span>
      </a>
    );
  }

  /* ── Message vocal : lecteur IBXpress (un seul à la fois, barre déplaçable) ── */
  if (isAudio) {
    return (
      <ChatAudioPlayer
        url={url}
        mine={mine}
        durationSeconds={attachment.durationSeconds ?? null}
        waveform={attachment.waveform}
      />
    );
  }

  /* ── Extrait vidéo : lecteur natif, AVEC SON (les contrôles permettent de couper) ── */
  if (isVideo) {
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        onPlay={(event) => pauseOtherVideos(event.currentTarget)}
        className="max-h-[260px] w-[240px] rounded-xl bg-black/90"
        aria-label="Vidéo"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen?.(url)}
      className="block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400"
      title={name}
      aria-label="Agrandir l'image"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={name}
        className="max-w-[220px] max-h-[220px] object-cover rounded-xl"
        loading="lazy"
      />
    </button>
  );
}
