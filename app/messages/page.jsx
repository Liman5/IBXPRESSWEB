"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import MainLayout from "../components/layout/MainLayout";
import ChatWorkspace from "../components/chat/ChatWorkspace";
import { useAuth } from "../lib/AuthContext";

/**
 * IBXpress – « Messages » : la messagerie marketplace (acheteur ↔ vendeur).
 *
 * Cet écran sert aux DEUX côtés : le serveur renvoie les fils où l'utilisateur
 * est acheteur ET ceux où il est vendeur (voir `listConversations`). Un vendeur
 * qui ouvre cette page voit donc les conversations de ses clients.
 *
 * `?c=<conversationId>` ouvre directement un fil — c'est le lien utilisé par le
 * tableau de bord vendeur (« Contacter le client »).
 */

function MessagesContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth() || {};
  const userId = user?.uid ?? user?.id ?? null;
  const target = searchParams.get("c");

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <span className="material-icons text-5xl text-orange-300" aria-hidden="true">
          forum
        </span>
        <h1 className="text-xl font-extrabold text-gray-900 mt-3">Connectez-vous pour discuter</h1>
        <p className="text-sm text-gray-500 mt-2">
          Vos conversations avec les vendeurs et vos clients sont liées à votre compte.
        </p>
        <Link
          href="/login"
          className="inline-block mt-4 px-5 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-colors text-sm"
        >
          Se connecter
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6">
      <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2 mb-4">
        <span className="material-icons text-orange-500" aria-hidden="true">
          forum
        </span>
        Messages
      </h1>
      <Link href="/trust/mediation" className="inline-block mb-3 font-semibold text-orange-700">Mes médiations</Link>
      <Link href="/trust?context=chat" className="inline-block mb-3 ml-3 text-sm underline">Règles de messagerie</Link>

      {/* La clé remonte l'espace de messagerie quand le fil demandé change :
          l'ouverture depuis un lien repart donc proprement sur ce fil. */}
      <ChatWorkspace key={target ?? "all"} currentUserId={userId} initialConversationId={target} />
    </div>
  );
}

export default function MessagesPage() {
  return (
    <MainLayout>
      <Suspense
        fallback={
          <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6">
            <div className="h-8 w-40 bg-gray-200 rounded-lg animate-pulse" />
            <div className="mt-4 h-[70vh] bg-white rounded-2xl border border-gray-100" />
          </div>
        }
      >
        <MessagesContent />
      </Suspense>
    </MainLayout>
  );
}
