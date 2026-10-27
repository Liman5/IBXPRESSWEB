/**
 * IBXpress – SUPPRESSION d'une campagne : le VISUEL part aussi du stockage.
 *
 * Le fichier vit dans R2, pas dans la base : supprimer la campagne sans lui
 * laissait un orphelin facturé. On vérifie ici les garde-fous :
 *   * on ne supprime QUE le dossier `banners/` (jamais un produit ou une boutique) ;
 *   * on ne supprime PAS un visuel encore utilisé par une autre campagne ;
 *   * une panne du stockage n'empêche pas la suppression, et elle est annoncée.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { deleteCampaign } from "../../app/lib/banners/bannerService";
import { HttpError } from "../../app/lib/http";
import { bucketForScope } from "../../app/lib/storage/service";

const CAMPAIGN_ID = "11111111-2222-4333-8444-555555555555";

/** Faux client : renvoie la campagne, accepte la suppression, compte les partages. */
function fakeClient(options: {
  campaign?: Record<string, unknown> | null;
  shared?: number;
  deleteError?: { message: string } | null;
} = {}) {
  const campaign =
    options.campaign === undefined
      ? { id: CAMPAIGN_ID, status: "expired", image_key: "banners/user-1/photo.webp" }
      : options.campaign;

  return {
    from: () => ({
      select: (_columns: string, config?: { count?: string; head?: boolean }) => ({
        eq: (column: string) => {
          // `select("id", { count: "exact" })` : on compte les AUTRES campagnes
          // qui utilisent le même visuel.
          if (column === "image_key") {
            return Promise.resolve({ count: options.shared ?? 0, error: null });
          }
          return { maybeSingle: async () => ({ data: campaign, error: null }) };
        },
      }),
      delete: () => ({ eq: async () => ({ error: options.deleteError ?? null }) }),
    }),
  };
}

test("supprimer la campagne retire le visuel du stockage", async () => {
  const calls: { bucket: string; objectKey: string }[] = [];

  const report = await deleteCampaign(fakeClient() as never, CAMPAIGN_ID, async (file) => {
    calls.push(file);
  });

  assert.equal(report.imageRemoved, true);
  assert.equal(report.imageNote, null);
  assert.equal(report.status, "expired");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].objectKey, "banners/user-1/photo.webp");
  assert.equal(calls[0].bucket, bucketForScope("banner_image"));
});

test("un visuel partagé par une autre campagne est CONSERVÉ", async () => {
  const calls: unknown[] = [];

  const report = await deleteCampaign(fakeClient({ shared: 1 }) as never, CAMPAIGN_ID, async (file) => {
    calls.push(file);
  });

  assert.equal(report.imageRemoved, false);
  assert.match(String(report.imageNote), /partag/i);
  assert.equal(calls.length, 0, "le fichier ne doit pas être supprimé");
});

test("un visuel hors du dossier des bannières n'est JAMAIS touché", async () => {
  const calls: unknown[] = [];

  const report = await deleteCampaign(
    fakeClient({ campaign: { id: CAMPAIGN_ID, status: "active", image_key: "products/shop-1/photo.webp" } }) as never,
    CAMPAIGN_ID,
    async (file) => {
      calls.push(file);
    },
  );

  assert.equal(report.imageRemoved, false);
  assert.match(String(report.imageNote), /hors du dossier/i);
  assert.equal(calls.length, 0);
});

test("une panne du stockage n'empêche pas la suppression, et elle est annoncée", async () => {
  const report = await deleteCampaign(fakeClient() as never, CAMPAIGN_ID, async () => {
    throw new Error("R2 indisponible");
  });

  // La campagne est bien supprimée : on ne bloque pas l'administration.
  assert.equal(report.imageRemoved, false);
  assert.match(String(report.imageNote), /R2 indisponible/);
});

test("sans visuel enregistré, rien n'est tenté", async () => {
  const calls: unknown[] = [];
  const report = await deleteCampaign(
    fakeClient({ campaign: { id: CAMPAIGN_ID, status: "draft", image_key: null } }) as never,
    CAMPAIGN_ID,
    async (file) => {
      calls.push(file);
    },
  );

  assert.equal(report.imageRemoved, false);
  assert.match(String(report.imageNote), /Aucun visuel/i);
  assert.equal(calls.length, 0);
});

test("un refus silencieux du stockage n'est PAS annoncé comme un succès", async () => {
  const report = await deleteCampaign(fakeClient() as never, CAMPAIGN_ID, async () => false);

  assert.equal(report.imageRemoved, false);
  assert.match(String(report.imageNote), /refus/i);
});

test("campagne introuvable → 404, identifiant invalide → 400", async () => {
  await assert.rejects(
    () => deleteCampaign(fakeClient({ campaign: null }) as never, CAMPAIGN_ID),
    (error) => error instanceof HttpError && error.status === 404,
  );

  await assert.rejects(
    () => deleteCampaign(fakeClient() as never, "pas-un-uuid"),
    (error) => error instanceof HttpError && error.status === 400,
  );
});
