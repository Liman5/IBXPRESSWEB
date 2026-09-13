# IBXpress – Stockage des fichiers (Cloudflare R2)

Les médias et documents d'IBXpress sont stockés dans **deux buckets Cloudflare R2**
qui existent déjà. Supabase / PostgreSQL reste la base de données (utilisateurs,
produits, commandes, livraison, permissions, métadonnées) : **Supabase Storage
n'est plus utilisé du tout** pour les nouveaux fichiers.

```
                    IBXpress
                        │
              Backend Next.js (app/api, app/lib/storage)
                        │
              ┌─────────┴──────────┐
              │                    │
      IBXpress Storage      IBXpress Private
         (PUBLIC)              (PRIVÉ)
              │                    │
   produits, vidéos,        documents vendeurs/livreurs,
   catégories, boutiques    preuves de livraison, litiges, admin
              │                    │
        URL publique         URL signée temporaire
```

## 1. Variables d'environnement

Déjà présentes dans `.env.local` (aucune valeur secrète n'est affichée ici) :

| Variable | Rôle |
|---|---|
| `CLOUDFLARE_R2_ACCOUNT_ID` | compte Cloudflare (endpoint S3 dérivé) |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | clé d'accès S3 (R2) |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | clé secrète S3 (R2) |
| `CLOUDFLARE_R2_BUCKET_NAME` | bucket **public** (`IBXpress Storage`) |
| `CLOUDFLARE_R2_PUBLIC_URL` | base d'URL publique du bucket public |

Deux variables à ajouter :

| Variable | Rôle |
|---|---|
| `CLOUDFLARE_R2_PRIVATE_BUCKET_NAME` | bucket **privé** (`IBXpress Private`) — **obligatoire** pour les documents et preuves |
| `CLOUDFLARE_R2_ENDPOINT` | *(facultatif)* point d'accès personnalisé |

⚠️ `CLOUDFLARE_R2_PUBLIC_URL` est actuellement **vide** dans `.env.local`. Tant
qu'elle est vide, les fichiers sont bien stockés mais leur **URL publique ne peut
pas être calculée** : l'API le signale (`GET /api/storage/status`) au lieu
d'inventer une adresse. Valeur à renseigner : le domaine public du bucket
(`https://cdn.ibxpress.com` en production, ou l'URL de développement `r2.dev`).

Aucune de ces variables n'est exposée au navigateur ni au mobile : les secrets R2
ne quittent jamais le serveur (`app/lib/storage/config.ts` est serveur uniquement).

## 2. Vérifier la configuration

```bash
curl http://localhost:3000/api/storage/status
```
Réponse : `publicReady`, `privateReady`, `publicUrlConfigured` et la liste des
éléments manquants, en français et sans secret.

## 3. Couche dédiée

```
app/lib/storage/
├── config.ts       variables, buckets logiques, état du stockage
├── types.ts        StoredFile, UploadTicket, scopes
├── validation.ts   types MIME, tailles, vidéo 30 s (module pur, testé)
├── paths.ts        convention de chemins + garde-fous (module pur, testé)
├── r2Client.ts     SDK S3 (PUT, HEAD, GET, DELETE, URL signées)
├── service.ts      API utilisée par le métier (upload, URL publique, URL signée)
└── clientUpload.js téléversement côté navigateur (présigné, sans secret)
```

Le code métier n'appelle jamais le SDK R2 directement.

## 4. Convention de chemins

**Public** (`IBXpress Storage`)
```
products/{productId}/images/{fichier}.jpg
products/{productId}/videos/{fichier}.mp4
categories/{slug}/{fichier}.png
sellers/{sellerId}/avatar/{fichier}.jpg
shops/{sellerId}/banners/{fichier}.jpg
shops/{sellerId}/logos/{fichier}.png
shops/{sellerId}/gallery/{fichier}.webp
```

**Privé** (`IBXpress Private`)
```
sellers/{sellerId}/documents/{fichier}.pdf
drivers/{driverId}/documents/{fichier}.jpg
orders/{orderId}/proofs/{fichier}.jpg
disputes/{deliveryId}/{fichier}.pdf
admin/{fichier}.pdf
```

Le nom de fichier est toujours un identifiant aléatoire généré **par le serveur** :
aucun segment du chemin ne vient du client, et l'extension découle du type MIME.

## 5. Flux d'upload (§12)

```
Client (web/mobile)
   │  1. POST /api/storage/uploads { scope, productId?, mimeType, sizeBytes }
   ▼
IBXpress API ──► vérifie session, propriété du produit, type et taille
   │  renvoie { uploadUrl (PUT présigné), objectKey }
   ▼
Client ──► PUT {uploadUrl}  ───────────────► Cloudflare R2 (envoi direct)
   │
   │  2. POST /api/seller/products/{id}/media  (ou /api/seller/shop/media)
   ▼
IBXpress API ──► HEAD sur R2 : relit taille et type RÉELS, puis enregistre
                 les métadonnées en base
```

Le contenu du fichier ne transite pas par Next.js : l'autorisation est donnée
avant, et l'enregistrement est vérifié après.

## 6. Fichiers privés

Aucune URL publique permanente. Consultation uniquement par **URL signée
temporaire**, après vérification d'authentification et d'autorisation dans l'API
(`createDocumentSignedUrl`, `signedUrlFor`, TTL 60 s à 5 min).

## 7. Base de données

| Table / colonne | Usage |
|---|---|
| `product_media` | images et vidéo produit : bucket, clé d'objet, URL publique, MIME, taille, durée |
| `products.image_url` / `products.images` / `products.video_url` | recopiées par le serveur depuis `product_media` (compatibilité d'affichage) |
| `seller_shop_settings.banner_url` / `logo_url` / `shop_photos` | médias publics de la boutique |
| `driver_documents` / `delivery_proofs` | `storage_bucket` + `storage_path` (bucket privé) |

La base ne stocke **jamais** le fichier, seulement ses métadonnées.

## 8. Migration

`prisma/sql/37_product_media.sql` (après `36`) : `product_media`,
`products.video_url`, `products.video_duration_seconds`,
`seller_shop_settings.logo_url`.

## 9. Tests

```bash
npm run typecheck
npm run test          # inclut tests/storage/storage.test.ts
```
Les tests couvrent : convention de chemins, refus des chemins dangereux,
appartenance d'un fichier à sa ressource, bucket imposé par le scope, formats et
tailles, **vidéo limitée à 30 s**, et l'impossibilité de remplacer le bucket
privé par le bucket public.

## 10. Anciens fichiers Supabase Storage

Aucun fichier n'a été supprimé. Les lignes existantes gardent leurs anciens noms
de buckets (`driver-documents`, `delivery-proofs`) : ils sont **reconnus** par la
couche de stockage et résolus vers le bucket privé R2. Procédure avant tout
nettoyage manuel :

1. lister les objets des buckets Supabase Storage (`storage.objects`) ;
2. croiser avec `driver_documents.storage_path` et `delivery_proofs.storage_path` ;
3. migrer les fichiers encore référencés vers `IBXpress Private` (même clé) ;
4. vérifier que les nouvelles URL signées fonctionnent depuis le site ;
5. alors seulement, signaler ce qui peut être nettoyé (validation explicite requise).
