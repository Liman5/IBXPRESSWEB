"use client";

import { useEffect, useState } from "react";

import { fetchAttachmentUrl } from "../../lib/chat/client";

/**
 * Image d'une conversation.
 *
 * Les images de chat vivent dans le bucket PRIVÉ : il n'existe aucun lien
 * public. Ce composant demande donc au serveur une URL signée (5 minutes), qui
 * n'est délivrée qu'aux participants du fil — puis l'affiche.
 *
 * Composant défini au niveau du module (jamais dans le corps d'un autre
 * composant) : il ne doit pas être remonté à chaque rendu du fil.
 */
export default function ChatAttachmentImage({ attachment, onOpen }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  // Le composant est monté par clé d'objet (`key={attachment.objectKey}`) : son
  // état repart donc de zéro à chaque nouvelle image, sans remise à zéro dans
  // l'effet (et sans risque d'état intermédiaire affiché).
  useEffect(() => {
    let active = true;

    void fetchAttachmentUrl(attachment.objectKey).then((signed) => {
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
          broken_image
        </span>
        Image indisponible
      </div>
    );
  }

  if (!url) {
    return (
      <div className="w-40 h-40 rounded-xl bg-gray-200 animate-pulse" aria-label="Chargement de l'image" />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen?.(url)}
      className="block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400"
      title={attachment.name ?? "Image"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={attachment.name ?? "Image envoyée dans la conversation"}
        className="max-w-[220px] max-h-[220px] object-cover rounded-xl"
        loading="lazy"
      />
    </button>
  );
}
