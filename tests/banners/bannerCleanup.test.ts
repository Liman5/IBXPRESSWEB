/**
 * IBXpress – Nettoyage des visuels de bannière inutilisés.
 *
 * Un visuel est envoyé au stockage AVANT que la campagne n'existe : fermer la
 * page sans valider laisse un fichier que personne ne référence. Ces tests
 * verrouillent les garde-fous (dossier, référence, délai de grâce).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { BANNER_PREFIX, purgeUnusedBannerImages } from "../../app/lib/banners/bannerCleanup";

const NOW = new Date("2026-10-10T12:00:00.000Z").getTime();
const hoursAgo = (hours: number) => new Date(NOW - hours * 3600 * 1000);

/** Entrées/sorties simulées : aucun réseau, aucune base. */
function deps(files: { key: string; lastModified: Date | null }[], referenced: string[]) {
  const removed: string[] = [];
  return {
    removed,
    deps: {
      list: async () => files,
      referencedKeys: async () => referenced,
      remove: async (key: string) => {
        removed.push(key);
        return true;
      },
      now: NOW,
    },
  };
}

test("dryRun compte sans rien supprimer", async () => {
  const fake = deps(
    [
      { key: `${BANNER_PREFIX}u1/orpheline.webp`, lastModified: hoursAgo(48) },
      { key: `${BANNER_PREFIX}u1/utilisee.webp`, lastModified: hoursAgo(48) },
    ],
    [`${BANNER_PREFIX}u1/utilisee.webp`],
  );

  const report = await purgeUnusedBannerImages(fake.deps, { dryRun: true });

  assert.equal(report.dryRun, true);
  assert.equal(report.scanned, 2);
  assert.equal(report.unused, 1);
  assert.equal(report.deleted, 0);
  assert.deepEqual(fake.removed, [], "aucune suppression en mode analyse");
  assert.match(report.note, /1 visuel/i);
});

test("l'orpheline assez ancienne est supprimée, la visuelle utilisée reste", async () => {
  const fake = deps(
    [
      { key: `${BANNER_PREFIX}u1/orpheline.webp`, lastModified: hoursAgo(48) },
      { key: `${BANNER_PREFIX}u1/utilisee.webp`, lastModified: hoursAgo(48) },
    ],
    [`${BANNER_PREFIX}u1/utilisee.webp`],
  );

  const report = await purgeUnusedBannerImages(fake.deps, { dryRun: false });

  assert.equal(report.deleted, 1);
  assert.deepEqual(fake.removed, [`${BANNER_PREFIX}u1/orpheline.webp`]);
  assert.match(report.note, /1 visuel/i);
});

test("un fichier RÉCENT n'est jamais supprimé (il peut être en cours de publication)", async () => {
  const fake = deps([{ key: `${BANNER_PREFIX}u1/tout-neuf.webp`, lastModified: hoursAgo(2) }], []);

  const report = await purgeUnusedBannerImages(fake.deps, { dryRun: false });

  assert.equal(report.unused, 0);
  assert.equal(report.deleted, 0);
  assert.deepEqual(fake.removed, []);
  assert.match(report.note, /rien à nettoyer/i);
});

test("les fichiers hors du dossier des bannières sont ignorés", async () => {
  const fake = deps(
    [
      { key: "products/shop-1/photo.webp", lastModified: hoursAgo(200) },
      { key: "shops/shop-1/logo.webp", lastModified: hoursAgo(200) },
    ],
    [],
  );

  const report = await purgeUnusedBannerImages(fake.deps, { dryRun: false });

  assert.equal(report.unused, 0);
  assert.deepEqual(fake.removed, [], "un visuel de produit ou de boutique n'est jamais touché");
});

test("une date illisible = on ne supprime PAS (prudence)", async () => {
  const fake = deps(
    [
      { key: `${BANNER_PREFIX}u1/sans-date.webp`, lastModified: null },
      { key: `${BANNER_PREFIX}u1/date-aberrante.webp`, lastModified: new Date("n'importe quoi") },
    ],
    [],
  );

  const report = await purgeUnusedBannerImages(fake.deps, { dryRun: false });

  assert.equal(report.unused, 0);
  assert.deepEqual(fake.removed, []);
});

test("un refus du stockage est compté comme un échec, pas comme un succès", async () => {
  const removed: string[] = [];
  const report = await purgeUnusedBannerImages(
    {
      list: async () => [
        { key: `${BANNER_PREFIX}u1/a.webp`, lastModified: hoursAgo(48) },
        { key: `${BANNER_PREFIX}u1/b.webp`, lastModified: hoursAgo(48) },
      ],
      referencedKeys: async () => [],
      remove: async (key: string) => {
        removed.push(key);
        return false; // le stockage refuse
      },
      now: NOW,
    },
    { dryRun: false },
  );

  assert.equal(report.unused, 2);
  assert.equal(report.deleted, 0);
  assert.equal(report.failed, 2);
  assert.match(report.note, /refus/i);
});

test("le délai de grâce est réglable et l'aperçu est borné", async () => {
  const files = Array.from({ length: 30 }, (_, index) => ({
    key: `${BANNER_PREFIX}u1/f${index}.webp`,
    lastModified: hoursAgo(10),
  }));

  // Avec un délai de 1 h, ces fichiers (10 h) sont éligibles ; l'aperçu, lui,
  // reste court pour ne pas inonder l'écran.
  const report = await purgeUnusedBannerImages(
    { list: async () => files, referencedKeys: async () => [], remove: async () => true, now: NOW, olderThanHours: 1 },
    { dryRun: true },
  );

  assert.equal(report.unused, 30);
  assert.ok(report.keys.length <= 20, "l'aperçu doit rester borné");
});
