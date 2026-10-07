"use client";

/**
 * IBXpress – IBX AI : le PERSONNAGE d'aide du chat.
 *
 * CE QUE VOIT LA PERSONNE
 *   Un petit robot discret, posé sur le bord du compositeur. Au repos il DORT
 *   (yeux fermés, antenne qui respire à peine). Dès qu'on appuie dessus il SE
 *   RÉVEILLE : les yeux s'allument, un balayage lumineux traverse le visage, et un
 *   panneau s'ouvre avec :
 *     * son état RÉEL (IA prête / sans clé / coupée) ;
 *     * des phrases-guides qui TOURNENT et expliquent COMMENT faire ;
 *     * les quatre actions d'aide au message, chacune avec sa phrase ;
 *     * la langue de traduction, partagée avec les bulles de message.
 *
 * CE QU'IL NE FAIT PAS
 *   Il n'envoie jamais à la place de la personne : il REMPLIT la zone de saisie.
 *   Et si l'IA est coupée ou sans fournisseur, il le DIT (humeur « hors service »)
 *   au lieu de promettre une aide qui n'arrivera pas.
 */

import { useEffect, useState } from "react";

import { capabilityIntro } from "../../lib/ai/capabilities";
import { CHAT_AI_GUIDE, nextGuideIndex, robotMood, robotMoodLabel } from "../../lib/ai/robot";
import { playRobotSound, readSoundEnabled, setSoundEnabled } from "../../lib/ai/robotSound";
import { CHAT_LANGUAGES } from "../../lib/chat/languageHint";
import { useViewerLanguage } from "../../lib/chat/useViewerLanguage";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useAiStatus } from "../ai/AiStatusPill";

const MODES = [
  { id: "reformuler", label: "Reformuler", icon: "auto_fix_high", hint: "Même sens, plus clair." },
  { id: "raccourcir", label: "Raccourcir", icon: "compress", hint: "Plus court, sans perte." },
  {
    id: "professionnel",
    label: "Professionnel",
    icon: "workspace_premium",
    hint: "Ton soigné, prêt à envoyer.",
  },
  { id: "traduire", label: "Traduire", icon: "translate", hint: "Langue choisie en bas." },
];

export default function ChatAiRobot({ text, onDraft, disabled = false }) {
  const { status } = useAiStatus();
  const [language, setLanguage] = useViewerLanguage();

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const [guide, setGuide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState(true);
  /** Secondes écoulées depuis le début de l'appel : l'attente devient visible. */
  const [elapsed, setElapsed] = useState(0);

  /*
   * L'IA peut mettre plusieurs secondes (mesuré : 1 à 14 s selon le fournisseur et
   * sa charge). Sans repère, l'attente ressemble à une panne : on affiche donc le
   * temps écoulé, sans jamais prétendre que c'est instantané.
   */
  useEffect(() => {
    if (busy.length === 0) {
      setElapsed(0);
      return undefined;
    }

    const startedAt = Date.now();
    setElapsed(0);
    const timer = setInterval(() => {
      setElapsed(Math.round((Date.now() - startedAt) / 1000));
    }, 500);

    return () => clearInterval(timer);
  }, [busy]);

  // Préférence lue au montage (le stockage n'existe pas côté serveur).
  useEffect(() => {
    setSound(readSoundEnabled());
  }, []);

  /*
   * Le son suit le GESTE : réveil quand on ouvre, mise en veille quand on ferme.
   * Il est synthétisé (aucun fichier), très doux, et jamais joué sans ce clic —
   * ce qui respecte aussi la règle des navigateurs sur l'audio automatique.
   */
  function toggleOpen(next) {
    setOpen(next);
    playRobotSound(next ? "wake" : "sleep");
  }

  /** Couper / remettre le son : la préférence est mémorisée pour la prochaine visite. */
  function toggleSound() {
    const next = setSoundEnabled(!sound);
    setSound(next);
    if (next) playRobotSound("wake"); // on confirme par un petit bip
  }

  /*
   * DÉPLACEMENT DU ROBOT (glisser-déposer) — même comportement que sur mobile.
   *
   * Le robot est posé en bas à droite, au-dessus de la zone de saisie. Quand
   * cette place gêne, on le fait glisser : la position est retenue par le
   * navigateur (`localStorage`), il reste donc là où on l'a mis.
   */
  const CLÉ_POSITION = "ibx_ai_robot_pose";
  const [pose, setPose] = useState({ x: 0, y: 0 });
  /**
   * Glissement courant. Objet MUTABLE volontairement : il ne déclenche aucun
   * rendu (seule la position `pose` en déclenche un).
   */
  const [glissement] = useState(() => ({ courant: null, aGlisse: false }));

  // Position relue au montage (le stockage n'existe pas côté serveur).
  useEffect(() => {
    try {
      const brut = window.localStorage.getItem(CLÉ_POSITION);
      if (!brut) return;
      const lu = JSON.parse(brut);
      if (typeof lu?.x === "number" && typeof lu?.y === "number") setPose(lu);
    } catch {
      /* position illisible : on garde la place par défaut */
    }
  }, []);

  function debutGlissement(event) {
    glissement.aGlisse = false;
    glissement.courant = {
      departX: event.clientX,
      departY: event.clientY,
      baseX: pose.x,
      baseY: pose.y,
    };
  }

  function pendantGlissement(event) {
    const courant = glissement.courant;
    if (!courant) return;
    const dx = event.clientX - courant.departX;
    const dy = event.clientY - courant.departY;
    // En deçà de 5 px, c'est un CLIC : le robot reste à sa place.
    if (!glissement.aGlisse && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    glissement.aGlisse = true;
    setPose({ x: courant.baseX + dx, y: courant.baseY + dy });
  }

  function finGlissement(event) {
    const courant = glissement.courant;
    glissement.courant = null;
    if (!courant || !glissement.aGlisse) return;

    const finale = {
      x: courant.baseX + (event.clientX - courant.departX),
      y: courant.baseY + (event.clientY - courant.departY),
    };
    setPose(finale);
    try {
      window.localStorage.setItem(CLÉ_POSITION, JSON.stringify(finale));
    } catch {
      /* stockage refusé : la position reste valable pour la session */
    }
  }

  /** Ouvrir / fermer — SAUF si le clic marque la fin d'un glissement. */
  function clicRobot() {
    if (glissement.aGlisse) {
      glissement.aGlisse = false;
      return;
    }
    toggleOpen(!open);
  }

  const mood = robotMood({
    awake: open,
    busy: busy.length > 0,
    enabled: status?.enabled === true,
    ready: status?.ready === true,
  });

  // Les phrases-guides tournent tant que le panneau est ouvert — et s'arrêtent au
  // survol : la lecture reste maîtrisée.
  useEffect(() => {
    if (!open || paused || busy.length > 0) return undefined;

    const timer = setInterval(() => {
      setGuide((current) => nextGuideIndex(current, CHAT_AI_GUIDE.length));
    }, 6000);

    return () => clearInterval(timer);
  }, [open, paused, busy]);

  async function run(mode) {
    const value = String(text ?? "").trim();
    if (value.length === 0) {
      setNotice({
        type: "error",
        text: "Écrivez d'abord votre message, puis demandez-moi une proposition.",
      });
      return;
    }

    setBusy(mode);
    setNotice(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous pour utiliser l'aide à la rédaction." });
        return;
      }

      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: value,
          mode,
          targetLanguage: mode === "traduire" ? language : null,
          surface: "web",
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Aide à la rédaction indisponible." });
        return;
      }

      const draft = payload.data?.text;
      if (typeof draft !== "string" || draft.length === 0) {
        setNotice({
          type: "info",
          text: payload.data?.reason || "Aucune proposition n'a pu être produite.",
        });
        return;
      }

      onDraft?.(draft);
      setNotice({
        type: "info",
        text: payload.data?.cacheHit
          ? "Proposition servie par le cache : aucun appel payé. Relisez-la avant d'envoyer."
          : "Proposition insérée dans la zone de saisie. Relisez-la avant d'envoyer.",
      });
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy("");
    }
  }

  const intro = capabilityIntro(status);
  const line = CHAT_AI_GUIDE[guide] ?? CHAT_AI_GUIDE[0];
  const toneClass =
    intro.tone === "ready"
      ? "ai-pill--ready"
      : intro.tone === "waiting"
        ? "ai-pill--working"
        : "ai-pill--idle";
  const toneLabel = intro.tone === "ready" ? "IA prête" : intro.tone === "waiting" ? "sans clé" : "IA coupée";

  return (
    <div
      className="ai-robot__dock"
      // Le dock EST la position : le panneau suit donc le robot quand on le glisse.
      style={{ transform: `translate(${pose.x}px, ${pose.y}px)` }}
    >
      {open && (
        <div
          className={`ai-robot__panel is-${mood}`}
          role="dialog"
          aria-label="IBX AI — aide au message"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div className="flex items-center gap-2">
            <span className="ai-robot__panel-name">IBX AI</span>
            <span className={`ai-pill ${toneClass}`}>
              <span className="ai-pill__dot" aria-hidden="true" />
              {toneLabel}
            </span>
            <span className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={toggleSound}
                className={`p-0.5 hover:text-orange-500 ${sound ? "text-gray-400" : "text-gray-300"}`}
                aria-label={sound ? "Couper le son du robot" : "Activer le son du robot"}
                title={
                  sound
                    ? "Son activé — cliquez pour le couper"
                    : "Son coupé — cliquez pour l'activer"
                }
              >
                <span className="material-icons text-base">
                  {sound ? "volume_up" : "volume_off"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => toggleOpen(false)}
                className="p-0.5 text-gray-400 hover:text-gray-600"
                aria-label="Fermer l'aide IA"
              >
                <span className="material-icons text-base">close</span>
              </button>
            </span>
          </div>

          {/*
            La phrase d'état n'apparaît QUE s'il y a quelque chose à faire (IA
            coupée, ou activée sans clé : là, elle dit quoi faire et où).

            Quand tout est prêt, elle est MASQUÉE : « IA prête (deepseek, gemini).
            Ces fonctions sont disponibles dès maintenant. » n'apprend rien à la
            personne, expose des noms techniques et encombre le panneau — le badge
            et les phrases-guides suffisent.
          */}
          {intro.tone !== "ready" && <p className="ai-robot__panel-intro">{intro.text}</p>}

          {/* Phrase-guide qui change : elle dit COMMENT faire, pas seulement « je peux ». */}
          <p key={guide} className="ai-robot__line">
            <span className="material-icons" aria-hidden="true">
              {line.icon}
            </span>
            {line.text}
          </p>

          <div className="grid grid-cols-2 gap-2 mt-3">
            {MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => void run(mode.id)}
                disabled={disabled || busy.length > 0}
                title={mode.hint}
                className="ai-robot__action"
              >
                <span className="material-icons" aria-hidden="true">
                  {mode.icon}
                </span>
                <span className="font-semibold">{busy === mode.id ? "…" : mode.label}</span>
                <span className="ai-robot__action-hint">{mode.hint}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            <span className="text-[10px] uppercase font-bold text-gray-400">Langue</span>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              disabled={disabled || busy.length > 0}
              className="text-[11px] border border-gray-200 rounded-full px-2 py-1 text-gray-600 bg-white"
              aria-label="Langue de traduction"
            >
              {CHAT_LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-gray-400">
              Elle s&apos;applique aussi à la mention « Traduire » des messages reçus.
            </span>
          </div>

          {busy.length > 0 && (
            <p className="mt-2 text-[11px] text-gray-500">
              IBX AI rédige{elapsed > 0 ? `… ${elapsed} s` : "…"}
              {elapsed >= 8
                ? " — le fournisseur met plus de temps que d'habitude, la réponse arrive."
                : ""}
            </p>
          )}

          {notice && (
            <p
              className={`mt-2 text-[11px] ${
                notice.type === "error" ? "text-red-600" : "text-gray-500"
              }`}
            >
              {notice.text}
            </p>
          )}
        </div>
      )}

      {/*
        Le personnage : il DORT au repos (yeux fermés, antenne qui respire), s'éveille
        au clic (yeux allumés + balayage) et s'anime pendant un appel IA.
      */}
      <button
        type="button"
        onClick={clicRobot}
        onPointerDown={debutGlissement}
        onPointerMove={pendantGlissement}
        onPointerUp={finGlissement}
        onPointerCancel={finGlissement}
        className={`ai-robot is-${mood}`}
        style={{ cursor: "grab", touchAction: "none" }}
        title={`${robotMoodLabel(mood)} — cliquez pour ouvrir, glissez pour déplacer`}
        aria-label="IBX AI — aide au message"
        aria-expanded={open}
      >
        <span className="ai-robot__antenna" aria-hidden="true">
          <span className="ai-robot__antenna-tip" />
        </span>
        <span className="ai-robot__head" aria-hidden="true">
          <span className="ai-robot__scan" />
          <span className="ai-robot__face">
            <span className="ai-robot__eye" />
            <span className="ai-robot__eye" />
          </span>
          <span className="ai-robot__mouth" />
        </span>
        <span className="ai-robot__spark" aria-hidden="true">
          <span className="material-icons">auto_awesome</span>
        </span>
      </button>
    </div>
  );
}
