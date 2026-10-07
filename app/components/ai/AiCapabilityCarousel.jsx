"use client";

/**
 * IBXpress – Suggestions IA ANIMÉES : « voici ce que l'IA sait faire ».
 *
 * POURQUOI CE COMPOSANT
 *   Un interrupteur activé ne se voit pas. Ce bandeau fait défiler, sur les écrans
 *   concernés, les capacités RÉELLES de la plateforme — et il CHANGE de message
 *   selon l'état réel :
 *     * IA prête → les fonctions sont disponibles ;
 *     * interrupteur actif SANS clé API → il le dit, et explique ce qui s'activera
 *       dès qu'une clé sera posée (c'est le cas demandé) ;
 *     * IA coupée → il dit où l'allumer (/admin).
 *
 * Le défilement s'arrête au survol ou au focus : la lecture reste maîtrisée.
 */

import { useEffect, useMemo, useState } from "react";

import { capabilityIntro, capabilityStoriesFor } from "../../lib/ai/capabilities";
import { useAiStatus } from "./AiStatusPill";

export default function AiCapabilityCarousel({
  status: providedStatus,
  context = "admin",
  intervalMs = 4200,
  compact = false,
  /**
   * Variante MINIMALE : une seule ligne (icône + titre), sans bloc, sans détail,
   * sans barre. C'est la forme utilisée dans le chat — discrète, chic, et elle
   * change d'expression toute seule.
   */
  minimal = false,
}) {
  // Si l'appelant ne fournit pas d'état, on le lit nous-mêmes : n'importe quel
  // écran peut donc afficher ce bandeau avec UNE ligne, sans plomberie.
  const { status: fetchedStatus } = useAiStatus();
  const status = providedStatus ?? fetchedStatus;

  const stories = useMemo(() => capabilityStoriesFor(context), [context]);
  const intro = useMemo(() => capabilityIntro(status), [status]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || stories.length <= 1) return undefined;

    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % stories.length);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [paused, stories.length, intervalMs]);

  // Revenir au premier message quand la liste change (changement d'écran).
  useEffect(() => {
    setIndex(0);
  }, [context]);

  if (stories.length === 0) return null;

  const story = stories[index] ?? stories[0];
  const toneClass =
    intro.tone === "ready"
      ? "ai-story--ready"
      : intro.tone === "waiting"
        ? "ai-story--waiting"
        : "ai-story--off";

  const pause = () => setPaused(true);
  const resume = () => setPaused(false);

  /*
   * Variante MINIMALE : une ligne, rien d'autre. Le texte change tout seul, sans
   * cadre, sans détail, sans barre — la lecture reste maîtrisée (pause au survol)
   * et annoncée aux lecteurs d'écran (`aria-live`).
   */
  if (minimal) {
    return (
      <div
        className="ai-story ai-story--minimal"
        onMouseEnter={pause}
        onMouseLeave={resume}
        onFocus={pause}
        onBlur={resume}
        aria-live="polite"
        title={`${story.title} — ${story.detail}`}
      >
        <span key={story.task} className="ai-story__line">
          <span className="material-icons" aria-hidden="true">
            {story.icon}
          </span>
          <span>{story.title}</span>
          <span className="ai-story__pulse" aria-hidden="true" />
        </span>
      </div>
    );
  }

  return (
    <div
      className={`ai-story ${toneClass} ${compact ? "ai-story--compact" : ""}`}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span key={story.task} className="material-icons ai-story__icon" aria-hidden="true">
          {story.icon}
        </span>
        <div className="min-w-0 flex-1">
          <p key={`title-${story.task}`} className="ai-story__title">
            {story.title}
          </p>
          <p className="ai-story__detail">{story.detail}</p>
        </div>
      </div>

      <p className="ai-story__intro">{intro.text}</p>

      <div className="ai-story__dots">
        {stories.map((item, position) => (
          <button
            key={item.task}
            type="button"
            onClick={() => setIndex(position)}
            className={`ai-story__dot ${position === index ? "is-active" : ""}`}
            aria-label={`Voir : ${item.title}`}
          />
        ))}

        <span
          key={`progress-${index}-${paused ? "p" : "r"}`}
          className="ai-story__progress"
          style={{
            animationDuration: `${intervalMs}ms`,
            animationPlayState: paused ? "paused" : "running",
          }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
