"use client";

/**
 * IBXpress – Chat : langue du lecteur, partagée entre tous les écrans.
 *
 * Une SEULE préférence pour tout le chat : le sélecteur du compositeur (Français /
 * English) l'enregistre, et les bulles de message la lisent. Changer de langue
 * met donc à jour, immédiatement, les mentions « Traduire » des deux côtés.
 */

import { useEffect, useState } from "react";

import {
  readViewerLanguage,
  setViewerLanguage,
  subscribeViewerLanguage,
  type ChatLang,
} from "./languageHint";

export function useViewerLanguage(): [ChatLang, (value: unknown) => void] {
  const [language, setLanguage] = useState<ChatLang>("fr");

  useEffect(() => {
    // Première valeur lue au montage (le stockage n'existe pas côté serveur).
    setLanguage(readViewerLanguage());
    return subscribeViewerLanguage(setLanguage);
  }, []);

  return [language, setViewerLanguage];
}
