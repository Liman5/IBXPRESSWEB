"use client";

/**
 * IBXpress – Bouton « Rechercher avec une photo ».
 *
 * Ce fichier ne fait plus qu'une chose : ouvrir la FENÊTRE DE RECHERCHE IA en mode
 * photo. Toute la mécanique (analyse animée, résultats réels, repli honnête quand
 * rien ne correspond) vit dans `AiSearchOverlay` — un seul endroit à corriger.
 */

import { useState } from "react";
import AiSearchOverlay from "./AiSearchOverlay";

export default function AiPhotoSearchButton({ className = "" }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
        title="Rechercher avec une photo (l'IA reconnaît l'objet)"
        aria-label="Rechercher avec une photo"
      >
        <span className="material-icons text-xl" aria-hidden="true">photo_camera</span>
      </button>

      <AiSearchOverlay
        open={open}
        focus="photo"
        initialQuery=""
        onClose={() => setOpen(false)}
      />
    </>
  );
}
