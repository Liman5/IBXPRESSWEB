"use client";

/**
 * IBXpress – IBX AI : DICTÉE VOCALE (Web Speech API).
 *
 * * reconnaissance du NAVIGATEUR (gratuite, aucune API payante, aucun crédit IA) ;
 * * le texte est INSÉRÉ progressivement dans le champ — l'envoi reste manuel ;
 * * si le navigateur ne la prend pas en charge, `supported = false` et le bouton
 *   n'est pas proposé (jamais de faux micro).
 */

import { useCallback, useEffect, useRef, useState } from "react";

const LANG_KEY = "ibx_ai_voice_lang";

export const VOICE_LANGUAGES = [
  { code: "fr-FR", label: "Français" },
  { code: "en-US", label: "English" },
  {code:"ar-SA",label:"العربية"},
  {code:"pt-PT",label:"Português"},
  {code:"es-ES",label:"Español"},
] as const;

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
}

type RecognitionCtor = new () => RecognitionLike;

interface SpeechScope {
  SpeechRecognition?: RecognitionCtor;
  webkitSpeechRecognition?: RecognitionCtor;
}

export interface VoiceInputState {
  supported: boolean;
  listening: boolean;
  error: string;
  language: string;
  setLanguage: (code: string) => void;
  start: (onText: (text: string, isFinal: boolean) => void) => void;
  stop: () => void;
}

function recognitionCtor(): RecognitionCtor | undefined {
  const scope = window as unknown as SpeechScope;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export function useVoiceInput(): VoiceInputState {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguageState] = useState<string>(VOICE_LANGUAGES[0].code);
  const recognitionRef = useRef<RecognitionLike | null>(null);

  useEffect(() => {
    setSupported(Boolean(recognitionCtor()));

    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved && VOICE_LANGUAGES.some((entry) => entry.code === saved)) setLanguageState(saved);
    } catch {
      /* stockage indisponible : langue par défaut */
    }

    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        /* déjà arrêté */
      }
    };
  }, []);

  const setLanguage = useCallback((code: string) => {
    setLanguageState(code);
    try {
      localStorage.setItem(LANG_KEY, code);
    } catch {
      /* stockage indisponible */
    }
  }, []);

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      /* déjà arrêté */
    }
    setListening(false);
  }, []);

  const start = useCallback(
    (onText: (text: string, isFinal: boolean) => void) => {
      const Ctor = recognitionCtor();
      if (!Ctor) {
        setError("La dictée vocale n'est pas disponible sur ce navigateur.");
        return;
      }

      setError("");

      try {
        recognitionRef.current?.abort();
      } catch {
        /* ignoré */
      }

      const recognition = new Ctor();
      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event: unknown) => {
        const result = event as {
          resultIndex: number;
          results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
        };
        const items = result?.results;
        if (!items) return;
        for (let index = result.resultIndex ?? 0; index < items.length; index += 1) {
          const item = items[index];
          const text = item?.[0]?.transcript ?? "";
          if (text) onText(text, item.isFinal === true);
        }
      };

      recognition.onerror = (event: unknown) => {
        const code = String((event as { error?: string }).error ?? "");
        const messages: Record<string, string> = {
          "not-allowed": "Micro refusé : autorisez le microphone dans votre navigateur.",
          "service-not-allowed": "La reconnaissance vocale est bloquée par le navigateur.",
          "no-speech": "Aucune parole détectée. Réessayez.",
          "audio-capture": "Aucun microphone détecté sur cet appareil.",
          network: "La reconnaissance vocale nécessite une connexion réseau.",
          "language-not-supported": "Cette langue n'est pas disponible sur ce navigateur.",
        };
        setError(messages[code] ?? "La dictée vocale s'est interrompue. Réessayez.");
        setListening(false);
      };

      recognition.onend = () => setListening(false);

      try {
        recognition.start();
        recognitionRef.current = recognition;
        setListening(true);
      } catch {
        setError("Impossible de démarrer le microphone.");
        setListening(false);
      }
    },
    [language],
  );

  return { supported, listening, error, language, setLanguage, start, stop };
}
