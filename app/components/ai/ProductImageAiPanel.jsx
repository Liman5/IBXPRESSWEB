"use client";

/**
 * IBXpress – AMÉLIORATION IA D'UNE PHOTO PRODUIT (panneau vendeur autonome).
 *
 * CE QUE FAIT LA PERSONNE
 *   1. elle choisit une photo de son produit (celle qu'elle vient d'envoyer, ou une autre) ;
 *   2. elle choisit le fond : blanc uni, noir uni, ou « garder le fond » ;
 *   3. elle lance l'amélioration — un effet « génération en cours » s'affiche ;
 *   4. elle COMPARE la proposition avec sa photo, puis garde ou écarte.
 *
 * LES LIMITES, DITES ET TENUES
 *   * la photo d'origine n'est JAMAIS modifiée ni supprimée ;
 *   * la proposition n'est pas publiée : elle reste invisible aux acheteurs tant
 *     que la personne n'a pas choisi de la garder ;
 *   * elle porte toujours la mention « retouchée par IA » (imposée en base) ;
 *   * l'IA ne modifie pas le produit : la consigne l'interdit explicitement.
 *
 * Le composant est autonome : il se branche avec une seule ligne sur la page
 * produit, sans dépendre du reste de l'écran.
 */

import { useCallback, useRef, useState } from "react";

import { getAccessToken } from "../../lib/delivery/clientApi";
import AiStatusPill, { AiWorkingBadge, useAiStatus } from "./AiStatusPill";
import AiCapabilityCarousel from "./AiCapabilityCarousel";

/** Types acceptés et taille maximale côté navigateur (le serveur revérifie). */
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 4 * 1024 * 1024;

const BACKGROUNDS = [
  { id: "white", label: "Fond blanc" },
  { id: "black", label: "Fond noir" },
  { id: "none", label: "Garder le fond" },
];

/** Lit un fichier image en base64 (sans l'en-tête data:URL). */
function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : "");
    };
    reader.readAsDataURL(file);
  });
}

export default function ProductImageAiPanel({ productId, disabled = false, onApplied }) {
  const { status } = useAiStatus();
  const fileRef = useRef(null);

  const [source, setSource] = useState(null);
  const [background, setBackground] = useState("white");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [keptId, setKeptId] = useState(null);

  const aiReady = status?.enabled === true && (status?.providers ?? []).length > 0;
  const enhanceAvailable =
    (status?.tasks ?? []).find((item) => item.task === "image_enhance")?.available !== false;

  const pickFile = useCallback(async (file) => {
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setNotice({ type: "error", text: "Format non pris en charge : JPEG, PNG ou WebP." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setNotice({ type: "error", text: "Photo trop lourde (4 Mo maximum)." });
      return;
    }

    try {
      const dataBase64 = await readAsBase64(file);
      setSource({ mimeType: file.type, dataBase64, previewUrl: URL.createObjectURL(file) });
      setProposal(null);
      setKeptId(null);
      setNotice(null);
    } catch (error) {
      setNotice({ type: "error", text: error.message ?? "Photo illisible." });
    }
  }, []);

  async function improve() {
    if (!source || !productId) {
      setNotice({ type: "error", text: "Choisissez d'abord une photo." });
      return;
    }

    setBusy(true);
    setNotice({ type: "info", text: "L'IA prépare votre visuel : cela peut prendre quelques secondes…" });
    try {
      const token = await getAccessToken();
      if (!token) {
        setNotice({ type: "error", text: "Connectez-vous pour utiliser l'amélioration IA." });
        return;
      }

      const response = await fetch("/api/ai/product-image", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "improve",
          productId,
          background,
          instructions: instructions.trim().length > 0 ? instructions.trim() : null,
          image: { mimeType: source.mimeType, dataBase64: source.dataBase64 },
          surface: "web",
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Amélioration impossible." });
        return;
      }

      const data = payload.data ?? {};
      if (!data.proposal) {
        setNotice({ type: "error", text: data.reason || "Aucune proposition n'a pu être produite." });
        return;
      }

      setProposal(data);
      setNotice({
        type: "info",
        text: "Proposition prête. Comparez : votre photo d'origine est intacte.",
      });
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  /**
   * Décision du vendeur : garder la proposition (elle rejoint la galerie) ou
   * l'écarter (elle est supprimée du stockage). La photo d'origine, elle, n'est
   * jamais touchée — c'est le serveur qui le garantit.
   */
  async function decide(action) {
    const mediaId = proposal?.proposal?.mediaId;
    if (!mediaId) return;

    setBusy(true);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/ai/product-image-apply", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId, action, makeMain: true }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setNotice({ type: "error", text: payload?.error || "Décision impossible." });
        return;
      }

      const message = payload.data?.message || "C'est enregistré.";
      const media = payload.data?.media ?? null;

      if (action === "discard") {
        setProposal(null);
        setNotice({ type: "info", text: message });
        onApplied?.(null);
        return;
      }

      setKeptId(mediaId);
      setNotice({ type: "success", text: message });
      onApplied?.(media);
    } catch {
      setNotice({ type: "error", text: "Serveur injoignable." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
            <span className="material-icons text-base text-orange-500" aria-hidden="true">
              auto_awesome
            </span>
            Améliorer la photo avec l&apos;IA
          </h3>
          <p className="text-[11px] text-gray-500 max-w-xl mt-1">
            Fond blanc ou noir uni, éclairage et netteté : votre photo d&apos;origine reste intacte.
            La proposition n&apos;est visible par les acheteurs que si vous la gardez, et elle porte
            toujours la mention « retouchée par IA ».
          </p>
        </div>
        <AiStatusPill status={status} task="image_enhance" />
      </div>

      {/* Suggestions tournantes : ce que l'IA sait faire ici, et son état réel. */}
      <div className="mb-4">
        <AiCapabilityCarousel status={status} context="product" compact />
      </div>

      {!aiReady && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-[11px] text-gray-600 mb-4">
          L&apos;état ci-dessus est réel : l&apos;IA s&apos;active et se coupe depuis
          <strong> /admin &gt; Centre de contrôle IA</strong> (interrupteur général et par fonction).
        </div>
      )}

      {notice && (
        <p
          className={`text-[11px] rounded-xl border p-3 mb-4 ${
            notice.type === "error"
              ? "bg-red-50 border-red-200 text-red-700"
              : notice.type === "success"
                ? "bg-green-50 border-green-200 text-green-700"
                : "bg-orange-50 border-orange-200 text-orange-700"
          }`}
        >
          {notice.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED_TYPES.join(",")}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void pickFile(file);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={disabled || busy}
          className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:border-orange-300 hover:text-orange-600 disabled:opacity-50"
        >
          {source ? "Changer de photo" : "Choisir une photo"}
        </button>

        <select
          value={background}
          onChange={(event) => setBackground(event.target.value)}
          disabled={disabled || busy}
          className="px-3 py-2 rounded-xl border border-gray-200 text-xs text-gray-700"
        >
          {BACKGROUNDS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <input
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          disabled={disabled || busy}
          placeholder="Précision (facultatif) : « vue de face », « ombre douce »…"
          className="flex-1 min-w-48 border border-gray-200 rounded-xl px-3 py-2 text-xs"
          maxLength={200}
        />

        <button
          type="button"
          onClick={improve}
          disabled={disabled || busy || !source || !aiReady || !enhanceAvailable}
          className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold disabled:opacity-50"
        >
          {busy ? "Amélioration…" : "Améliorer avec l'IA"}
        </button>
      </div>

      {busy && (
        <div className="mt-4">
          <AiWorkingBadge label="Génération du visuel" />
          <div className="mt-3 ai-glass ai-gradient-ring rounded-2xl border border-orange-100 bg-orange-50/40 h-40 flex items-center justify-center">
            <span className="ai-shimmer" aria-hidden="true" />
            <span className="text-[11px] text-orange-700 relative">
              L&apos;IA détoure le produit et refait le fond…
            </span>
          </div>
        </div>
      )}

      {source && proposal?.proposal && !busy && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <figure className="rounded-2xl border border-gray-100 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={source.previewUrl} alt="Photo d'origine" className="w-full h-40 object-cover" />
            <figcaption className="px-3 py-2 text-[11px] text-gray-500">
              Votre photo d&apos;origine (inchangée)
            </figcaption>
          </figure>

          <figure
            className={`rounded-2xl border overflow-hidden ${
              keptId === proposal.proposal.mediaId ? "border-green-300" : "border-orange-200"
            }`}
          >
            {proposal.proposal.publicUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={proposal.proposal.publicUrl}
                alt="Proposition générée par l'IA"
                className="w-full h-40 object-cover"
              />
            ) : (
              <div className="w-full h-40 bg-gray-50 flex items-center justify-center text-[11px] text-gray-400">
                Aperçu indisponible
              </div>
            )}
            <figcaption className="px-3 py-2 text-[11px] text-gray-500">
              {proposal.proposal.disclosure}
            </figcaption>
          </figure>
        </div>
      )}

      {proposal?.proposal && !busy && (
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button
            type="button"
            onClick={() => decide("keep")}
            disabled={busy || keptId === proposal.proposal.mediaId}
            className="px-4 py-2 rounded-xl bg-green-600 text-white text-xs font-bold disabled:opacity-50"
          >
            {keptId === proposal.proposal.mediaId ? "Visuel retenu" : "Garder ce visuel"}
          </button>
          <button
            type="button"
            onClick={() => decide("discard")}
            disabled={busy}
            className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 disabled:opacity-50"
          >
            Écarter la proposition
          </button>
          <span className="text-[11px] text-gray-400">
            Écarter supprime le visuel généré ; votre photo, elle, reste en place.
          </span>
        </div>
      )}
    </div>
  );
}
