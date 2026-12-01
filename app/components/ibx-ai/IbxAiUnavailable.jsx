/**
 * IBXpress – IBX AI : écran d'indisponibilité (phase 0).
 *
 * Affiché quand le drapeau serveur `IBX_AI_WORKSPACE_ENABLED` est explicitement
 * désactivé. Composant SANS état ni effet : il peut être rendu par le serveur et
 * ne charge aucun code d'IA.
 */

import Link from "next/link";

import { IBX_AI_DISABLED_MESSAGE } from "../../lib/ibx-ai/flags";

export default function IbxAiUnavailable() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="rounded-3xl border border-gray-100 bg-white p-8 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50">
          <span className="material-icons text-[24px] text-orange-500" aria-hidden="true">
            hourglass_top
          </span>
        </span>

        <h1 className="mt-4 text-lg font-extrabold text-gray-900">IBX AI est indisponible</h1>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-gray-500">
          {IBX_AI_DISABLED_MESSAGE}
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <Link
            href="/profile"
            className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-orange-600"
          >
            <span className="material-icons text-base" aria-hidden="true">
              person
            </span>
            Retour à mon profil
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-bold text-gray-700 transition-colors hover:border-orange-200 hover:text-orange-600"
          >
            Accueil IBXpress
          </Link>
        </div>
      </div>
    </div>
  );
}
