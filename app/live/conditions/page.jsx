"use client";

/**
 * IBXpress – Live shopping : conditions du live.
 *
 * Page PUBLIQUE de référence : le vendeur comme le spectateur peuvent la
 * consulter avant de diffuser ou de participer. Le vendeur doit l'accepter
 * explicitement dans la régie avant de démarrer.
 *
 * Aucune donnée n'est demandée ici : c'est un texte de règles.
 */

import Link from "next/link";

const RULES = [
  {
    icon: "verified_user",
    title: "Vendeur vérifié uniquement",
    text: "Seul un compte vendeur vérifié par IBXpress peut ouvrir un live. Un compte suspendu ne peut pas diffuser.",
  },
  {
    icon: "inventory_2",
    title: "Produits réels, prix et stock exacts",
    text: "Le produit présenté doit appartenir à votre boutique. Le prix et le stock affichés viennent de la base : aucune annonce trompeuse.",
  },
  {
    icon: "block",
    title: "Contenus interdits",
    text: "Aucune violence, nudité, drogue, arme, contrefaçon ni produit illégal. Aucun contenu choquant, y compris en arrière-plan.",
  },
  {
    icon: "sentiment_satisfied",
    title: "Respect des participants",
    text: "Pas d'insulte, de harcèlement ni de discrimination. Le vendeur modère son chat : il peut supprimer un message et bloquer un participant.",
  },
  {
    icon: "shield",
    title: "Aucune coordonnée personnelle",
    text: "Ne publiez ni téléphone, ni e-mail, ni adresse dans le live ou le chat : les échanges et les paiements passent par IBXpress.",
  },
  {
    icon: "child_care",
    title: "Protection des mineurs",
    text: "Un mineur ne doit pas être exposé pendant un live. La vente d'alcool ou de tabac à un mineur est interdite.",
  },
  {
    icon: "data_saver_on",
    title: "Data et qualité",
    text: "La diffusion démarre en 360p pour économiser la data (≈ 30 Mo pour 10 min). Le 720p reste disponible quand le réseau le permet.",
  },
  {
    icon: "gavel",
    title: "Signalement et sanctions",
    text: "Tout spectateur peut signaler un live. L'équipe IBXpress peut couper un direct, bloquer un compte ou le suspendre.",
  },
];

export default function LiveConditionsPage() {
  return (
    <div className="mx-auto max-w-3xl px-3 py-6 sm:px-5">
      <Link
        href="/live"
        className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-orange-600"
      >
        <span className="material-icons text-sm">arrow_back</span>
        Retour aux lives
      </Link>

      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-extrabold text-zinc-900 sm:text-2xl">
          <span className="material-icons text-orange-500">gavel</span>
          Conditions du live IBXpress
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Ces règles s&apos;appliquent à tous les directs. Le vendeur les accepte avant de
          démarrer ; un manquement peut entraîner la coupure du live.
        </p>
      </header>

      <ul className="space-y-2">
        {RULES.map((rule) => (
          <li
            key={rule.title}
            className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-3"
          >
            <span className="material-icons mt-0.5 text-xl text-orange-500">{rule.icon}</span>
            <div>
              <p className="text-sm font-bold text-zinc-900">{rule.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-600">{rule.text}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href="/live/start"
          className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-orange-600"
        >
          J&apos;ai compris, démarrer un live
        </Link>
        <Link
          href="/live"
          className="rounded-xl border border-zinc-200 px-4 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
        >
          Voir les lives en cours
        </Link>
      </div>

      <p className="mt-4 text-[11px] text-zinc-400">
        En cas de doute, écrivez à l&apos;équipe IBXpress depuis la page de contact. Un signalement
        est toujours examiné.
      </p>
    </div>
  );
}
