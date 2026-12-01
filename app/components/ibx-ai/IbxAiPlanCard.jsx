"use client";

/**
 * IBXpress – IBX AI : carte « Plan & abonnement ».
 *
 * Affiche UNIQUEMENT ce que le serveur a renvoyé (`/api/ibx-ai/subscription`) :
 * nom du plan, prix mensuel, statut effectif, échéance et quotas PRÉVUS.
 *
 * Aucun décompte, aucun crédit consommé, aucun paiement : la phase 1 pose les
 * droits d'accès, pas encore la facturation. La mention le dit explicitement.
 */

const STATUS_LABELS = {
  active: "Actif",
  past_due: "Échéance dépassée (grâce)",
  cancelled: "Résilié",
  expired: "Expiré",
  paused: "Suspendu",
  none: "Aucun abonnement",
};

const STATUS_STYLES = {
  active: "bg-green-50 text-green-700",
  past_due: "bg-orange-50 text-orange-700",
  cancelled: "bg-gray-100 text-gray-600",
  expired: "bg-red-50 text-red-700",
  paused: "bg-amber-50 text-amber-700",
  none: "bg-gray-100 text-gray-600",
};

function formatXof(value) {
  if (value === null || value === undefined) return "—";
  if (value === 0) return "Gratuit";
  return `${Number(value).toLocaleString("fr-FR")} FCFA / mois`;
}

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

/** Pastille compacte pour l'en-tête de l'atelier. */
export function IbxAiPlanChip({ planName, status }) {
  if (!planName) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-200 bg-white px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-orange-700">
      <span className="material-icons text-[11px]" aria-hidden="true">
        workspace_premium
      </span>
      {planName}
      {status && status !== "active" ? (
        <span className="text-[8px] font-bold text-gray-400">· {STATUS_LABELS[status] ?? status}</span>
      ) : null}
    </span>
  );
}

export default function IbxAiPlanCard({ access, loading, error }) {
  if (loading) {
    return (
      <div className="animate-pulse rounded-2xl border border-gray-100 bg-gray-50/60 p-3">
        <div className="h-3 w-32 rounded-full bg-gray-100" />
        <div className="mt-2 h-3 w-48 rounded-full bg-gray-100" />
      </div>
    );
  }

  if (error) {
    return (
      <p className="rounded-2xl border border-amber-100 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
        Plan IBX AI momentanément indisponible : {error}
      </p>
    );
  }

  if (!access || !access.plan) {
    return (
      <p className="rounded-2xl border border-gray-100 bg-gray-50/60 px-3 py-2 text-[11px] text-gray-500">
        Aucun plan IBX AI n&apos;est configuré pour votre compte pour le moment.
      </p>
    );
  }

  const { plan, status, hasAccess, inGrace, endsAt } = access;
  const end = formatDate(endsAt);

  return (
    <div className="rounded-2xl border border-gray-100 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-extrabold text-gray-900">
          <span className="material-icons text-[16px] text-orange-500" aria-hidden="true">
            workspace_premium
          </span>
          {plan.name}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
            STATUS_STYLES[status] ?? STATUS_STYLES.none
          }`}
        >
          {STATUS_LABELS[status] ?? status}
        </span>
        <span className="ml-auto text-[11px] font-bold text-gray-700">
          {formatXof(plan.priceXofMonth)}
        </span>
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[10.5px] sm:grid-cols-4">
        <div>
          <dt className="text-gray-400">Crédits prévus / mois</dt>
          <dd className="font-bold text-gray-700">
            {plan.monthlyCredits > 0 ? plan.monthlyCredits : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-gray-400">Limite / jour</dt>
          <dd className="font-bold text-gray-700">
            {plan.dailyRequestLimit > 0 ? plan.dailyRequestLimit : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-gray-400">Échéance</dt>
          <dd className="font-bold text-gray-700">{end ?? "sans échéance"}</dd>
        </div>
        <div>
          <dt className="text-gray-400">Grâce</dt>
          <dd className="font-bold text-gray-700">
            {plan.graceDays > 0 ? `${plan.graceDays} j` : "aucune"}
          </dd>
        </div>
      </dl>

      {inGrace ? (
        <p className="mt-2 text-[10.5px] font-semibold text-orange-700">
          Votre échéance est dépassée : vos accès restent ouverts pendant la période de grâce.
        </p>
      ) : null}

      {!hasAccess ? (
        <p className="mt-2 text-[10.5px] font-semibold text-red-600">
          Aucun accès IBX AI actif sur ce compte : les fonctionnalités restent fermées.
        </p>
      ) : null}

      <p className="mt-2 text-[10px] leading-4 text-gray-400">
        Crédits et prix sont <strong>provisoires</strong> et modifiables par l&apos;administration.
        Aucun paiement ni prélèvement n&apos;est activé à ce stade.
      </p>
    </div>
  );
}
