"use client";

import { Home, Activity, Network, Zones } from "../components/delivery/DeliveryHub";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
const Plan=dynamic(()=>import("../components/delivery/Plan"));
const DriverDocumentsPanel = dynamic(() => import("../components/delivery/DriverDocumentsPanel"));
const DriverMissionsPanel = dynamic(() => import("../components/delivery/DriverMissionsPanel"));
const DriverEarningsPanel = dynamic(() => import("../components/delivery/DriverEarningsPanel"));
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";
import { DRIVER_STATUS_LABELS, type DriverStatus } from "../lib/delivery/constants";
import type { DriverMeResponse } from "../lib/delivery/apiTypes";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-orange-100 text-orange-700",
  under_review: "bg-blue-100 text-blue-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  suspended: "bg-red-100 text-red-700",
  expired: "bg-gray-200 text-gray-700",
};

export default function DriverDashboardPage() {
  const [me, setMe] = useState<DriverMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** Sections de l'espace livreur : les documents ont leur propre onglet. */
  const router = useRouter();
  const path = usePathname();
  const tab = path.split("/")[2] || "accueil";
  const setTab = (name: string) =>
    router.push(name === "accueil" ? "/driver-dashboard" : "/driver-dashboard/" + name);

  const load = useCallback(async () => {
    setError("");
    const result = await deliveryApiFetch<DriverMeResponse>("/api/delivery/drivers/me");

    if (result.ok) {
      setMe(result.data);
      setNotFound(false);
      setUnauthorized(false);
    } else if (result.status === 404) {
      setNotFound(true);
      setMe(null);
    } else if (result.status === 401) {
      setUnauthorized(true);
      setMe(null);
    } else {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (
      location.search.includes("missionId=") ||
      ["direct", "missions"].includes(new URLSearchParams(location.search).get("section") ?? "")
    )
      if (tab !== "missions") router.replace("/driver-dashboard/missions" + location.search);
    load();
  }, [load, router, tab]);

  useEffect(()=>{const next=me?.calendar?.next;if(!next)return;
 const timer=setTimeout(()=>void load(),Math.min(2147483647,Math.max(5000,Date.parse(next)-Date.now()+1000)));
 return ()=>clearTimeout(timer)},[me,load]);
 async function toggleAvailability() {
    if (!me) return;
    setBusy(true);
    setError("");
    const result = await deliveryApiFetch<{ updated: string[] }>("/api/delivery/drivers/me", {
      method: "PATCH",
      body: JSON.stringify({ isAvailable: !me.driver.isAvailable }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await load();
  }

  if (loading) {
    return (
      <MainLayout>
        <div className="max-w-4xl mx-auto px-4 py-10">
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Chargement de votre espace livreur…
          </div>
        </div>
      </MainLayout>
    );
  }

  if (unauthorized && !me) {
    return (
      <MainLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-extrabold text-gray-900 mb-3">Connexion requise</h1>
          <p className="text-gray-500 mb-6">Connectez-vous pour accéder à votre espace livreur.</p>
          <Link
            href="/login"
            className="inline-block px-6 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600"
          >
            Se connecter
          </Link>
        </div>
      </MainLayout>
    );
  }

  if (notFound || !me) {
    return (
      <MainLayout>
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          {error && (
            <div className="mb-6 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
              {error}
            </div>
          )}
          <h1 className="text-2xl font-extrabold text-gray-900 mb-3">Aucune candidature livreur</h1>
          <p className="text-gray-500 mb-6">Vous n&apos;avez pas encore de dossier livreur IBXpress.</p>
          <Link
            href="/driver-space"
            className="inline-block px-6 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600"
          >
            Devenir livreur
          </Link>
        </div>
      </MainLayout>
    );
  }

  const { driver, levelDefinition, vehicles } = me;
  const activeVehicle = vehicles.find((vehicle) => vehicle.isActive) ?? vehicles[0] ?? null;

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">IBXpress Livraison</h1>
            <a href="/trust?context=mission" className="text-sm font-semibold text-orange-700 hover:underline">Règlements applicables aux missions</a>
            <p className="text-gray-500 text-sm">
              {driver.fullName} · Niveau {driver.level}
            </p>
          </div>
          <span
            className={`inline-block text-xs font-bold px-3 py-1.5 rounded-full ${
              STATUS_STYLES[driver.status] ?? "bg-gray-100 text-gray-600"
            }`}
          >
            {DRIVER_STATUS_LABELS[driver.status as DriverStatus] ?? driver.status}
          </span>
        </div>

        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
            {error}
          </div>
        )}

        {driver.reviewNote && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
            Message d&apos;IBXpress : {driver.reviewNote}
          </div>
        )}

        {!me.activeForMissions && (
          <div className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">
            Votre compte n&apos;est pas encore approuvé : aucune mission ne peut vous être proposée.
            IBXpress examine votre dossier et vos documents.
          </div>
        )}

        <div className="flex gap-1 bg-gray-100 rounded-2xl p-1 overflow-x-auto">
          {[
            { id: "accueil", label: "Accueil", icon: "dashboard" },
            { id: "missions", label: "Missions", icon: "delivery_dining" },

            { id: "gains", label: "Gains", icon: "payments" },
            { id: "messages", label: "Messages", icon: "chat" },
            { id: "documents", label: "Documents", icon: "folder" },
            {id:"disponibilites",label:"Disponibilités",icon:"schedule"},
            { id: "profil", label: "Profil", icon: "person" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => (item.id === "messages" ? location.assign("/messages") : setTab(item.id))}
              className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-1 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                tab === item.id
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              <span className="material-icons text-base" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
              {item.id === "profil" && me.missingDocuments.length > 0 && (
                <span className="text-[10px] font-extrabold bg-orange-500 text-white px-1.5 py-0.5 rounded-full">
                  {me.missingDocuments.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab === "accueil" && <Home me={me} go={setTab} toggle={toggleAvailability} busy={busy} />}
        {tab==="disponibilites"&&<Plan reload={load}/>}
        {tab === "zones" && <Zones me={me} reload={load} />}
        {tab === "partenaires" && <Network />}
        {tab === "performances" && <Activity me={me} />}
        {tab === "profil" && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">Niveau</p>
                <p className="text-xl font-extrabold text-gray-900">
                  {levelDefinition
                    ? `${levelDefinition.level} · ${levelDefinition.name}`
                    : `Niveau ${driver.level}`}
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  {levelDefinition
                    ? `Colis jusqu'à ${levelDefinition.maxParcelValue.toLocaleString("fr-FR")} ${
                        levelDefinition.currency ?? "XOF"
                      } · ${levelDefinition.maxActiveDeliveries} mission(s) simultanée(s)`
                    : "Niveau attribué par IBXpress"}
                </p>
              </div>

              <Activity me={me} />

              <div className="bg-white rounded-2xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">Disponibilité</p>
                <p className="text-xl font-extrabold text-gray-900">
                  {driver.isAvailable ? "Disponible" : "Indisponible"}
                </p>
                <button
                  type="button"
                  onClick={toggleAvailability}
                  disabled={busy}
                  className="mt-2 text-xs font-bold px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 hover:bg-orange-100 disabled:opacity-50"
                >
                  {driver.isAvailable ? "Me rendre indisponible" : "Me rendre disponible"}
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 p-6">
              <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="material-icons text-orange-500 text-xl" aria-hidden="true">
                  two_wheeler
                </span>
                Mon véhicule
              </h2>
              {activeVehicle ? (
                <p className="text-sm text-gray-700">
                  {activeVehicle.vehicleType}
                  {activeVehicle.brand ? ` · ${activeVehicle.brand}` : ""}
                  {activeVehicle.model ? ` ${activeVehicle.model}` : ""}
                  {activeVehicle.plateNumber ? ` · ${activeVehicle.plateNumber}` : ""}
                  {activeVehicle.capacityWeightKg !== null
                    ? ` · ${activeVehicle.capacityWeightKg} kg`
                    : ""}
                </p>
              ) : (
                <p className="text-sm text-gray-500">Aucun véhicule enregistré.</p>
              )}
              <p className="text-xs text-gray-400 mt-2">
                Les informations de véhicule se modifient depuis la page de candidature.
              </p>
            </div>
          </>
        )}

        {(tab === "missions" || driver.activeDeliveries > 0) && (
          <div hidden={tab !== "missions"}>
            <DriverMissionsPanel
              owner={driver.userId} tours={me.calendar?.tours}
              trackingOnly={tab !== "missions"}
              onActivity={load}
            />
          </div>
        )}

        {tab === "documents" && (
          <DriverDocumentsPanel
            documents={me.documents}
            canUpload={me.canUploadDocuments}
            onChanged={load}
          />
        )}

        {tab === "gains" && (
          <>
            <Activity me={me} gains />
            <DriverEarningsPanel />
          </>
        )}
      </div>
    </MainLayout>
  );
}
