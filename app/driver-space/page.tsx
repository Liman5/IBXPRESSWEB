"use client";

/**
 * IBXpress – Livraison : « Devenir livreur » (§8).
 *
 * Page publique qui présente le parcours, puis :
 *  - invite à se connecter si l'utilisateur n'a pas de session ;
 *  - affiche le formulaire de candidature et le dépôt de documents une fois
 *    connecté, avec le statut réel renvoyé par le serveur.
 *
 * Aucune donnée n'est simulée : sans session, rien n'est écrit.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import { useAuth } from "../lib/AuthContext";
import DriverApplicationForm from "../components/delivery/DriverApplicationForm";
import DriverDocumentsPanel from "../components/delivery/DriverDocumentsPanel";
import { deliveryApiFetch, formatApiDetails } from "../lib/delivery/clientApi";
import { DRIVER_STATUS_LABELS, type DriverStatus } from "../lib/delivery/constants";
import { DRIVER_ONBOARDING_STEPS } from "../lib/delivery/driverWorkflow";
import type { CatalogCountry, DriverMeResponse } from "../lib/delivery/apiTypes";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-orange-100 text-orange-700",
  under_review: "bg-blue-100 text-blue-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  suspended: "bg-red-100 text-red-700",
  expired: "bg-gray-200 text-gray-700",
};

export default function DriverSpacePage() {
  const { user, loading: authLoading } = useAuth() || {};

  const [countries, setCountries] = useState<CatalogCountry[]>([]);
  const [me, setMe] = useState<DriverMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");

    const catalog = await deliveryApiFetch<{ countries: CatalogCountry[] }>(
      "/api/delivery/catalog",
    );
    if (catalog.ok) setCountries(catalog.data.countries);

    const result = await deliveryApiFetch<DriverMeResponse>("/api/delivery/drivers/me");
    if (result.ok) {
      setMe(result.data);
    } else if (result.status !== 401 && result.status !== 404) {
      setError(`${result.error} ${formatApiDetails(result.details)}`.trim());
      setMe(null);
    } else {
      setMe(null);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    load();
  }, [authLoading, load]);

  const status = me?.driver.status ?? null;

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="text-center mb-10">
          <div className="w-16 h-16 bg-orange-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <span className="material-icons text-orange-500 text-3xl" aria-hidden="true">
              delivery_dining
            </span>
          </div>
          <h1 className="text-3xl font-extrabold text-gray-900 mb-2">Livrer avec IBXpress</h1>
          <p className="text-gray-500">
            Réseau de livreurs indépendants et vérifiés. Vous choisissez vos missions, IBXpress
            vérifie votre dossier.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
          {DRIVER_ONBOARDING_STEPS.slice(0, 3).map((step) => (
            <div key={step.id} className="bg-white rounded-2xl border border-gray-100 p-5">
              <p className="text-sm font-bold text-gray-900 mb-1">{step.label}</p>
              <p className="text-xs text-gray-500">
                Étape du parcours d&apos;inscription, validée par IBXpress.
              </p>
            </div>
          ))}
        </div>

        {error && (
          <div className="mb-6 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
            {error}
          </div>
        )}

        {authLoading || loading ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-500">
            Chargement…
          </div>
        ) : !user ? (
          <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-8 text-center">
            <h2 className="text-xl font-extrabold text-gray-900 mb-2">
              Connectez-vous pour candidater
            </h2>
            <p className="text-gray-500 text-sm mb-6">
              Votre candidature est rattachée à votre compte IBXpress : c&apos;est ce qui protège
              vos documents et permet de suivre la vérification.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/login"
                className="px-6 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors"
              >
                Se connecter
              </Link>
              <Link
                href="/register"
                className="px-6 py-3 border-2 border-gray-200 text-gray-700 font-bold rounded-xl hover:bg-gray-50 transition-colors"
              >
                Créer un compte
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {status && (
              <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-gray-500">Statut de votre dossier livreur</p>
                  <p className="text-lg font-extrabold text-gray-900">
                    {DRIVER_STATUS_LABELS[status as DriverStatus] ?? status}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-bold px-3 py-1 rounded-full ${
                      STATUS_STYLES[status] ?? "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {status}
                  </span>
                  <Link
                    href="/driver-dashboard"
                    className="inline-block text-sm font-bold px-4 py-2 rounded-xl bg-orange-500 text-white hover:bg-orange-600"
                  >
                    Mon espace livreur (missions, gains, documents)
                  </Link>
                </div>
              </div>
            )}

            {me?.driver.reviewNote && (status === "rejected" || status === "suspended") && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-sm text-red-700">
                Message d&apos;IBXpress : {me.driver.reviewNote}
              </div>
            )}

            <DriverApplicationForm
              initialDriver={me?.driver ?? null}
              countries={countries}
              disabled={status !== null && !me?.canSubmitApplication}
              onSubmitted={load}
            />

            {me && (
              <DriverDocumentsPanel
                documents={me.documents}
                canUpload={me.canUploadDocuments}
                onChanged={load}
              />
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
