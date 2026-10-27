# IBXpress – Images produits sur Cloudflare R2

Chaîne complète d'envoi d'une photo produit : **compression dans le navigateur**,
**URL signée par le serveur**, **envoi direct à R2**, puis **enregistrement
vérifié** en base (image + miniature).

> Aucune image ne transite par Next.js : le serveur ne fait que signer une
> autorisation d'écriture de courte durée. Les clés R2 restent côté serveur.

---

## 1. Ce que produit le navigateur

| Fichier | Taille max | Poids visé | Poids maximal |
|---|---|---|---|
| Image principale | 1600 px (côté le plus long) | **300 Ko** | 400 Ko |
| Miniature | 400 px | **60 Ko** | 80 Ko |

- format final **WebP** (la conversion est faite avant l'envoi) ;
- rapport d'image conservé, jamais d'agrandissement ;
- qualité abaissée par paliers (0,90 → 0,42), puis dimensions réduites de 20 %
  si le plafond dur n'est pas atteint ;
- **nom de fichier = SHA-256** du contenu compressé (+ nonce côté serveur) ;
- formats acceptés en entrée : JPEG, PNG, WebP, AVIF. Un GIF est refusé
  (l'animation serait perdue) ;
- si le navigateur ne sait pas encoder en WebP, un message clair est affiché —
  aucun fichier non conforme n'est envoyé.

Code : `app/lib/storage/productImageCompression.ts`
Règles partagées et testées : `app/lib/storage/productImageRules.ts`

---

## 2. Route serveur d'autorisation

`POST /api/seller/products/images`

```json
{
  "productId": "uuid-du-produit",
  "variants": [
    { "variant": "full",  "mimeType": "image/webp", "sizeBytes": 250000, "hash": "…64 hex…" },
    { "variant": "thumb", "mimeType": "image/webp", "sizeBytes": 45000,  "hash": "…64 hex…" }
  ]
}
```

Réponse : deux **URL PUT présignées**, avec leurs en-têtes exacts :

```json
{
  "tickets": [
    {
      "variant": "full",
      "objectKey": "products/<productId>/images/<hash>-<nonce>-full.webp",
      "uploadUrl": "https://…",
      "headers": {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable"
      },
      "publicUrl": "https://cdn…/products/…-full.webp",
      "maxBytes": 409600
    }
  ]
}
```

### Ce que le serveur vérifie (jamais le navigateur)

1. **session vendeur** (`requireSeller`) : compte vendeur existant, non suspendu ;
2. **propriété du produit** (`loadOwnedProduct`) ;
3. **type MIME** : exactement `image/webp` ;
4. **taille** : plafond de la variante (400 Ko / 80 Ko) ;
5. **empreinte** : 64 caractères hexadécimaux (nom unique) ;
6. **quota** : 80 autorisations/heure/vendeur (≈ 40 photos), compteur
   **partagé en base** (migration 90), donc identique sur Vercel ;
7. **bucket et dossier imposés** : `public`, `products/{productId}/images/`.
   Le client ne choisit ni le bucket, ni le chemin, ni le nom final.

---

## 3. Envoi et enregistrement

1. `PUT` direct des deux fichiers vers R2 avec **exactement** les en-têtes
   renvoyés (`Content-Type`, `Cache-Control`) ;
2. `POST /api/seller/products/{productId}/media` avec
   `{ objectKey, thumbnailObjectKey, mediaType: "image" }` ;
3. le serveur **relit les objets dans R2** (`HeadObject`) : taille et type
   réels, existence, appartenance au produit ;
4. la miniature doit être un **WebP** et se trouver dans le dossier du produit ;
5. insertion dans `product_media` : `public_url` + `thumbnail_url` +
   `thumbnail_object_key` (migration 92) ;
6. suppression d'un média : le fichier principal **et** la miniature sont
   retirés du bucket.

---

## 4. Cache et noms de fichiers

- clé : `products/{productId}/images/{sha256}-{nonce}-{full|thumb}.webp` ;
- le hash rend le contenu identifiable ; le nonce (8 hex) évite qu'un même
  fichier envoyé deux fois écrase le premier ;
- `Cache-Control: public, max-age=31536000, immutable` est **signé** dans
  l'URL : R2 stocke l'objet avec cet en-tête, le CDN peut donc le garder un an ;
- pour changer une image, on envoie un **nouveau** fichier (nouveau hash) :
  aucun cache à purger.

---

## 5. Migration et prérequis

1. exécuter `prisma/sql/92_product_media_thumbnail.sql`
   (`thumbnail_url`, `thumbnail_object_key`) ;
2. exécuter `prisma/sql/90_rate_limit_counters.sql` (quota d'envoi) ;
3. variables R2 déjà décrites dans `README_STORAGE.md` :
   `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`,
   `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET_NAME`,
   `CLOUDFLARE_R2_PUBLIC_URL` ;
4. **CORS du bucket public** : autoriser `PUT` depuis le domaine IBXpress avec
   les en-têtes `Content-Type` et `Cache-Control` (sinon l'envoi direct est
   bloqué par le navigateur).

---

## 6. Tests

```bash
node --import tsx --test tests/storage/productImageRules.test.ts
npm run typecheck
```

Couverture : dimensions (réduction, pas d'agrandissement), formats acceptés et
refusés, plafonds par variante, refus d'un JPEG, empreinte invalide, nom
d'objet forgé, cache immuable.

---

## 7. Nettoyage des fichiers orphelins (R2)

Un fichier est **orphelin** lorsqu'il a été envoyé à R2 mais qu'aucune ligne de
la base ne le référence (par exemple : onglet fermé entre le `PUT` et
l'enregistrement du média).

### Sécurités appliquées

- **simulation par défaut** : `R2_ORPHAN_CLEANUP_MODE=dry-run`. Rien n'est
  supprimé ; un rapport indique ce qui *serait* supprimé ;
- **âge minimum 24 h** (`R2_ORPHAN_MIN_AGE_HOURS`) : un envoi en cours n'est
  jamais touché ;
- **périmètre strict** : uniquement `products/{uuid}/images|videos/…` ;
- **références relues en base** : `product_media.object_key`,
  `product_media.thumbnail_object_key`, et les colonnes historiques
  `products.image_url`, `products.images`, `products.video_url` ;
- si la lecture des références échoue (Supabase indisponible, URL publique
  absente), **le nettoyage est annulé** ;
- plafonds par exécution : `R2_ORPHAN_MAX_OBJECTS` (2000) et
  `R2_ORPHAN_MAX_DELETIONS` (200).

### Déclencher un rapport (simulation)

`GET /api/admin/maintenance` — réservé aux administrateurs. Retourne
`orphanCleanup` (scannés, référencés, candidats, échantillons) et
`rateLimitCleanup`.

Le rapport contient aussi `orphanError` et `rateLimitError` : les deux tâches
sont **indépendantes**. Une erreur de schéma ou une panne R2 n'entraîne jamais
de suppression, et n'empêche pas la purge des compteurs.

### Appliquer

1. lire le rapport de simulation ;
2. basculer `R2_ORPHAN_CLEANUP_MODE=apply` et redéployer ;
3. appeler `POST /api/admin/maintenance` avec `{ "apply": true }`
   (ou laisser la tâche planifiée le faire).

### Tâche périodique

`GET /api/cron/maintenance` protégé par `CRON_SECRET` :

```http
Authorization: Bearer <CRON_SECRET>
```

- `vercel.json` déclenche cette route **chaque jour à 03:00** ;
- sans `CRON_SECRET`, la route répond **503** et ne fait rien ;
- `?dryRun=1` force un rapport sans suppression ;
- la même tâche **purge les compteurs de débit expirés** au-delà de
  `RATE_LIMIT_RETENTION_HOURS` (24 h par défaut).

Variables concernées :

| Variable | Défaut | Rôle |
|---|---|---|
| `R2_ORPHAN_CLEANUP_MODE` | `dry-run` | `apply` pour autoriser les suppressions |
| `R2_ORPHAN_MIN_AGE_HOURS` | `24` | âge minimum avant suppression |
| `R2_ORPHAN_MAX_OBJECTS` | `2000` | objets examinés par exécution |
| `R2_ORPHAN_MAX_DELETIONS` | `200` | suppressions maximum par exécution |
| `RATE_LIMIT_RETENTION_HOURS` | `24` | purge des anciens compteurs |
| `CRON_SECRET` | vide | secret du planificateur (sinon route désactivée) |

---

## 8. Limites connues

- **GIF animé refusé** (choix assumé : le WebP animé n'est pas généré).
- Le quota (80/h) limite les abus, pas un vendeur légitime qui publierait
  40 photos d'un coup ; augmenter la constante dans
  `app/api/seller/products/images/route.ts` si le besoin est confirmé.
- Les fichiers envoyés mais **non enregistrés** (fermeture d'onglet entre le PUT
  et l'enregistrement) sont nettoyés par la maintenance décrite au §7
  (**simulation par défaut**, suppression après 24 h minimum).
- Les anciens médias n'ont pas de miniature (`thumbnail_url = NULL`) : les
  interfaces doivent retomber sur `public_url`.
