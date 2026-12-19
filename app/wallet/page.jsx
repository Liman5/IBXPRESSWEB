"use client";

/**
 * IBXpress – Mon portefeuille (IBX Wallet).
 *
 * DEUX PORTEFEUILLES DIFFÉRENTS, JAMAIS CONFONDUS
 *   * CLIENT  : il RECHARGE, PAIE ses commandes et suit ses LITIGES. Son solde
 *     reste sur IBXpress — en cas de litige confirmé, le montant lui est
 *     REMBOURSÉ sur ce même solde. Il ne retire donc jamais d'argent vers
 *     l'extérieur : les boutons « Retirer » n'existent pas pour lui, et le
 *     serveur refuse de toute façon.
 *   * VENDEUR : il voit ses ventes « en attente » (débloquées après confirmation
 *     de la livraison), son solde « disponible » — qu'il peut RETIRER — et ses
 *     retraits en cours.
 *   * Un compte sans boutique approuvée ne voit QUE le portefeuille client ; un
 *     livreur utilise son espace livreur et garde l'accès au portefeuille client.
 *
 * Les soldes ne sont jamais stockés : ils sont CALCULÉS depuis le registre
 * (double-entrée, non modifiable), par la base elle-même.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import MainLayout from "../components/layout/MainLayout";
import { getAccessToken } from "../lib/delivery/clientApi";
import { beginWithdrawal } from "../lib/wallet/withdrawalAttempt";
import {
  ACCOUNT_KIND_LABELS,
  LEDGER_TX_LABELS,
  TRANSFER_LIMITS,
  WITHDRAWAL_METHOD_LABELS,
  WITHDRAWAL_STATUS_LABELS,
} from "../lib/wallet/constants";
import { TRANSFER_INFO_POINTS } from "../lib/wallet/transferPolicy";
import { maskAmount, readBalanceHidden, writeBalanceHidden } from "../lib/wallet/balanceVisibility";
import {
  BASE_CURRENCY,
  convertPrice,
  formatPrice,
  isSupportedCurrency,
  readPreferredCurrency,
  rememberPreferredCurrency,
} from "../lib/currency";
import { supabase } from "../lib/supabaseClient";

/**
 * Message affiché quand le serveur est injoignable. Volontairement SANS jargon :
 * l'utilisateur n'a pas à lire les mots « migration », « table » ou « SQL » pour
 * comprendre qu'il lui manque simplement une connexion.
 */
const OFFLINE_MESSAGE =
  "Connexion indisponible. Vérifiez votre accès à Internet, puis réessayez : votre solde s'affichera dès que la connexion revient.";

/**
 * Date courte d'une commande (« 29/09/2026 »).
 *
 * Indispensable dans « Commandes à régler » : sans la date, le client voyait des
 * montants qu'il ne pouvait pas situer dans le temps. Une date illisible est DITE,
 * jamais remplacée par une date inventée.
 */
function formatOrderDate(value) {
  if (!value) return "date inconnue";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "date inconnue";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function PinField({ enabled, value, onChange, hint }) {
  if (!enabled) return null;

  return (
    <div className="mt-3">
      <label className="block text-xs font-semibold text-gray-600 mb-1">Code PIN du portefeuille</label>
      <input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
        placeholder="••••"
        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      <p className="text-[11px] text-gray-400 mt-1">
        {hint ?? "Votre code PIN est demandé pour chaque opération du portefeuille."}
      </p>
    </div>
  );
}

export default function WalletPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /** Portefeuille AFFICHÉ : « customer », « seller » ou « courier ». */
  const [walletType, setWalletType] = useState("customer");
  const [isSeller, setIsSeller] = useState(false);
  /** Compte livreur : il a en plus son portefeuille de courses. */
  const [isCourier, setIsCourier] = useState(false);
  const [dashboard, setDashboard] = useState(null);
  const [tab, setTab] = useState("movements");

  const [topupAmount, setTopupAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawMethod, setWithdrawMethod] = useState("mobile_money");
  const [withdrawDestination, setWithdrawDestination] = useState("");
  /**
   * CODE PIN du portefeuille : état (activé ? verrouillé ?) et saisies en cours.
   * Le PIN est VOLONTAIRE ; une fois activé, il est demandé à chaque retrait et
   * chaque transfert — c'est le serveur qui en décide, jamais le navigateur.
   */
  const [pinState, setPinState] = useState({ enabled: false, locked: false, lockedUntil: null });
  const [pinInput, setPinInput] = useState("");
  const [newPin, setNewPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  /** Code reçu par e-mail : exigé pour CHANGER ou DÉSACTIVER le code PIN. */
  const [emailCode, setEmailCode] = useState("");
  const [emailNotice, setEmailNotice] = useState("");

  /**
   * Masque du solde : préférence LOCALE (stockage du navigateur), lue au premier
   * rendu. Rien n'est envoyé au serveur : c'est un confort d'affichage.
   */
  const [balanceHidden, setBalanceHidden] = useState(() => readBalanceHidden());

  /** Mode simulation (décidé par l'administration) : recharges de test. */
  const [sandbox, setSandbox] = useState({
    enabled: false,
    maxDeposit: 0,
    maxWithdrawal: 0,
    maxDailyTotal: 0,
  });
  const [simAmount, setSimAmount] = useState("");

  /** Commandes non réglées : payables avec le solde. */
  const [unpaidOrders, setUnpaidOrders] = useState([]);

  /**
   * Panneau ouvert par-dessus la page : « deposit », « transfer », « receive » ou
   * « withdraw ». Un seul à la fois : l'écran reste lisible sur un téléphone.
   */
  const [panel, setPanel] = useState(null);

  /** Transfert entre personnes : destinataire (e-mail ou téléphone), montant, motif. */
  const [transferTo, setTransferTo] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferMemo, setTransferMemo] = useState("");

  /**
   * Devise d'AFFICHAGE. Les montants du registre sont TENUS EN FCFA : ils sont
   * convertis ici, comme partout ailleurs sur la plateforme.
   */
  const [displayCurrency, setDisplayCurrency] = useState(BASE_CURRENCY);
  const [currentUserId, setCurrentUserId] = useState(null);

  /**
   * Numéro de la dernière demande de chargement : une réponse arrivée après une
   * demande plus récente est IGNORÉE. Sans cela, la réponse la plus lente écrasait
   * l'autre et le solde d'un portefeuille s'affichait sous l'étiquette d'un autre.
   */
  const requestSeq = useRef(0);
  const withdrawing = useRef(false);

  /** Convertit un montant du registre (FCFA par défaut) puis le formate. */
  const money = useCallback(
    (amount, sourceCurrency) =>
      formatPrice(
        convertPrice(amount, sourceCurrency || BASE_CURRENCY, displayCurrency),
        displayCurrency,
      ),
    [displayCurrency],
  );

  useEffect(() => {
    const stored = readPreferredCurrency();
    if (stored) setDisplayCurrency(stored);
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    void (async () => {
      const { data } = await supabase.auth.getSession();
      const userId = data?.session?.user?.id ?? null;
      if (active) setCurrentUserId(userId);
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase || !currentUserId) return undefined;
    let active = true;

    void (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("preferred_currency")
        .eq("id", currentUserId)
        .maybeSingle();

      if (!active) return;
      if (isSupportedCurrency(data?.preferred_currency)) {
        setDisplayCurrency(String(data.preferred_currency).toUpperCase());
        rememberPreferredCurrency(data.preferred_currency);
      }
    })();

    return () => {
      active = false;
    };
  }, [currentUserId]);

  /**
   * Données de chaque portefeuille DÉJÀ chargé, pour un basculement instantané.
   * Passer de Client à Vendeur ne doit pas repasser par un écran de chargement
   * quand rien n'a changé : on affiche ce qu'on a, puis on rafraîchit en silence.
   */
  const dashboardsRef = useRef({});

  /**
   * Appel authentifié à l'API du portefeuille.
   *
   * Un ÉCHEC RÉSEAU (pas de connexion, serveur injoignable) est distingué d'une
   * erreur métier : sans cela, l'écran affichait une invite technique
   * (« exécutez la migration … ») alors que le seul problème était la connexion.
   */
  const call = useCallback(async (path, options = {}) => {
    const token = await getAccessToken();
    if (!token) return { ok: false, error: "Connectez-vous pour utiliser votre portefeuille." };

    let response;
    try {
      response = await fetch(path, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(options.headers ?? {}),
        },
        cache: "no-store",
      });
    } catch {
      return { ok: false, offline: true, error: OFFLINE_MESSAGE };
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      return { ok: false, error: payload?.error || "Opération impossible." };
    }
    return { ok: true, data: payload.data };
  }, []);

  /**
   * Charge le portefeuille demandé, en silence : utilisé pour PRÉPARER les autres
   * portefeuilles afin que la bascule soit instantanée.
   */
  const preloadOtherWallets = useCallback(
    async (current, flags) => {
      const candidates = ["customer", "seller", "courier"].filter(
        (type) =>
          type !== current &&
          (type === "customer"
            || (type === "seller" && flags.isSeller)
            || (type === "courier" && flags.isCourier)),
      );

      // Rien à préparer : on s'arrête là plutôt que de lancer des appels inutiles.
      if (candidates.length === 0) return;

      await Promise.all(
        candidates.map(async (type) => {
          if (dashboardsRef.current[type]) return;
          const result = await call(`/api/wallet/dashboard?wallet=${type}`);
          if (result.ok) dashboardsRef.current[type] = result.data;
        }),
      );
    },
    [call],
  );

  /**
   * Charge un portefeuille PRÉCIS.
   *
   * `target` est passé EN PARAMÈTRE (jamais lu depuis l'état) : c'est ce qui
   * évite les deux chargements concurrents qui affichaient le solde client sous
   * l'étiquette « Vendeur » (la réponse la plus lente écrasait l'autre).
   *
   * Chaque appel porte un NUMÉRO ; une réponse arrivée après une demande plus
   * récente est IGNORÉE. Aucun solde d'un autre portefeuille ne peut s'afficher.
   */
  const load = useCallback(
    async (target = "customer") => {
      const requestId = (requestSeq.current += 1);
      /** Données déjà en mémoire pour ce portefeuille (null la première fois). */
      const cached = dashboardsRef.current[target] ?? null;

      setError("");

      /**
       * BASCULEMENT INSTANTANÉ : si le portefeuille a déjà été chargé, on
       * l'affiche IMMÉDIATEMENT — pas de « Chargement… », pas d'écran vide — puis
       * on rafraîchit en arrière-plan. C'est ce qui rend le passage
       * Client ↔ Vendeur ↔ Livreur instantané.
       */
      if (cached) {
        setDashboard(cached);
        setWalletType(target);
        setLoading(false);
      } else {
        setLoading(true);
        setDashboard(null);
      }

      const [overview, pinResult] = await Promise.all([
        call("/api/wallet"),
        call("/api/wallet/pin"),
      ]);

      if (requestId !== requestSeq.current) return;

      if (!overview.ok) {
        setError(overview.error);
        setLoading(false);
        return;
      }

      if (pinResult.ok && pinResult.data?.pin) setPinState(pinResult.data.pin);

      setIsSeller(overview.data.isSeller === true);
      setIsCourier(overview.data.isCourier === true);
      setSandbox(
        overview.data.sandbox ?? { enabled: false, maxDeposit: 0, maxWithdrawal: 0, maxDailyTotal: 0 },
      );

      /**
       * Le portefeuille VENDEUR n'est ouvert qu'aux vendeurs approuvés, le LIVREUR
       * qu'aux comptes livreurs actifs : on retombe sur le client, sans recharger
       * en boucle (le type retenu est mémorisé dans un état SÉPARÉ).
       */
      const allowed =
        (target === "seller" && overview.data.isSeller === true)
        || (target === "courier" && overview.data.isCourier === true)
        || target === "customer";

      const resolved = allowed ? target : "customer";
      setWalletType(resolved);

      // Dashboard et commandes à régler en parallèle : deux fois moins d'attente.
      const [dashboardResult, orders] = await Promise.all([
        call(`/api/wallet/dashboard?wallet=${resolved}`),
        call("/api/wallet/orders?status=unpaid"),
      ]);

      if (requestId !== requestSeq.current) return;

      if (!dashboardResult.ok) {
        setError(dashboardResult.error);
        setLoading(false);
        return;
      }

      /** On mémorise le résultat : le prochain basculement sera instantané. */
      dashboardsRef.current[resolved] = dashboardResult.data;
      setDashboard(dashboardResult.data);
      setUnpaidOrders(orders.ok ? orders.data.orders : []);
      setLoading(false);

      /**
       * PRÉCHARGEMENT en arrière-plan des autres portefeuilles autorisés : quand
       * l'utilisateur bascule, les données sont déjà là — la bascule ne fait donc
       * AUCUN nouvel aller-retour visible.
       */
      void preloadOtherWallets(resolved, {
        isSeller: overview.data.isSeller === true,
        isCourier: overview.data.isCourier === true,
      });
    },
    [call, preloadOtherWallets],
  );

  /**
   * Chargement initial, puis À CHAQUE bascule de portefeuille. Le type affiché
   * est passé explicitement : un seul chargement par changement.
   */
  useEffect(() => {
    void load(walletType);
  }, [load, walletType]);

  /**
   * Fermeture par la touche ÉCHAP et blocage du défilement de la page pendant
   * qu'un panneau est ouvert : mêmes gestes que la feuille du mobile. Sans cela,
   * on fait défiler la page derrière la fenêtre sans s'en rendre compte.
   */
  useEffect(() => {
    if (!panel) return undefined;

    function handleKey(event) {
      if (event.key === "Escape") setPanel(null);
    }

    document.addEventListener("keydown", handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [panel]);

  /* ─────────────────────────── Actions ─────────────────────────── */

  /** Demande de rechargement (le partenaire de paiement n'est pas encore branché). */
  async function submitTopup() {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call("/api/wallet/topup", {
      method: "POST",
      body: JSON.stringify({ amount: Number(topupAmount) }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setTopupAmount("");
    setNotice(`${result.data.message} Référence : ${result.data.intent.reference}.`);
    await load(walletType);
  }

  /**
   * Demande de RETRAIT — réservée au portefeuille VENDEUR (et livreur).
   *
   * Le serveur refuse un retrait sur un portefeuille client : le solde d'un client
   * paie ses commandes et lui est remboursé en cas de litige. On ne l'appelle donc
   * que côté vendeur, mais la règle est appliquée CÔTÉ SERVEUR, pas ici.
   */
  async function submitWithdrawal() {
    if (withdrawing.current) return;
    withdrawing.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    let attempt;
    try {
      attempt = await beginWithdrawal(dashboard?.walletId, Number(withdrawAmount), withdrawMethod, withdrawDestination);
      const result = await call("/api/wallet/withdrawals", {
        method: "POST",
        body: JSON.stringify({
          wallet: walletType,
          idempotencyKey: attempt.key,
          amount: Number(withdrawAmount),
          method: withdrawMethod,
          destination: withdrawDestination,
          pin: pinInput,
          sandbox: sandbox.enabled === true,
        }),
      });
      if (!result.ok || !result.data?.withdrawal?.id) {
        setError(result.error || "Réponse incomplète. Vérifiez votre historique avant de réessayer.");
        return;
      }
      const status = WITHDRAWAL_STATUS_LABELS[result.data.withdrawal.status] ?? "À vérifier dans Retraits";
      const cleared = await attempt.confirm().then(() => true, () => false);
      setWithdrawAmount("");
      setWithdrawDestination("");
      setPinInput("");
      setNotice("Demande de retrait retrouvée ou enregistrée. " + status +
        (cleared ? "" : ". Vérifiez votre historique avant toute nouvelle demande."));
      setPanel(null);
      await load(walletType);
    } catch {
      setError(attempt
        ? "Vérifiez les retraits puis réessayez avec les mêmes informations si nécessaire."
        : "Vérifiez les informations et le stockage de votre navigateur. Aucune nouvelle demande envoyée.");
    } finally {
      withdrawing.current = false;
      setBusy(false);
    }
  }

  async function cancelWithdrawal(withdrawalId) {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call(`/api/wallet/withdrawals/${withdrawalId}`, { method: "DELETE" });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setNotice(result.data.message);
    await load(walletType);
  }

  /**
   * Crédit SIMULÉ (mode simulation décidé par l'administration).
   *
   * Il passe par le MÊME registre qu'un vrai dépôt et reste marqué `SIM-…` : les
   * mouvements de test sont identifiables et purgés avant la mise en service.
   */
  async function submitSandboxDeposit() {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call("/api/wallet/sandbox/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: Number(simAmount) }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setSimAmount("");
    setNotice(result.data.message);
    await load(walletType);
  }

  /**
   * ENVOIE de l'argent à une autre personne (transfert entre comptes).
   *
   * Le destinataire est désigné par son e-mail ou son téléphone ; le serveur
   * débite le solde DISPONIBLE et crédite le sien dans la même transaction. Le
   * transfert est définitif — c'est écrit sous le formulaire.
   */
  async function submitTransfer() {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call("/api/wallet/transfers", {
      method: "POST",
      body: JSON.stringify({
        to: transferTo.trim(),
        amount: Number(transferAmount),
        memo: transferMemo.trim() || null,
        /** Code PIN : vérifié côté serveur dès qu'un PIN est activé. */
        pin: pinInput,
      }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setTransferTo("");
    setTransferAmount("");
    setTransferMemo("");
    setPinInput("");
    setNotice(result.data.message);
    setPanel(null);
    await load(walletType);
  }

  /**
   * BASCULE le masque du solde et le mémorise LOCALEMENT (aucun appel serveur).
   */
  function toggleBalanceHidden() {
    setBalanceHidden((current) => {
      const next = !current;
      writeBalanceHidden(next);
      return next;
    });
  }

  /**
   * DEMANDE un code de vérification par e-mail.
   *
   * L'adresse n'est jamais saisie ici : le serveur envoie le code à l'adresse du
   * compte, pour que personne ne puisse faire envoyer un code où il veut.
   */
  async function requestEmailCode() {
    setBusy(true);
    setError("");
    setNotice("");
    setEmailNotice("");

    const result = await call("/api/wallet/pin/email-code", { method: "POST", body: "{}" });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEmailCode("");
    setEmailNotice(result.data.message);
  }

  /**
   * ACTIVE ou CHANGE le code PIN du portefeuille.
   *
   * CHANGER exige DEUX preuves : le code actuel ET un code reçu par e-mail.
   * L'adresse e-mail du compte est la seule preuve que la personne est bien le
   * titulaire — une session laissée ouverte ne suffit pas.
   */
  async function submitPin() {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call("/api/wallet/pin", {
      method: "POST",
      body: JSON.stringify({
        newPin: newPin.trim(),
        currentPin: pinState.enabled ? currentPin.trim() : null,
        emailCode: pinState.enabled ? emailCode.trim() : null,
      }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPinState(result.data.state);
    setNewPin("");
    setCurrentPin("");
    setEmailCode("");
    setEmailNotice("");
    setNotice(result.data.message);
    setPanel(null);
  }

  /** DÉSACTIVE le code PIN : code actuel ET code reçu par e-mail. */
  async function disablePinAction() {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call("/api/wallet/pin", {
      method: "DELETE",
      body: JSON.stringify({ pin: currentPin.trim(), emailCode: emailCode.trim() }),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPinState(result.data.state);
    setCurrentPin("");
    setEmailCode("");
    setEmailNotice("");
    setNotice(result.data.message);
    setPanel(null);
  }

  /** Règle une commande avec le solde du portefeuille. */
  async function payOrder(orderId) {
    setBusy(true);
    setError("");
    setNotice("");

    const result = await call(`/api/wallet/orders/${orderId}/pay`, { method: "POST" });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    /**
     * Un paiement DÉBITE le client ET crédite le vendeur : les deux portefeuilles
     * ont changé. On oublie donc ce qui était mémorisé pour les autres, afin de ne
     * jamais afficher un solde périmé après une bascule.
     */
    dashboardsRef.current = {};

    setNotice(result.data.message);
    await load(walletType);
  }

  /* ─────────────────────── Données dérivées ─────────────────────── */

  const summary = dashboard?.summary ?? null;
  const currency = dashboard?.currency ?? "XOF";
  const transactions = (dashboard?.transactions ?? []).filter(t=>tab==="refunds"?t.txType==="refund":tab==="payments"?t.txType==="purchase":true);
  const withdrawals = dashboard?.withdrawals ?? [];
  const disputes = dashboard?.disputes ?? [];

  const STATUS_STYLES = {
    pending: "bg-amber-100 text-amber-800",
    processing: "bg-blue-100 text-blue-800",
    paid: "bg-green-100 text-green-800",
    failed: "bg-red-100 text-red-700",
    cancelled: "bg-gray-200 text-gray-700",
  };

  /** Le portefeuille affiché est-il celui d'un VENDEUR ? */
  /**
   * Le portefeuille affiché est-il un portefeuille de GAINS (vendeur ou livreur) ?
   *   * oui → ses ventes/courses « en attente », un retrait possible ;
   *   * non (client) → son solde pour payer ses commandes et ses litiges, jamais
   *     de retrait : l'argent reste sur IBXpress.
   */
  const isEarningWallet = walletType !== "customer";

  /** Solde principal : ce que la personne peut utiliser tout de suite. */
  const mainBalance = summary?.available ?? 0;

  /**
   * Onglets réellement utiles pour CE portefeuille — jamais un onglet vide :
   *   * « À régler » seulement côté client, et s'il y a des commandes ;
   *   * « Retraits » seulement pour un vendeur (un client ne retire pas) ;
   *   * « Litiges » seulement au premier montant gelé.
   */
  const walletTabs = [
    ...(!isEarningWallet && unpaidOrders.length > 0
      ? [{ id: "orders", label: `À régler (${unpaidOrders.length})`, icon: "receipt_long" }]
      : []),
    { id: "movements", label: "Transactions", icon: "swap_vert" },{id:"payments",label:"Paiements",icon:"payments"},{id:"refunds",label:"Remboursements",icon:"undo"},
    ...(isEarningWallet
      ? [{ id: "withdrawals", label: `Retraits (${withdrawals.length})`, icon: "arrow_upward" }]
      : []),
    ...(disputes.length > 0
      ? [{ id: "disputes", label: `Litiges (${disputes.length})`, icon: "gavel" }]
      : []),
  ];

  /**
   * Cartes secondaires selon le TYPE de portefeuille.
   *
   * Un CLIENT n'a ni « En attente » (ventes) ni « Bloqué » (retrait en cours) :
   * son argent ne sort pas de la plateforme. Ce qu'il doit voir, c'est ce qui est
   * GELÉ PAR UN LITIGE — et qui lui sera remboursé sur ce même solde.
   */
  const secondaryCards = summary
    ? isEarningWallet
      ? [
          {
            key: "pending",
            label: "En attente",
            value: summary.pending,
            hint: "Ventes encaissées : débloquées après confirmation de la livraison.",
            tone: "text-amber-600",
            icon: "schedule",
          },
          {
            key: "onHold",
            label: "Retrait en cours",
            value: summary.onHold,
            hint: "Réservé pour un retrait demandé.",
            tone: "text-blue-600",
            icon: "lock_clock",
          },
          {
            key: "inDispute",
            label: "Litiges",
            value: summary.inDispute,
            hint: "Gelé le temps qu'une décision soit rendue.",
            tone: "text-red-600",
            icon: "gavel",
          },
        ]
      : [
          {
            key: "inDispute",
            label: "Montants en litige",
            value: summary.inDispute,
            hint: "Bloqués le temps de la vérification : remboursés sur ce solde si le litige est confirmé.",
            tone: "text-red-600",
            icon: "gavel",
          },
        ]
    : [];

  return (
    <MainLayout>
      <div className="max-w-5xl mx-auto px-3 sm:px-4 py-6 flex flex-col gap-5">
        {/* ── En-tête ─────────────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
              <span className="material-icons text-orange-500" aria-hidden="true">
                account_balance_wallet
              </span>
              Portefeuille et paiements
            </h1>
              <a href="/trust" className="text-sm font-semibold text-orange-700 hover:underline">Centre de confiance et de sécurité</a>
            <a href="/trust/protection" className="block text-sm font-semibold text-orange-700 hover:underline">Litiges vendeur et reçus de livraison</a>
            <p className="text-sm text-gray-500">
              {isEarningWallet
                ? "Vos ventes, vos gains et vos retraits."
                : "Rechargez, payez vos commandes et suivez vos litiges."}
            </p>
          </div>

          {(isSeller || isCourier) && (
            /* Trois portefeuilles DISTINCTS selon les cas : c'est la personne qui
               choisit lequel elle regarde. Un compte sans boutique et sans profil
               livreur n'a que le portefeuille client. */
            <div className="flex gap-1 bg-gray-100 rounded-full p-1 text-xs font-bold">
              {[
                { id: "customer", label: "Client", icon: "shopping_bag" },
                ...(isSeller ? [{ id: "seller", label: "Vendeur", icon: "storefront" }] : []),
                ...(isCourier ? [{ id: "courier", label: "Livreur", icon: "two_wheeler" }] : []),
              ].map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    setWalletType(entry.id);
                    setTab("movements");
                  }}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-full transition-colors ${
                    walletType === entry.id
                      ? "bg-white text-orange-600 shadow-sm"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  <span className="material-icons text-sm" aria-hidden="true">
                    {entry.icon}
                  </span>
                  {entry.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {notice && (
          <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-2xl px-4 py-3">
            <span className="material-icons text-base" aria-hidden="true">
              check_circle
            </span>
            <span className="flex-1">{notice}</span>
          </p>
        )}

        {error && (
          <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
            <span className="material-icons text-base" aria-hidden="true">
              error_outline
            </span>
            <span className="flex-1">{error}</span>
            {/* Un échec réseau se répare en un geste : on offre le bouton ici,
                plutôt que de demander à l'utilisateur de recharger la page. */}
            <button
              type="button"
              onClick={() => void load(walletType)}
              className="shrink-0 px-3 py-1.5 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold hover:bg-red-100 transition-colors"
            >
              Réessayer
            </button>
          </div>
        )}

        {/* Portefeuille LIVREUR : distinct du client. Ses gains de course restent
            visibles dans l'espace livreur tant que le versement automatique vers ce
            portefeuille n'est pas activé — on le dit au lieu d'afficher un solde
            vide sans explication. */}
        {walletType === "courier" && (
          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 text-[11px] text-blue-900 flex flex-col gap-1.5">
            <p className="flex items-start gap-1.5">
              <span className="material-icons text-sm" aria-hidden="true">
                info
              </span>
              <span>
                Votre portefeuille <strong>livreur</strong> est distinct de votre portefeuille{" "}
                <strong>client</strong> : un côté pour vos courses, un côté pour vos achats.
              </span>
            </p>
            <p className="flex items-start gap-1.5">
              <span className="material-icons text-sm" aria-hidden="true">
                info
              </span>
              <span>
                Vos gains de livraison sont crédités ici par la plateforme : en attente pendant le
                délai de sécurité, puis disponibles pour un retrait.
              </span>
            </p>
          </div>
        )}

        {loading && !summary && (
          <p className="text-sm text-gray-500">Chargement de votre portefeuille…</p>
        )}

        {/* Aucune erreur signalée et pas de données : le portefeuille n'est pas
            installé côté serveur. On le dit SANS jargon (pas de nom de fichier,
            pas de « migration », pas de « SQL ») : un client n'a rien à en faire. */}
        {!loading && !summary && !error && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-4 py-3 text-sm">
            Le portefeuille est en cours d&apos;installation. Réessayez dans quelques minutes ; si
            ce message persiste, contactez le support IBXpress.
          </div>
        )}

        {summary && (
          <>
            {/* ── CARTE PRINCIPALE : le solde, en grand ───────────────────── */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#585e6b] via-[#333640] to-[#181a22] text-white shadow-lg">
              <svg className="absolute inset-0 w-full h-full" aria-hidden="true" viewBox="0 0 340 200" preserveAspectRatio="none">{Array.from({length:26},(_,i)=><path key={i} d={`M${120+i*4} 210 Q${195+i*2} ${-25+i*4} 370 ${75+i*4}`} fill="none" stroke="white" strokeWidth=".6" opacity=".09"/>)}</svg>
              <div className="relative p-5 sm:p-6 flex flex-col gap-4">
                <strong className="text-xl"><span className="text-orange-400">IBX</span>press Card</strong>
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/80">
                    <span className="material-icons text-base" aria-hidden="true">
                      {isEarningWallet ? "storefront" : "shopping_bag"}
                    </span>
                    {walletType === "courier"
                      ? "Portefeuille livreur"
                      : walletType === "seller"
                        ? "Portefeuille vendeur"
                        : "Portefeuille client"}
                  </span>
                  <span className="text-[11px] font-semibold text-white/70">
                    {displayCurrency !== BASE_CURRENCY ? "converti depuis le FCFA" : "en FCFA"}
                  </span>

                  {/* Réglages du portefeuille : discret, comme un vrai portefeuille.
                      Le code PIN se règle ici, pas au milieu des actions du quotidien. */}
                  <button
                    type="button"
                    onClick={() => setPanel("pin")}
                    title={
                      pinState.enabled
                        ? "Paramètres du portefeuille — code PIN activé"
                        : "Paramètres du portefeuille — activer un code PIN"
                    }
                    aria-label="Paramètres du portefeuille"
                    className="relative p-2 rounded-full bg-white/15 hover:bg-white/25 transition-colors"
                  >
                    <span className="material-icons text-base" aria-hidden="true">
                      settings
                    </span>
                    {/* Pastille : on sait d'un coup d'œil si un code PIN protège le solde. */}
                    <span
                      className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white/70 ${
                        pinState.enabled ? "bg-green-400" : "bg-white/40"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-3xl sm:text-4xl font-extrabold leading-none">
                      {balanceHidden ? maskAmount(money(mainBalance, currency)) : money(mainBalance, currency)}
                    </p>

                    {/* Masque du solde : préférence LOCALE (elle ne quitte pas cet
                        appareil et ne demande rien au serveur). */}
                    <button
                      type="button"
                      onClick={toggleBalanceHidden}
                      title={balanceHidden ? "Afficher le solde" : "Masquer le solde"}
                      aria-label={balanceHidden ? "Afficher le solde" : "Masquer le solde"}
                      className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 transition-colors"
                    >
                      <span className="material-icons text-base" aria-hidden="true">
                        {balanceHidden ? "visibility_off" : "visibility"}
                      </span>
                    </button>
                  </div>
                  <p className="text-xs text-white/80 mt-1.5">
                    {isEarningWallet
                      ? (dashboard?.withdrawalsEnabled
                        ? "Retrait soumis à vérification du bénéficiaire et du PIN."
                        : "Les demandes de retrait sont temporairement indisponibles.")
                      : "Disponible pour payer vos commandes sur IBXpress."}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPanel("deposit")}
                    className="flex items-center gap-1.5 px-4 py-2 bg-white text-orange-600 font-bold text-sm rounded-xl hover:bg-orange-50 transition-colors"
                  >
                    <span className="material-icons text-base" aria-hidden="true">
                      add_circle
                    </span>
                    Déposer
                  </button>

                  <button
                    type="button"
                    onClick={() => setPanel("transfer")}
                    className="flex items-center gap-1.5 px-4 py-2 bg-white/15 text-white font-bold text-sm rounded-xl hover:bg-white/25 transition-colors"
                  >
                    <span className="material-icons text-base" aria-hidden="true">
                      send
                    </span>
                    Envoyer
                  </button>

                  {/* CODE PIN requis pour les retraits, réglé depuis l'icône
                      « paramètres » en haut de cette carte (pas ici : les actions
                      du quotidien restent Déposer / Envoyer / Recevoir / Retirer). */}

                  <button
                    type="button"
                    onClick={() => setPanel("receive")}
                    className="flex items-center gap-1.5 px-4 py-2 bg-white/15 text-white font-bold text-sm rounded-xl hover:bg-white/25 transition-colors"
                  >
                    <span className="material-icons text-base" aria-hidden="true">
                      qr_code_2
                    </span>
                    Recevoir
                  </button>

                  {/* « Retirer » n'existe QUE pour un vendeur/livreur : le solde d'un
                      client reste sur IBXpress (remboursé ici en cas de litige). */}
                  {isEarningWallet && (
                    <button
                      type="button"
                      disabled={!dashboard?.withdrawalsEnabled}
                      onClick={() => {
                        setError("");
                        setPanel(pinState.enabled ? "withdraw" : "pin");
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 bg-white/15 text-white font-bold text-sm rounded-xl hover:bg-white/25 transition-colors"
                    >
                      <span className="material-icons text-base" aria-hidden="true">
                        arrow_upward
                      </span>
                      {!dashboard?.withdrawalsEnabled ? "Retrait indisponible" : pinState.enabled ? "Retirer" : "Activer le PIN"}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* ── Cartes secondaires, selon le TYPE de portefeuille ───────── */}
            {secondaryCards.length > 0 && (
              <div
                className={`grid grid-cols-1 gap-3 ${
                  secondaryCards.length > 1 ? "sm:grid-cols-3" : "sm:grid-cols-1"
                }`}
              >
                {secondaryCards.map((card) => (
                  <div
                    key={card.key}
                    className="bg-white rounded-2xl border border-gray-100 p-4 flex items-start gap-3"
                  >
                    <span className={`material-icons ${card.tone}`} aria-hidden="true">
                      {card.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-500">{card.label}</p>
                      <p className={`text-xl font-extrabold mt-0.5 ${card.tone}`}>
                        {money(card.value, currency)}
                      </p>
                      <p className="text-[11px] text-gray-400 mt-1">{card.hint}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!isEarningWallet && (
              <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-4 py-2.5">
                Votre solde reste sur IBXpress : il sert à régler vos commandes. Si un litige est
                confirmé, le montant vous est <span className="font-semibold">remboursé ici</span>,
                pour acheter autre chose. Seul un compte vendeur peut retirer de l&apos;argent vers
                l&apos;extérieur.
              </p>
            )}

            {/* ── Onglets ─────────────────────────────────────────────────── */}
            <div className="flex gap-1 overflow-x-auto pb-1">
              {walletTabs.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTab(entry.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                    tab === entry.id
                      ? "bg-orange-500 text-white"
                      : "bg-white text-gray-600 border border-gray-100 hover:bg-gray-50"
                  }`}
                >
                  <span className="material-icons text-sm" aria-hidden="true">
                    {entry.icon}
                  </span>
                  {entry.label}
                </button>
              ))}
            </div>

            {/* ── Commandes à régler (client) ─────────────────────────────── */}
            {tab === "orders" && (
              <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-3">
                <div>
                  <h2 className="font-bold text-gray-900">Commandes à régler</h2>
                  <p className="text-xs text-gray-500">
                    Uniquement des commandes <span className="font-semibold">non réglées</span> :
                    le montant exact est débité de votre solde. Les commandes en paiement à la
                    livraison n&apos;apparaissent pas ici (les frais de livraison sont encaissés par
                    le livreur à la remise).
                  </p>
                </div>

                {unpaidOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-gray-100"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900">
                        N° {String(order.id).slice(0, 8).toUpperCase()}
                      </p>
                      {/* La DATE permet au client de reconnaître sa commande : c'est
                          ce qui manquait quand il voyait des montants inconnus. */}
                      <p className="text-[11px] text-gray-500">
                        Commandée le {formatOrderDate(order.createdAt)}
                        {order.status === "delivered"
                          ? " · livrée, non réglée"
                          : ""}
                      </p>
                      <p className="text-xl font-extrabold text-orange-500">
                        {money(order.totalAmount, order.currency)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => payOrder(order.id)}
                      className="px-4 py-2 bg-orange-500 text-white font-bold text-xs rounded-xl hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
                    >
                      {busy ? "Paiement…" : "Payer avec mon solde"}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ── Mouvements ──────────────────────────────────────────────── */}
            {["movements","payments","refunds"].includes(tab) && (
              <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
                <h2 className="font-bold text-gray-900 p-4 border-b border-gray-100">
                  {tab==="refunds"?"Remboursements":tab==="payments"?"Paiements":"Transactions récentes"} ({transactions.length})
                </h2>

                {transactions.length === 0 && (
                  <p className="p-4 text-sm text-gray-500">
                    Aucun mouvement pour le moment. Vos recharges, achats
                    {isEarningWallet ? ", ventes et retraits" : " et remboursements"} apparaîtront
                    ici.
                  </p>
                )}

                {transactions.map((transaction) => {
                  const signed = transaction.signedAmount;
                  return (
                    <div
                      key={transaction.id}
                      className="p-4 flex flex-wrap items-start gap-3 border-b border-gray-50 last:border-0"
                    >
                      <span
                        className={`material-icons text-xl ${
                          signed >= 0 ? "text-green-600" : "text-red-500"
                        }`}
                        aria-hidden="true"
                      >
                        {signed >= 0 ? "south_west" : "north_east"}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900">
                          {LEDGER_TX_LABELS[transaction.txType] ?? transaction.txType}
                        </p>
                        <p className="text-[11px] text-gray-500 break-all">
                          {transaction.reference}
                          {transaction.createdAt
                            ? ` · ${new Date(transaction.createdAt).toLocaleString("fr-FR")}`
                            : ""}
                        </p>
                        {transaction.memo && (
                          <p className="text-[11px] text-gray-500 mt-0.5">{transaction.memo}</p>
                        )}
                        {transaction.entries.length > 0 && (
                          <p className="text-[10px] text-gray-400 mt-0.5">
                            {transaction.entries
                              .map((entry) => {
                                const kind =
                                  ACCOUNT_KIND_LABELS[entry.accountKind] ?? entry.accountKind;
                                const sign = entry.direction === "credit" ? "+" : "−";
                                return `${sign}${money(entry.amount, transaction.currency)} (${kind})`;
                              })
                              .join(" · ")}
                          </p>
                        )}
                      </div>

                      <p
                        className={`text-sm font-extrabold ${
                          signed >= 0 ? "text-green-600" : "text-gray-900"
                        }`}
                      >
                        {signed >= 0 ? "+" : "−"}
                        {money(Math.abs(signed), transaction.currency)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── Retraits (vendeur/livreur uniquement) ───────────────────── */}
            {tab === "withdrawals" && isEarningWallet && (
              <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
                <h2 className="font-bold text-gray-900 p-4 border-b border-gray-100">
                  Mes retraits ({withdrawals.length})
                </h2>

                {withdrawals.length === 0 && (
                  <p className="p-4 text-sm text-gray-500">
                    Aucun retrait pour le moment. Vos gains disponibles peuvent être retirés vers un
                    compte Mobile Money ou bancaire.
                  </p>
                )}

                {withdrawals.map((withdrawal) => (
                  <div
                    key={withdrawal.id}
                    className="p-4 flex flex-wrap items-center gap-3 border-b border-gray-50 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-gray-900">
                        {money(withdrawal.amount, withdrawal.currency)}
                        <span className="font-normal text-gray-500">
                          {" "}
                          · {WITHDRAWAL_METHOD_LABELS[withdrawal.method] ?? withdrawal.method}
                        </span>
                      </p>
                      <p className="text-[11px] text-gray-500 break-all">
                        {withdrawal.reference} · {withdrawal.destinationHint}
                        {withdrawal.createdAt
                          ? ` · ${new Date(withdrawal.createdAt).toLocaleString("fr-FR")}`
                          : ""}
                      </p>
                      {withdrawal.failureReason && (
                        <p className="text-[11px] text-red-600 mt-0.5">{withdrawal.failureReason}</p>
                      )}
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                        STATUS_STYLES[withdrawal.status] ?? "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {WITHDRAWAL_STATUS_LABELS[withdrawal.status] ?? withdrawal.status}
                    </span>

                    {withdrawal.status === "pending" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => cancelWithdrawal(withdrawal.id)}
                        className="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* ── Litiges : ce qui est gelé, et ce qui sera remboursé ─────── */}
            {tab === "disputes" && disputes.length > 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
                <h2 className="font-bold text-gray-900 p-4 border-b border-gray-100">
                  Litiges ({disputes.length})
                </h2>

                {disputes.map((dispute) => (
                  <div key={dispute.id} className="p-4 border-b border-gray-50 last:border-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-gray-900">
                        {money(dispute.amount, dispute.currency)}
                        <span className="font-normal text-gray-500"> · {dispute.reference}</span>
                      </p>
                      {!isEarningWallet && (
                        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                          Montant bloqué
                        </span>
                      )}
                    </div>

                    {dispute.reason && (
                      <p className="text-[11px] text-gray-600 mt-1">{dispute.reason}</p>
                    )}

                    <p className="text-[11px] text-gray-500 mt-1">
                      {dispute.decidedAt
                        ? `Décision du ${new Date(dispute.decidedAt).toLocaleString("fr-FR")}`
                        : "Vérification en cours : le montant reste bloqué jusque-là."}
                      {!isEarningWallet ? " S'il est confirmé, il est remboursé sur votre solde." : ""}
                    </p>

                    {(dispute.customerAmount !== null || dispute.sellerAmount !== null) && (
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        Remboursé client : {money(dispute.customerAmount ?? 0, dispute.currency)} ·
                        vendeur : {money(dispute.sellerAmount ?? 0, dispute.currency)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <p className="text-[11px] text-gray-400 text-center">
              Chaque montant est calculé depuis le registre IBX (double-entrée, non modifiable).
              Aucun solde n&apos;est stocké ailleurs.
            </p>
          </>
        )}

        {/* ═══════════════ PANNEAU : DÉPOSER ═══════════════ */}
        {panel === "deposit" && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Déposer de l&apos;argent"
          >
            {/* Appui sur le fond = fermer : le geste attendu partout. */}
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setPanel(null)}
              className="absolute inset-0 cursor-default"
              tabIndex={-1}
            />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[92vh] sm:max-h-[85vh] shadow-2xl">
            {/* Poignée : on voit tout de suite qu'on peut fermer (mobile). */}
            <div className="pt-1 pb-2 flex justify-center sm:hidden">
              <span className="w-11 h-1 rounded-full bg-gray-200" aria-hidden="true" />
            </div>

            {/* Contenu défilable : les champs et le bouton restent atteignables. */}
            <div className="overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-3 pb-3 mb-1 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-600" aria-hidden="true">
                    add_circle
                  </span>
                </span>
                <h2 className="text-lg font-extrabold text-gray-900 truncate">Déposer de l&apos;argent</h2>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label="Fermer"
                className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
              >
                <span className="material-icons text-gray-500 text-lg" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

              {sandbox.enabled ? (
                <>
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
                    Mode simulation actif : ce dépôt ne déplace aucun argent réel. Il sert à tester le
                    cycle complet (recharge, achat, remboursement).
                    {sandbox.maxDeposit > 0
                      ? ` Maximum ${money(sandbox.maxDeposit, currency)} par opération.`
                      : ""}
                  </p>

                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Montant à créditer (FCFA)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={simAmount}
                    onChange={(event) => setSimAmount(event.target.value)}
                    placeholder="Ex. 50000"
                    className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
                  />

                  <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-gray-100">
<button
                    type="button"
                    disabled={busy || simAmount.length === 0}
                    onClick={() => {
                      void submitSandboxDeposit().then(() => setPanel(null));
                    }}
                    className="mt-3 w-full py-3 bg-orange-500 text-white font-bold rounded-xl text-sm hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
                  >
                    {busy ? "Crédit en cours…" : "Créditer mon portefeuille (test)"}
                  </button>
</div>
                </>
              ) : (
                <>
                  <p className="text-xs text-gray-600 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2 mb-3">
                    Le rechargement automatique ouvrira dès le branchement du partenaire de paiement.
                    En attendant, vous pouvez enregistrer une demande de paiement : elle est
                    conservée et reprise dès que le paiement sera disponible.
                  </p>

                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Montant souhaité (FCFA)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={topupAmount}
                    onChange={(event) => setTopupAmount(event.target.value)}
                    placeholder="Ex. 10000"
                    className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
                  />

                  <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-gray-100">
<button
                    type="button"
                    disabled={busy || topupAmount.length === 0}
                    onClick={() => void submitTopup()}
                    className="mt-3 w-full py-3 bg-orange-500 text-white font-bold rounded-xl text-sm hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
                  >
                    {busy ? "Enregistrement…" : "Créer ma demande de paiement"}
                  </button>
</div>
                </>
              )}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ PANNEAU : ENVOYER (transfert entre personnes) ═══════════════ */}
        {panel === "transfer" && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Envoyer de l&apos;argent"
          >
            {/* Appui sur le fond = fermer : le geste attendu partout. */}
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setPanel(null)}
              className="absolute inset-0 cursor-default"
              tabIndex={-1}
            />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[92vh] sm:max-h-[85vh] shadow-2xl">
            {/* Poignée : on voit tout de suite qu'on peut fermer (mobile). */}
            <div className="pt-1 pb-2 flex justify-center sm:hidden">
              <span className="w-11 h-1 rounded-full bg-gray-200" aria-hidden="true" />
            </div>

            {/* Contenu défilable : les champs et le bouton restent atteignables. */}
            <div className="overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-3 pb-3 mb-1 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-600" aria-hidden="true">
                    send
                  </span>
                </span>
                <h2 className="text-lg font-extrabold text-gray-900 truncate">Envoyer de l&apos;argent</h2>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label="Fermer"
                className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
              >
                <span className="material-icons text-gray-500 text-lg" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
              <p className="text-xs text-gray-500 mb-3">
                Disponible :{" "}
                <span className="font-bold text-gray-800">{money(mainBalance, currency)}</span>
              </p>

              <label className="block text-xs font-semibold text-gray-600 mb-1">
                E-mail ou téléphone du destinataire
              </label>
              <input
                value={transferTo}
                onChange={(event) => setTransferTo(event.target.value)}
                placeholder="nom@exemple.com ou +228 90 12 34 56"
                className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
              />

              <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                Montant (FCFA)
              </label>
              <input
                type="number"
                min="0"
                value={transferAmount}
                onChange={(event) => setTransferAmount(event.target.value)}
                placeholder={`Entre ${TRANSFER_LIMITS.MIN_AMOUNT} et ${TRANSFER_LIMITS.MAX_PER_TRANSFER}`}
                className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
              />

              <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                Motif (facultatif)
              </label>
              <input
                value={transferMemo}
                onChange={(event) => setTransferMemo(event.target.value)}
                placeholder="Ex. remboursement du transport"
                maxLength={200}
                className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
              />

              {/* Code PIN : exigé pour chaque transfert dès qu'il est activé. */}
              <PinField
                enabled={pinState.enabled}
                value={pinInput}
                onChange={setPinInput}
                hint="Demandé pour chaque transfert, quel que soit le montant."
              />

              {/* Points d'information : ce que l'utilisateur doit savoir AVANT. */}
              <ul className="mt-4 bg-blue-50 border border-blue-100 rounded-xl p-3 text-[11px] text-blue-900 flex flex-col gap-1">
                {TRANSFER_INFO_POINTS.map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <span className="material-icons text-xs mt-[1px]" aria-hidden="true">
                      info
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-gray-100">
<button
                type="button"
                disabled={
                  busy
                  || transferTo.trim().length < 5
                  || transferAmount.length === 0
                  || (pinState.enabled && pinInput.trim().length < 4)
                }
                onClick={() => void submitTransfer()}
                className="mt-4 w-full py-3 bg-orange-500 text-white font-bold rounded-xl text-sm hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
              >
                {busy ? "Envoi…" : "Envoyer maintenant"}
              </button>
</div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ PANNEAU : CODE PIN DU PORTEFEUILLE ═══════════════ */}
        {panel === "pin" && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Code PIN du portefeuille"
          >
            {/* Appui sur le fond = fermer : le geste attendu partout. */}
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setPanel(null)}
              className="absolute inset-0 cursor-default"
              tabIndex={-1}
            />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[92vh] sm:max-h-[85vh] shadow-2xl">
            {/* Poignée : on voit tout de suite qu'on peut fermer (mobile). */}
            <div className="pt-1 pb-2 flex justify-center sm:hidden">
              <span className="w-11 h-1 rounded-full bg-gray-200" aria-hidden="true" />
            </div>

            {/* Contenu défilable : les champs et le bouton restent atteignables. */}
            <div className="overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-3 pb-3 mb-1 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-600" aria-hidden="true">
                    lock
                  </span>
                </span>
                <h2 className="text-lg font-extrabold text-gray-900 truncate">Code PIN du portefeuille</h2>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label="Fermer"
                className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
              >
                <span className="material-icons text-gray-500 text-lg" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

              <p className="text-xs text-gray-500 mb-3">
                {pinState.enabled
                  ? "Votre code PIN est actif : il est demandé à chaque retrait et à chaque transfert."
                  : "Activez votre PIN avant tout retrait. Il protégera aussi vos transferts."}
              </p>

              {pinState.locked && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
                  Trop d&apos;essais : le code est verrouillé. Réessayez après{" "}
                  {pinState.lockedUntil
                    ? new Date(pinState.lockedUntil).toLocaleTimeString("fr-FR")
                    : "15 minutes"}
                  .
                </p>
              )}

              {pinState.enabled && (
                <>
                  <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                    Code PIN actuel
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    value={currentPin}
                    onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, ""))}
                    placeholder="••••"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </>
              )}

              <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                {pinState.enabled ? "Nouveau code PIN (4 à 6 chiffres)" : "Choisissez un code (4 à 6 chiffres)"}
              </label>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={newPin}
                onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-orange-400"
              />

              {/* VÉRIFICATION PAR E-MAIL : elle n'apparaît que pour CHANGER ou
                  DÉSACTIVER un code existant. Le code part à l'adresse du compte. */}
              {pinState.enabled && (
                <div className="mt-4 border border-gray-100 rounded-xl p-3 bg-gray-50">
                  <p className="text-xs font-bold text-gray-700 mb-1">
                    Vérification par e-mail
                  </p>
                  <p className="text-[11px] text-gray-500 mb-2">
                    Pour changer ou désactiver votre code, recevez un code à 6 chiffres à
                    l&apos;adresse de votre compte. C&apos;est la preuve que vous êtes bien le
                    titulaire.
                  </p>

                  {emailNotice && (
                    <p className="text-[11px] text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2 mb-2">
                      {emailNotice}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void requestEmailCode()}
                    className="w-full py-2.5 bg-white border border-orange-200 text-orange-600 font-bold rounded-xl text-xs hover:bg-orange-50 disabled:opacity-50"
                  >
                    {busy ? "Envoi…" : "Recevoir un code par e-mail"}
                  </button>

                  <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                    Code reçu par e-mail
                  </label>
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    value={emailCode}
                    onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, ""))}
                    placeholder="6 chiffres"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
              )}

              {/* Points d'information : ce que l'utilisateur doit savoir. */}
              <ul className="mt-4 bg-blue-50 border border-blue-100 rounded-xl p-3 text-[11px] text-blue-900 flex flex-col gap-1">
                {[
                  "Le code n'est jamais enregistré en clair : il est transformé de façon irréversible.",
                  "Il est demandé à chaque retrait et à chaque transfert, quel que soit le montant.",
                  "Après 5 codes faux, il se verrouille 15 minutes (protection anti-force brute).",
                  "Pour le changer ou le désactiver, votre code actuel ET un code reçu par e-mail sont exigés.",
                ].map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <span className="material-icons text-xs mt-[1px]" aria-hidden="true">
                      info
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-gray-100">
<button
                type="button"
                disabled={
                  busy
                  || newPin.trim().length < 4
                  || (pinState.enabled && (currentPin.trim().length < 4 || emailCode.trim().length !== 6))
                }
                onClick={() => void submitPin()}
                className="mt-4 w-full py-3 bg-orange-500 text-white font-bold rounded-xl text-sm hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
              >
                {busy ? "Enregistrement…" : pinState.enabled ? "Changer mon code PIN" : "Activer le code PIN"}
              </button>
</div>

              {pinState.enabled && (
                <button
                  type="button"
                  disabled={
                    busy || currentPin.trim().length < 4 || emailCode.trim().length !== 6
                  }
                  onClick={() => void disablePinAction()}
                  className="mt-2 w-full py-3 bg-white border border-red-200 text-red-600 font-bold rounded-xl text-sm hover:bg-red-50 disabled:opacity-50"
                >
                  Désactiver le code PIN
                </button>
              )}
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ PANNEAU : RECEVOIR ═══════════════ */}
        {panel === "receive" && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Recevoir de l&apos;argent"
          >
            {/* Appui sur le fond = fermer : le geste attendu partout. */}
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setPanel(null)}
              className="absolute inset-0 cursor-default"
              tabIndex={-1}
            />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[92vh] sm:max-h-[85vh] shadow-2xl">
            {/* Poignée : on voit tout de suite qu'on peut fermer (mobile). */}
            <div className="pt-1 pb-2 flex justify-center sm:hidden">
              <span className="w-11 h-1 rounded-full bg-gray-200" aria-hidden="true" />
            </div>

            {/* Contenu défilable : les champs et le bouton restent atteignables. */}
            <div className="overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-3 pb-3 mb-1 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-600" aria-hidden="true">
                    qr_code_2
                  </span>
                </span>
                <h2 className="text-lg font-extrabold text-gray-900 truncate">Recevoir de l&apos;argent</h2>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label="Fermer"
                className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
              >
                <span className="material-icons text-gray-500 text-lg" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

              <ul className="flex flex-col gap-2 text-sm text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="material-icons text-green-600 text-base" aria-hidden="true">
                    check_circle
                  </span>
                  <span>
                    <span className="font-semibold">Rechargement</span> : créditez votre solde
                    depuis « Déposer ».
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="material-icons text-green-600 text-base" aria-hidden="true">
                    check_circle
                  </span>
                  <span>
                    <span className="font-semibold">Remboursement de litige</span> : si un litige est
                    confirmé, le montant revient automatiquement sur ce solde.
                  </span>
                </li>
                {isEarningWallet && (
                  <li className="flex items-start gap-2">
                    <span className="material-icons text-green-600 text-base" aria-hidden="true">
                      check_circle
                    </span>
                    <span>
                      <span className="font-semibold">Vos ventes</span> : créditées en « en attente »,
                      puis disponibles après confirmation de la livraison.
                    </span>
                  </li>
                )}
              </ul>

              <div className="mt-4 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5">
                <p className="text-[11px] text-gray-500">
                  Référence de votre portefeuille (support)
                </p>
                <p className="font-mono text-sm text-gray-800 break-all">
                  {dashboard?.walletId ?? "—"}
                </p>
              </div>

              <ul className="mt-4 bg-blue-50 border border-blue-100 rounded-xl p-3 text-[11px] text-blue-900 flex flex-col gap-1">
                {TRANSFER_INFO_POINTS.map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <span className="material-icons text-xs mt-[1px]" aria-hidden="true">
                      info
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              <p className="text-[11px] text-gray-400 mt-3">
                Pour être payé, communiquez simplement l&apos;e-mail ou le numéro de téléphone de
                votre compte IBXpress : votre interlocuteur vous enverra de l&apos;argent depuis son
                portefeuille. L&apos;envoi vers une autre personne non inscrite arrivera avec le
                partenaire de paiement ; nous ne l&apos;affichons pas tant qu&apos;il ne fonctionne
                pas.
              </p>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ PANNEAU : RETIRER (vendeur/livreur) ═══════════════ */}
        {panel === "withdraw" && isEarningWallet && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Retirer mes gains"
          >
            {/* Appui sur le fond = fermer : le geste attendu partout. */}
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setPanel(null)}
              className="absolute inset-0 cursor-default"
              tabIndex={-1}
            />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[92vh] sm:max-h-[85vh] shadow-2xl">
            {/* Poignée : on voit tout de suite qu'on peut fermer (mobile). */}
            <div className="pt-1 pb-2 flex justify-center sm:hidden">
              <span className="w-11 h-1 rounded-full bg-gray-200" aria-hidden="true" />
            </div>

            {/* Contenu défilable : les champs et le bouton restent atteignables. */}
            <div className="overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-3 pb-3 mb-1 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center shrink-0">
                  <span className="material-icons text-orange-600" aria-hidden="true">
                    payments
                  </span>
                </span>
                <h2 className="text-lg font-extrabold text-gray-900 truncate">Retirer mes gains</h2>
              </div>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label="Fermer"
                className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
              >
                <span className="material-icons text-gray-500 text-lg" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

              <p className="text-xs text-gray-500 mb-3">
                Disponible :{" "}
                <span className="font-bold text-gray-800">{money(mainBalance, currency)}</span>. Le
                montant est réservé dès la demande, et reste sur votre portefeuille tant qu&apos;il
                n&apos;est pas payé.
              </p>

              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Montant (FCFA)
              </label>
              <input
                type="number"
                min="0"
                value={withdrawAmount}
                onChange={(event) => setWithdrawAmount(event.target.value)}
                placeholder="Ex. 25000"
                className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
              />

              <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                Recevoir sur
              </label>
              <select
                value={withdrawMethod}
                onChange={(event) => setWithdrawMethod(event.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {Object.entries(WITHDRAWAL_METHOD_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>

              <label className="block text-xs font-semibold text-gray-600 mb-1 mt-3">
                Numéro ou compte à créditer
              </label>
              <input
                value={withdrawDestination}
                onChange={(event) => setWithdrawDestination(event.target.value)}
                placeholder="Ex. 90 12 34 56"
                className="w-full border border-gray-200 rounded-2xl px-4 py-3 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-orange-300 transition-colors"
              />

              <Link href="/trust?context=withdrawal" className="my-2 block text-sm font-medium text-orange-700">
                Consulter les règles du portefeuille et des retraits
              </Link>
              {error && <p role="alert" className="my-2 text-sm text-red-700">{error}</p>}
              <PinField
                enabled={pinState.enabled}
                value={pinInput}
                onChange={setPinInput}
                hint="Demandé pour chaque retrait, quel que soit le montant."
              />

              <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-white/95 backdrop-blur border-t border-gray-100">
<button
                type="button"
                disabled={
                  busy
                  || withdrawAmount.length === 0
                  || withdrawDestination.trim().length < 4
                  || !dashboard?.withdrawalsEnabled || !pinState.enabled || pinInput.trim().length < 4
                }
                onClick={() => {
                  void submitWithdrawal();
                }}
                className="mt-4 w-full py-3 bg-orange-500 text-white font-bold rounded-xl text-sm hover:bg-orange-600 shadow-lg shadow-orange-500/25 disabled:opacity-50"
              >
                {busy ? "Enregistrement…" : "Demander le retrait"}
              </button>
</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
