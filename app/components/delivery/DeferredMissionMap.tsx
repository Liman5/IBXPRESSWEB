"use client";
import dynamic from "next/dynamic";
import { useState, type ComponentProps } from "react";
const MapPanel = dynamic(() => import("./MissionMapPanel"), {
  ssr: false,
  loading: () => <p role="status">Chargement de la carte…</p>,
});
export default function DeferredMissionMap(props: ComponentProps<typeof MapPanel>) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-3">
      <button
        type="button"
        aria-expanded={open}
        className="rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-900"
        onClick={() => setOpen(!open)}
      >
        {open ? "Masquer la carte" : "Afficher le trajet sur la carte"}
      </button>
      {open && <MapPanel {...props} />}
    </div>
  );
}
