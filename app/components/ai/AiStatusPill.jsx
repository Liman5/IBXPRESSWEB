"use client";

/**
 * IBXpress – Badge d'état de l'IA, visible sur les écrans concernés.
 *
 * CE QU'IL DIT (et rien de plus)
 *   « IA prête » (activation depuis /admin), « IA désactivée », « IA sans
 *   fournisseur » (clé manquante) ou « fonction indisponible » pour une fonction
 *   précise. Un utilisateur doit toujours savoir si l'IA est active AVANT de
 *   cliquer — plutôt que de découvrir un refus.
 *
 * Aucun secret n'est exposé : `/api/ai/status` ne renvoie jamais une clé.
 */

import { useCallback, useEffect, useState } from "react";

/** État de l'IA, rechargé une fois au montage. */
export function useAiStatus() {
  const [status, setStatus] = useState(null);

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/status", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (payload?.ok) setStatus(payload.data);
    } catch {
      /* Le badge n'est pas critique : un échec reste silencieux. */
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { status, reload };
}

/**
 * Badge compact.
 *
 * @param status  état renvoyé par `useAiStatus()` (peut être `null` au 1er rendu)
 * @param task    nom technique d'une fonction, pour vérifier SA disponibilité
 */
export default function AiStatusPill({ status, task = null, className = "" }) {
  const configured = Array.isArray(status?.providers) ? status.providers : [];

  // État encore inconnu : on ne promet rien.
  if (!status) {
    return (
      <span className={`ai-pill ai-pill--idle ${className}`} title="État de l'IA en cours de vérification">
        <span className="ai-pill__dot" aria-hidden="true" />
        IA — vérification
      </span>
    );
  }

  if (status.enabled !== true) {
    return (
      <span
        className={`ai-pill ai-pill--idle ${className}`}
        title={status.toggleHint || "L'IA est désactivée par l'administration."}
      >
        <span className="ai-pill__dot" aria-hidden="true" />
        IA désactivée
      </span>
    );
  }

  if (configured.length === 0) {
    return (
      <span
        className={`ai-pill ai-pill--idle ${className}`}
        title="Aucun fournisseur IA n'est configuré : renseignez une clé API sur le serveur."
      >
        <span className="ai-pill__dot" aria-hidden="true" />
        IA sans fournisseur
      </span>
    );
  }

  if (task) {
    const entry = (status.tasks ?? []).find((item) => item.task === task);
    if (entry && entry.available === false) {
      return (
        <span
          className={`ai-pill ai-pill--idle ${className}`}
          title={
            entry.disabled
              ? "Cette fonction IA est coupée par l'administration (/admin > Centre de contrôle IA)."
              : "Cette fonction IA n'est pas disponible avec le fournisseur configuré."
          }
        >
          <span className="ai-pill__dot" aria-hidden="true" />
          {entry.disabled ? "Fonction IA coupée" : "Fonction IA indisponible"}
        </span>
      );
    }
  }

  return (
    <span
      className={`ai-pill ai-pill--ready ${className}`}
      title={`IA prête (${configured.join(", ")}). Interrupteur dans /admin > Centre de contrôle IA.`}
    >
      {/* L'étoile IA s'anime : on VOIT que l'IA est là, sans avoir à cliquer. */}
      <span className="ai-star material-icons" aria-hidden="true" style={{ fontSize: "14px" }}>
        auto_awesome
      </span>
      IA prête
    </span>
  );
}

/** Mention « l'IA travaille », à afficher pendant une génération. */
/**
 * Point d'état de l'IA : MINUSCULE. Vert quand tout est prêt, gris sinon.
 *
 * Le détail (« IA prête », « IA désactivée », « fonction coupée ») reste lisible
 * dans l'infobulle au survol : la barre de recherche n'a pas besoin d'un texte pour
 * dire ce qu'un point dit déjà.
 */
export function AiStatusDot({ status, task = null, className = "" }) {
  const configured = Array.isArray(status?.providers) ? status.providers : [];
  let tone = "idle";
  let label = "État de l'IA en cours de vérification.";

  if (status) {
    if (status.enabled !== true) {
      tone = "off";
      label = status.toggleHint || "L'IA est désactivée par l'administration.";
    } else if (configured.length === 0) {
      tone = "off";
      label = "Aucun fournisseur IA configuré (clé API absente).";
    } else {
      const entry = task ? (status.tasks ?? []).find((item) => item.task === task) : null;
      if (entry && entry.available === false) {
        tone = "off";
        label = entry.disabled
          ? "Cette fonction IA est coupée par l'administration."
          : "Cette fonction IA n'est pas disponible avec le fournisseur configuré.";
      } else {
        tone = "ready";
        label = `IA prête (${configured.join(", ")}).`;
      }
    }
  }

  return <span className={`ai-dot ai-dot--${tone} ${className}`} title={label} aria-label={label} role="img" />;
}

/** Mention « l'IA travaille », à afficher pendant une génération. */
export function AiWorkingBadge({ label = "L'IA travaille", className = "" }) {
  return (
    <span className={`ai-pill ai-pill--working ${className}`}>
      <span className="ai-pill__dot" aria-hidden="true" />
      {label}
      <span className="ai-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
    </span>
  );
}
