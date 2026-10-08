/**
 * §5, §6, §7, §18 – Stockage R2 : chemins, validation des fichiers, buckets.
 *
 * Tests PURS : aucune connexion réseau, aucune écriture. Ils garantissent que
 *   * un fichier privé n'est jamais écrit dans le bucket public ;
 *   * un chemin fourni par le client ne permet pas de sortir de son dossier ;
 *   * la vidéo produit est limitée à 30 secondes.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  STORAGE_BUCKETS,
  STORAGE_SCOPES,
  analyzeStoredUrl,
  buildObjectKey,
  bucketForScope,
  expectedPrefix,
  isKnownScope,
  isSafeObjectKey,
  objectKeyBelongsTo,
  resolveBucketName,
  validateFileForScope,
  validateProductVideo,
  MAX_VIDEO_DURATION_SECONDS,
  SCOPE_POLICIES,
  type R2Settings,
} from "../../app/lib/storage";

const PRODUCT_ID = "11111111-2222-4333-8444-555555555555";
const SELLER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const DRIVER_ID = "99999999-8888-4777-8666-555555555555";
const ORDER_ID = "12345678-1234-4123-8123-123456789012";
const FILE_ID = "abcdef0123456789abcdef0123456789";

test("les chemins publics respectent la convention par ressource", () => {
  assert.equal(
    buildObjectKey({ scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: PRODUCT_ID }, FILE_ID, "image/jpeg"),
    `products/${PRODUCT_ID}/images/${FILE_ID}.jpg`,
  );
  assert.equal(
    buildObjectKey({ scope: STORAGE_SCOPES.PRODUCT_VIDEO, resourceId: PRODUCT_ID }, FILE_ID, "video/mp4"),
    `products/${PRODUCT_ID}/videos/${FILE_ID}.mp4`,
  );
  assert.equal(
    buildObjectKey({ scope: STORAGE_SCOPES.SHOP_BANNER, resourceId: SELLER_ID }, FILE_ID, "image/png"),
    `shops/${SELLER_ID}/banners/${FILE_ID}.png`,
  );
  assert.equal(
    buildObjectKey(
      { scope: STORAGE_SCOPES.CATEGORY_IMAGE, resourceId: "electronics", slug: "electronics" },
      FILE_ID,
      "image/webp",
    ),
    `categories/electronics/${FILE_ID}.webp`,
  );
});

test("les chemins privés restent dans le dossier propriétaire", () => {
  assert.equal(
    buildObjectKey({ scope: STORAGE_SCOPES.DRIVER_DOCUMENT, resourceId: DRIVER_ID }, FILE_ID, "application/pdf"),
    `drivers/${DRIVER_ID}/documents/${FILE_ID}.pdf`,
  );
  assert.equal(
    buildObjectKey({ scope: STORAGE_SCOPES.ORDER_PROOF, resourceId: ORDER_ID }, FILE_ID, "image/jpeg"),
    `orders/${ORDER_ID}/proofs/${FILE_ID}.jpg`,
  );
});

test("un identifiant invalide ne peut pas produire de chemin", () => {
  for (const bad of ["", "..", "../../etc", "p1", "not-a-uuid"]) {
    assert.throws(
      () => buildObjectKey({ scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: bad }, FILE_ID, "image/png"),
      /invalide/i,
      `chemin refusé attendu pour ${bad}`,
    );
  }
});

test("§33 – une clé d'objet dangereuse est refusée", () => {
  assert.equal(isSafeObjectKey(`products/${PRODUCT_ID}/images/${FILE_ID}.jpg`), true);
  assert.equal(isSafeObjectKey("/etc/passwd"), false);
  assert.equal(isSafeObjectKey("products/../../admin/x.png"), false);
  assert.equal(isSafeObjectKey("products//double.png"), false);
  assert.equal(isSafeObjectKey("products\\windows.png"), false);
  assert.equal(isSafeObjectKey(""), false);
  assert.equal(isSafeObjectKey(null), false);
});

test("§18 – un livreur ne peut pas enregistrer le fichier d'un autre", () => {
  const otherDriver = "00000000-0000-4000-8000-000000000000";

  assert.equal(
    objectKeyBelongsTo(`drivers/${DRIVER_ID}/documents/${FILE_ID}.jpg`, {
      scope: STORAGE_SCOPES.DRIVER_DOCUMENT,
      resourceId: DRIVER_ID,
    }),
    true,
  );

  assert.equal(
    objectKeyBelongsTo(`drivers/${DRIVER_ID}/documents/${FILE_ID}.jpg`, {
      scope: STORAGE_SCOPES.DRIVER_DOCUMENT,
      resourceId: otherDriver,
    }),
    false,
  );

  assert.equal(
    objectKeyBelongsTo(`products/${PRODUCT_ID}/videos/${FILE_ID}.mp4`, {
      scope: STORAGE_SCOPES.PRODUCT_VIDEO,
      resourceId: "22222222-3333-4444-8555-666666666666",
    }),
    false,
  );
});

test("le bucket vient de la politique du scope, jamais du client", () => {
  assert.equal(bucketForScope(STORAGE_SCOPES.PRODUCT_IMAGE), STORAGE_BUCKETS.PUBLIC);
  assert.equal(bucketForScope(STORAGE_SCOPES.SHOP_BANNER), STORAGE_BUCKETS.PUBLIC);
  assert.equal(bucketForScope(STORAGE_SCOPES.SELLER_DOCUMENT), STORAGE_BUCKETS.PRIVATE);
  assert.equal(bucketForScope(STORAGE_SCOPES.DRIVER_DOCUMENT), STORAGE_BUCKETS.PRIVATE);
  assert.equal(bucketForScope(STORAGE_SCOPES.ORDER_PROOF), STORAGE_BUCKETS.PRIVATE);
});

test("seuls les scopes connus et les formats autorisés sont acceptés", () => {
  assert.equal(isKnownScope("product_image"), true);
  assert.equal(isKnownScope("driver_document"), true);
  assert.equal(isKnownScope("n_importe_quoi"), false);

  assert.equal(
    validateFileForScope(STORAGE_SCOPES.PRODUCT_IMAGE, {
      mimeType: "application/x-msdownload",
      sizeBytes: 1000,
    }).ok,
    false,
  );

  const tooBig = validateFileForScope(STORAGE_SCOPES.PRODUCT_IMAGE, {
    mimeType: "image/jpeg",
    sizeBytes: 6 * 1024 * 1024,
  });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.errors[0] ?? "", /volumineux/i);
});

test("§7 – la vidéo produit est limitée à 30 secondes", () => {
  assert.equal(MAX_VIDEO_DURATION_SECONDS, 30);

  assert.equal(
    validateProductVideo({ mimeType: "video/mp4", sizeBytes: 10 * 1024 * 1024, durationSeconds: 25 }).ok,
    true,
  );

  const tooLong = validateProductVideo({
    mimeType: "video/mp4",
    sizeBytes: 10 * 1024 * 1024,
    durationSeconds: 45,
  });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors[0] ?? "", /trop longue/i);

  assert.equal(
    validateProductVideo({ mimeType: "video/mp4", sizeBytes: 10 * 1024 * 1024 }).ok,
    false,
  );

  assert.equal(
    validateProductVideo({ mimeType: "image/jpeg", sizeBytes: 1000, durationSeconds: 10 }).ok,
    false,
  );
});

test("§5 – le bucket privé n'est jamais remplacé par le bucket public", () => {
  const settings: R2Settings = {
    accountId: "compte",
    accessKeyId: "cle",
    secretAccessKey: "secret",
    publicBucket: "ibxpress",
    privateBucket: null,
    publicBaseUrl: null,
  };

  assert.equal(resolveBucketName("driver-documents", settings), null);
  assert.equal(resolveBucketName("delivery-proofs", settings), null);
  assert.equal(resolveBucketName("private", settings), null);

  assert.deepEqual(resolveBucketName("public", settings), {
    id: STORAGE_BUCKETS.PUBLIC,
    name: "ibxpress",
  });

  const withPrivate: R2Settings = { ...settings, privateBucket: "ibxpress-private" };
  assert.deepEqual(resolveBucketName("private", withPrivate), {
    id: STORAGE_BUCKETS.PRIVATE,
    name: "ibxpress-private",
  });
  assert.deepEqual(resolveBucketName("driver-documents", withPrivate), {
    id: STORAGE_BUCKETS.PRIVATE,
    name: "ibxpress-private",
  });
});

test("§9 – une URL signée est détectée : elle ne doit jamais aller en base", () => {
  // URL signée typique d'un stockage objet : elle EXPIRE.
  const signed = analyzeStoredUrl(
    "https://pub-abc123.r2.dev/avatars/u1/photo.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef&X-Amz-Date=20260101T100000Z&X-Amz-Expires=300",
  );
  assert.equal(signed.kind, "signed");
  assert.equal(signed.objectKey, "avatars/u1/photo.jpg");
  assert.ok(signed.expiresAt, "la date d'expiration est déduite de la signature");

  // Point d'accès S3 : exige une signature, donc non affichable.
  const s3 = analyzeStoredUrl(
    "https://account.r2.cloudflarestorage.com/ibxpress/products/p1/images/a.jpg",
  );
  assert.equal(s3.kind, "s3_endpoint");
  assert.equal(s3.objectKey, "ibxpress/products/p1/images/a.jpg");

  // URL publique permanente : le cas attendu.
  const permanent = analyzeStoredUrl("https://cdn.ibxpress.com/avatars/u1/photo.jpg");
  assert.equal(permanent.kind, "public_permanent");
  assert.equal(permanent.objectKey, "avatars/u1/photo.jpg");
  assert.equal(permanent.expiresAt, null);

  // Valeurs inutilisables.
  assert.equal(analyzeStoredUrl(null).kind, "invalid");
  assert.equal(analyzeStoredUrl("").kind, "invalid");
  assert.equal(analyzeStoredUrl("pas-une-url").kind, "invalid");
});

test("§9 – la photo de profil va dans le dossier de l'utilisateur", () => {
  const userId = "77777777-1111-4222-8333-444444444444";
  const otherUser = "55555555-1111-4222-8333-444444444444";

  const key = buildObjectKey(
    { scope: STORAGE_SCOPES.PROFILE_AVATAR, resourceId: userId },
    FILE_ID,
    "image/webp",
  );

  assert.equal(key, `avatars/${userId}/${FILE_ID}.webp`);
  assert.equal(
    objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PROFILE_AVATAR, resourceId: userId }),
    true,
  );
  assert.equal(
    objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PROFILE_AVATAR, resourceId: otherUser }),
    false,
  );
  assert.equal(bucketForScope(STORAGE_SCOPES.PROFILE_AVATAR), STORAGE_BUCKETS.PUBLIC);
});

test("§7 – le nettoyage d'un produit ne touche jamais les fichiers d'un autre", () => {
  const otherProduct = "22222222-3333-4444-8555-666666666666";

  // Les images ET la vidéo d'un produit partagent le préfixe de ce produit :
  // le nettoyage peut donc les identifier sans ambiguïté.
  const image = `products/${PRODUCT_ID}/images/${FILE_ID}.jpg`;
  const video = `products/${PRODUCT_ID}/videos/${FILE_ID}.mp4`;

  for (const key of [image, video]) {
    assert.equal(
      objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: PRODUCT_ID }) ||
        objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_VIDEO, resourceId: PRODUCT_ID }),
      true,
    );

    // …et ne sont PAS considérés comme appartenant à un autre produit.
    assert.equal(
      objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: otherProduct }) ||
        objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_VIDEO, resourceId: otherProduct }),
      false,
    );
  }

  // Les préfixes de dossiers sont bien distincts entre deux produits.
  assert.notEqual(
    expectedPrefix({ scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: PRODUCT_ID }),
    expectedPrefix({ scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: otherProduct }),
  );
});

test("§18 – le visuel d'une campagne publicitaire reste dans le dossier de son auteur", () => {
  const authorId = "77777777-1111-4222-8333-444444444444";
  const otherId = "55555555-1111-4222-8333-444444444444";

  const key = buildObjectKey(
    { scope: STORAGE_SCOPES.BANNER_IMAGE, resourceId: authorId },
    FILE_ID,
    "image/webp",
  );

  assert.equal(key, `banners/${authorId}/${FILE_ID}.webp`);

  // Le dossier est bien celui de l'auteur, et d'aucun autre.
  assert.equal(
    objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.BANNER_IMAGE, resourceId: authorId }),
    true,
  );
  assert.equal(
    objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.BANNER_IMAGE, resourceId: otherId }),
    false,
  );

  // Bucket PUBLIC : la bannière doit s'afficher dans la vitrine.
  assert.equal(bucketForScope(STORAGE_SCOPES.BANNER_IMAGE), STORAGE_BUCKETS.PUBLIC);
});

test("§18 – TOUT scope déclaré possède un chemin et un préfixe (garde-fou)", () => {
  /*
   * Régression vécue : `BANNER_IMAGE` avait été déclaré (types + politique)
   * SANS son cas dans `buildObjectKey`. Le `switch` tombait alors dans le
   * `default`, qui lève une erreur brute transformée en HTTP 500 opaque
   * (« Une erreur interne est survenue. ») au moment d'envoyer le visuel.
   * Ce test échoue désormais dès qu'un scope est oublié, avec son nom.
   */
  const userId = "77777777-1111-4222-8333-444444444444";

  for (const scope of Object.values(STORAGE_SCOPES)) {
    assert.ok(SCOPE_POLICIES[scope], `politique de stockage manquante pour « ${scope} »`);

    const key = buildObjectKey({ scope, resourceId: userId, slug: "categorie" }, FILE_ID, "image/jpeg");
    assert.ok(key.length > 0, `chemin manquant pour « ${scope} »`);
    assert.ok(isSafeObjectKey(key), `chemin dangereux pour « ${scope} » : ${key}`);

    const prefix = expectedPrefix({ scope, resourceId: userId, slug: "categorie" });
    assert.ok(prefix && prefix.length > 0, `préfixe de dossier manquant pour « ${scope} »`);
    assert.equal(
      objectKeyBelongsTo(key, { scope, resourceId: userId, slug: "categorie" }),
      true,
      `la clé produite pour « ${scope} » n'appartient pas à sa propre ressource`,
    );
  }
});

