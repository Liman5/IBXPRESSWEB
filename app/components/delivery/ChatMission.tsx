"use client";
import { useEffect, useState } from "react";
import { deliveryApiFetch } from "../../lib/delivery/clientApi";
import type { DriverMissionsResponse } from "../../lib/delivery/apiTypes";
export default function ChatMission({ sellerId }: { sellerId: string }) {
  const [reference, set] = useState("");
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("delivery");
    if (!id || !sellerId) return;
    let alive = true;
    void deliveryApiFetch<DriverMissionsResponse>("/api/delivery/driver/missions").then((r) => {
      if (!alive || !r.ok) return;
      const m = r.data.active.find((v) => v.mission.id === id && v.mission.sellerId === sellerId);
      if (m) set(m.mission.orderId.slice(0, 8));
    });
    return () => {
      alive = false;
    };
  }, [sellerId]);
  return reference ? (
    <a
      className="block rounded-xl bg-orange-50 p-3 font-bold text-slate-900"
      href="/driver-dashboard/missions"
    >
      Livraison · commande #{reference} · Revenir aux missions →
    </a>
  ) : null;
}
