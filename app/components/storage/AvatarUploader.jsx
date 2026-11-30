"use client";

/**
 * IBXpress – Photo de profil (remplace l'ancien affichage statique / champ URL).
 *
 * Le fichier est envoyé dans le bucket public Cloudflare R2
 * (`avatars/{userId}/…`) puis enregistré côté serveur dans `profiles.avatar_url`
 * via `POST /api/profile/avatar`. Les initiales servent de repli.
 */

import { useRef, useState } from "react";

import { uploadToStorage } from "../../lib/storage/clientUpload";

const MAX_BYTES = 4 * 1024 * 1024;

export default function AvatarUploader({
  url,
  initials,
  name,
  size = 80,
  onUploaded,
  onRefresh,
}) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [failed, setFailed] = useState(false);
  const [retried, setRetried] = useState(false);

  const shown = preview || url || "";

  /**
   * Si l'image ne se charge plus (URL expirée, bucket non public…), on demande une
   * URL fraîche au serveur UNE seule fois, puis on affiche un message clair au lieu
   * d'un cadre vide.
   */
  async function handleImageError() {
    setFailed(true);
    if (retried || !onRefresh) return;
    setRetried(true);

    const fresh = await onRefresh();
    if (fresh) {
      setPreview(fresh);
      setFailed(false);
    }
  }

  async function handleFile(file) {
    setError("");

    if (file.size > MAX_BYTES) {
      setError(
        `Photo trop lourde : ${(file.size / (1024 * 1024)).toFixed(1)} Mo (maximum 4 Mo).`,
      );
      return;
    }

    setBusy(true);
    const result = await uploadToStorage({
      file,
      scope: "profile_avatar",
      registerPath: "/api/profile/avatar",
    });
    setBusy(false);

    if (!result.ok) {
      setError(result.reason || "Envoi de la photo impossible.");
      return;
    }

    if (result.publicUrl) setPreview(result.publicUrl);
    if (onUploaded) onUploaded(result.publicUrl ?? null);
  }

  return (
    <div className="flex flex-col items-center gap-2 shrink-0">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFile(file);
        }}
      />

      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        title="Changer ma photo de profil"
        className="relative rounded-2xl overflow-hidden bg-orange-100 text-orange-600 flex items-center justify-center text-3xl font-extrabold hover:bg-orange-200 transition-colors"
        style={{ width: size, height: size }}
      >
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shown}
            alt={name || "Photo de profil"}
            className="w-full h-full object-cover"
            onError={() => void handleImageError()}
          />
        ) : (
          initials
        )}
        <span
          className="absolute bottom-0 right-0 bg-orange-600 border-2 border-white rounded-full flex items-center justify-center"
          style={{ width: 26, height: 26 }}
        >
          <span className="material-icons text-white" style={{ fontSize: "14px" }}>
            {busy ? "hourglass_top" : "photo_camera"}
          </span>
        </span>
      </button>

      <span className="text-[11px] text-gray-500">
        {busy ? "Envoi…" : "Changer la photo"}
      </span>
      {failed && !preview && (
        <span className="text-[11px] text-red-600 font-semibold max-w-[140px] text-center">
          Photo indisponible. Vérifiez le domaine public du stockage, puis
          <span className="underline"> /api/storage/diagnose</span>.
        </span>
      )}
      {error && <span className="text-[11px] text-red-600 font-semibold max-w-[160px] text-center">{error}</span>}
    </div>
  );
}
