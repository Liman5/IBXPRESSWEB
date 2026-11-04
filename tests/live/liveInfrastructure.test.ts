import test from "node:test";
import assert from "node:assert/strict";

import {
  buildClusterConfig,
  isClusterEligibleForNewLive,
  rankClustersForNewLive,
  selectClusterForNewLive,
  type ClusterCandidate,
} from "../../app/lib/live/clusterSelection";
import {
  normalizeClusterCreate,
  normalizeClusterSlug,
  normalizeClusterUpdate,
  normalizeClusterUrl,
} from "../../app/lib/live/clusterAdmin";

/**
 * INFRASTRUCTURE MULTI-CLUSTERS (migration 98).
 *
 * Ces tests portent sur la logique PURE : elle décide quel cluster reçoit un
 * nouveau live. Aucune base, aucun réseau — donc aucune régression possible en
 * production à cause d'un test « approximatif ».
 */

function cluster(overrides: Partial<ClusterCandidate> = {}): ClusterCandidate {
  return {
    id: overrides.id ?? "c1",
    name: overrides.name ?? "Cluster",
    status: overrides.status ?? "ACTIVE",
    isEnabled: overrides.isEnabled ?? true,
    isDefault: overrides.isDefault ?? false,
    priority: overrides.priority ?? 100,
    capacityWeight: overrides.capacityWeight ?? 100,
    activeLives: overrides.activeLives ?? 0,
  };
}

test("cluster : seuls ACTIVE + activé acceptent un nouveau live", () => {
  assert.equal(isClusterEligibleForNewLive(cluster()), true);
  assert.equal(isClusterEligibleForNewLive(cluster({ status: "DRAINING" })), false);
  assert.equal(isClusterEligibleForNewLive(cluster({ status: "MAINTENANCE" })), false);
  assert.equal(isClusterEligibleForNewLive(cluster({ status: "UNAVAILABLE" })), false);
  assert.equal(isClusterEligibleForNewLive(cluster({ status: "DISABLED" })), false);
  assert.equal(isClusterEligibleForNewLive(cluster({ isEnabled: false })), false);
});

test("sélection : un seul cluster actif est retenu (cas actuel LiveKit Cloud)", () => {
  const cloud = cluster({ id: "cloud", isDefault: true });
  const reserved = cluster({ id: "cluster-2", status: "DISABLED", isEnabled: false });

  const chosen = selectClusterForNewLive([cloud, reserved]);
  assert.equal(chosen?.id, "cloud");
});

test("sélection : aucun cluster disponible ⇒ null (le vendeur reçoit un message clair)", () => {
  assert.equal(selectClusterForNewLive([]), null);
  assert.equal(
    selectClusterForNewLive([
      cluster({ id: "a", status: "DISABLED", isEnabled: false }),
      cluster({ id: "b", status: "MAINTENANCE" }),
      cluster({ id: "c", status: "DRAINING" }),
    ]),
    null,
  );
});

test("sélection : DRAINING garde ses lives mais n'en reçoit plus", () => {
  const chosen = selectClusterForNewLive([
    cluster({ id: "drain", status: "DRAINING" }),
    cluster({ id: "ok", status: "ACTIVE" }),
  ]);
  assert.equal(chosen?.id, "ok");
});

test("sélection : la priorité la plus haute gagne", () => {
  const chosen = selectClusterForNewLive([
    cluster({ id: "low", priority: 10 }),
    cluster({ id: "high", priority: 90 }),
  ]);
  assert.equal(chosen?.id, "high");
});

test("sélection : à priorité égale, le poids de capacité tranche", () => {
  const chosen = selectClusterForNewLive([
    cluster({ id: "light", priority: 50, capacityWeight: 10 }),
    cluster({ id: "heavy", priority: 50, capacityWeight: 80 }),
  ]);
  assert.equal(chosen?.id, "heavy");
});

test("sélection : à égalité, le cluster le moins chargé est préféré", () => {
  const chosen = selectClusterForNewLive([
    cluster({ id: "busy", activeLives: 5 }),
    cluster({ id: "free", activeLives: 1 }),
  ]);
  assert.equal(chosen?.id, "free");
});

test("sélection : attribution FORCÉE respectée seulement si le cluster est éligible", () => {
  const forcedOk = selectClusterForNewLive(
    [cluster({ id: "a" }), cluster({ id: "b" })],
    { forcedClusterId: "b" },
  );
  assert.equal(forcedOk?.id, "b");

  // Forcer un cluster en maintenance ne contourne PAS la sécurité.
  const forcedBad = selectClusterForNewLive(
    [cluster({ id: "a" }), cluster({ id: "b", status: "MAINTENANCE" })],
    { forcedClusterId: "b" },
  );
  assert.equal(forcedBad, null);

  // Identifiant inconnu : refus, jamais de sélection « au hasard ».
  assert.equal(selectClusterForNewLive([cluster({ id: "a" })], { forcedClusterId: "zzz" }), null);

test("classement : ordre déterministe (priorité, poids, charge, défaut, nom)", () => {
  const ranked = rankClustersForNewLive([
    cluster({ id: "b", name: "B", priority: 10 }),
    cluster({ id: "a", name: "A", priority: 10 }),
    cluster({ id: "top", name: "Z", priority: 99 }),
  ]);
  assert.deepEqual(
    ranked.map((item) => item.id),
    ["top", "a", "b"],
  );
});

test("configuration : l'URL du cluster remplace celle de l'environnement", () => {
  const base = {
    url: "wss://cloud.livekit.test",
    apiKey: "key",
    apiSecret: "secret",
    tokenTtlSeconds: 600,
    maxParticipants: 100,
    anonymousViewerLimit: 30,
    maxVideoHeight: 1080,
  };

  // Cas LiveKit Cloud (migration 98) : URL NULL ⇒ on garde l'environnement.
  assert.equal(buildClusterConfig(base, null)?.url, "wss://cloud.livekit.test");
  assert.equal(buildClusterConfig(base, "")?.url, "wss://cloud.livekit.test");

  // Cluster dédié : l'URL du cluster est utilisée, les secrets restent globaux.
  const ovh = buildClusterConfig(base, "wss://live.ovh.example");
  assert.equal(ovh?.url, "wss://live.ovh.example");
  assert.equal(ovh?.apiKey, "key");

  // URL invalide (http) : ignorée, on garde l'existant (aucune casse).
  assert.equal(buildClusterConfig(base, "http://insecure.example")?.url, "wss://cloud.livekit.test");

  // LiveKit non configuré ⇒ aucune fausse configuration fabriquée.
  assert.equal(buildClusterConfig(null, "wss://live.ovh.example"), null);
});

test("administration : création validée (nom, slug, URL, statut)", () => {
  const ok = normalizeClusterCreate({
    name: "Cluster OVH EU-1",
    status: "ACTIVE",
    livekitUrl: "wss://live.ovh.example",
    isEnabled: true,
    priority: 60,
    capacityWeight: 120,
  });

  assert.equal(ok.ok, true);
  assert.equal(ok.value.slug, "cluster-ovh-eu-1");
  assert.equal(ok.value.status, "ACTIVE");
  assert.equal(ok.value.priority, 60);

  assert.equal(normalizeClusterCreate({ name: "X", status: "ACTIVE" }).ok, false);
  assert.equal(normalizeClusterCreate({ name: "Cluster", status: "MARCHE" }).ok, false);
  assert.equal(
    normalizeClusterCreate({ name: "Cluster", status: "ACTIVE", livekitUrl: "http://nope" }).ok,
    false,
  );

  // Valeurs par défaut sûres : un cluster créé sans statut est DÉSACTIVÉ.
  const safe = normalizeClusterCreate({ name: "Nouveau cluster" });
  assert.equal(safe.ok, true);
  assert.equal(safe.value.status, "DISABLED");
  assert.equal(safe.value.is_enabled, false);
  assert.equal(safe.value.is_default, false);
});

test("administration : mise à jour partielle et clés inconnues ignorées", () => {
  const update = normalizeClusterUpdate({ status: "DRAINING", hack: "rm -rf" });
  assert.equal(update.ok, true);
  assert.equal(update.value.status, "DRAINING");
  assert.equal("hack" in update.value, false);

  assert.equal(normalizeClusterUpdate({ status: "INCONNU" }).ok, false);
  assert.equal(normalizeClusterUpdate({}).ok, false);
});

test("normalisation : slug et URL", () => {
  assert.equal(normalizeClusterSlug("Cluster OVH EU-1", "x"), "cluster-ovh-eu-1");
  assert.equal(normalizeClusterSlug("Été à Paris", "x"), "ete-a-paris");
  assert.equal(normalizeClusterUrl("wss://live.example.com"), "wss://live.example.com");
  assert.equal(normalizeClusterUrl("https://live.example.com"), "https://live.example.com");
  assert.equal(normalizeClusterUrl(""), null);
  assert.equal(normalizeClusterUrl("rtmp://live.example.com"), undefined);
});

});
