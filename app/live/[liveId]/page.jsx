"use client";

/**
 * IBXpress – Live shopping : page d'un live (plein écran).
 *
 * Le rendu vit dans `components/live/LiveStage` — le MÊME composant que le fil
 * vertical `/live` : une seule mise en page à maintenir, un seul comportement.
 */

import { useParams } from "next/navigation";

import LiveStage from "../../components/live/LiveStage";

export default function LiveViewerPage() {
  const params = useParams();
  const liveId = typeof params?.liveId === "string" ? params.liveId : "";

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-black">
      <LiveStage liveId={liveId} />
    </div>
  );
}
