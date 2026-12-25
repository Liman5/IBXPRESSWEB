import React, { useEffect, useState } from "react";
import { getAccessToken } from "../../../lib/delivery/clientApi";
import s from "./work.module.css";
type Source = { id: string; label: string; folder: string };
const groups: Record<string, string> = {
  "launch/originals": "Illustrations originales",
  "launch/posters": "Affiches 1080 × 2400",
  "studio/webp": "Décors optimisés",
  "studio/originals": "Planches sources",
};
export default function Archive({
  files,
  copy,
}: {
  files: Source[];
  copy: (source: Source) => void;
}) {
  const [id, choose] = useState(""),
    [url, show] = useState(""),
    [query, search] = useState(""),
    [err, say] = useState("");
  const selected = files.find((f) => f.id === id);
  useEffect(() => {
    show("");
    say("");
    if (!id) return;
    const ctrl = new AbortController();
    let local = "";
    void (async () => {
      const token = await getAccessToken();
      const r = await fetch("/api/admin/appearance?archive=" + id, {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!r.ok) throw Error("Impossible de lire cet original.");
      const blob = await r.blob();
      if (!ctrl.signal.aborted) {
        local = URL.createObjectURL(blob);
        show(local);
      }
    })().catch((e) => {
      if (!ctrl.signal.aborted) say(e.message);
    });
    return () => {
      ctrl.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [id]);
  if (!files.length) return null;
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) choose("");
      }}
    >
      <summary>Archives privées · {files.length} images</summary>
      <div className={s.group}>
        <div>
          <label>
            Rechercher dans les archives
            <input value={query} onChange={(e) => search(e.target.value)} />
          </label>
          <select
            size={9}
            value={id}
            aria-label="Original privé"
            onChange={(e) => choose(e.target.value)}
            style={{ width: "100%" }}
          >
            {Object.entries(groups).map(([key, title]) => (
              <optgroup key={key} label={title}>
                {files
                  .filter(
                    (f) =>
                      f.folder === key &&
                      f.label.toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          {selected && url ? (
            <>
              <img
                alt={selected.label}
                src={url}
                style={{ maxHeight: 230, width: "100%", objectFit: "contain" }}
              />
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Créer une version WebP accessible aux clients pour " +
                        selected.label +
                        " ? L’original reste privé.",
                    )
                  )
                    copy(selected);
                }}
              >
                Utiliser une copie optimisée
              </button>
            </>
          ) : (
            err ||
            (selected
              ? "Chargement…"
              : "Choisissez une source pour la prévisualiser.")
          )}
        </div>
      </div>
    </details>
  );
}
