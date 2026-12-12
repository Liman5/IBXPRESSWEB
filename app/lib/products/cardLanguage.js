"use client";
import { useSyncExternalStore } from "react";

const key = "ibxpress_profile_language";

function readLanguage() {
  try {
    return localStorage.getItem(key) === "en" ? "en" : "fr";
  } catch {
    return "fr";
  }
}

function subscribe(refresh) {
  window.addEventListener("storage", refresh);
  window.addEventListener(key, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(key, refresh);
  };
}

export function useCardLanguage() {
  return useSyncExternalStore(subscribe, readLanguage, () => "fr");
}

export function setCardLanguage(language) {
  try {
    localStorage.setItem(key, language);
    window.dispatchEvent(new Event(key));
  } catch {
    // Storage can be unavailable in private browsing.
  }
}
