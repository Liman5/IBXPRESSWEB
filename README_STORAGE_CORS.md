# IBXpress – Politiques CORS des buckets Cloudflare R2

Ce document contient les politiques CORS à appliquer aux **deux buckets R2**
utilisés par IBXpress. Elles sont nécessaires parce que le navigateur envoie le
fichier **directement** au stockage (upload présigné) et lit les médias publics
directement depuis le domaine du CDN : sans CORS, l'envoi et l'affichage sont
bloqués par le navigateur.

> ⚠️ Le CORS n'est **pas** une sécurité. Il n'autorise rien à lui seul : l'accès
> reste contrôlé par les URL présignées (durée limitée), par la signature du
> serveur IBXpress et, pour le bucket privé, par l'absence de domaine public.

---

## 1. Bucket PUBLIC — `IBXpress Storage`

Usage : images produits, vidéos de démonstration, images de catégories, bannières,
logos et galeries de boutiques, avatars vendeurs.

Référencé par la variable d'environnement `CLOUDFLARE_R2_BUCKET_NAME`.

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:8081",
      "https://ibxpress.com",
      "https://www.ibxpress.com",
      "https://ibxpress.vercel.app"
    ],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Type", "Last-Modified"],
    "MaxAgeSeconds": 3600
  }
]
```

**À adapter avant application** : remplacez les domaines de production par les
vôtres (domaine principal, alias `www`, domaine de prévisualisation Vercel).
Gardez `http://localhost:3000` (site web en développement) et
`http://localhost:8081` (Expo Web) tant que vous développez.

---

## 2. Bucket PRIVÉ — `IBXpress Private`

Usage : documents vendeurs et livreurs, preuves de collecte et de livraison,
pièces de litiges, fichiers administratifs.

Référencé par la variable d'environnement `CLOUDFLARE_R2_PRIVATE_BUCKET_NAME`.

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:8081",
      "https://ibxpress.com",
      "https://www.ibxpress.com",
      "https://ibxpress.vercel.app"
    ],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

**Pourquoi `PUT` sur le bucket privé ?** L'API IBXpress peut délivrer une
autorisation d'upload directe (URL présignée, valable quelques minutes) pour un
document, afin d'éviter de faire transiter le fichier complet par Next.js. Le
`GET` sert à consulter le document via son **URL signée temporaire**.

**Ce bucket ne doit JAMAIS avoir de domaine public activé** : pas de `r2.dev`,
pas de domaine personnalisé. L'accès se fait uniquement par URL signée.

---

## 3. Comment appliquer

### Méthode recommandée — tableau de bord Cloudflare

1. Cloudflare → **R2** → votre compte → sélectionnez le bucket (`IBXpress Storage`,
   puis `IBXpress Private`).
2. Onglet **Settings** → section **CORS Policy** → **Add CORS policy**.
3. Collez le JSON correspondant (section 1 pour le public, section 2 pour le privé).
4. Enregistrez, puis répétez l'opération pour le second bucket.

### Autre méthode — Wrangler (ligne de commande)

```bash
# 1. Se connecter (interactif : à lancer par vous)
npx wrangler login

# 2. Enregistrer la politique depuis un fichier local
#    (créez cors-public.json et cors-private.json avec les JSON ci-dessus)
npx wrangler r2 bucket cors put <BUCKET_PUBLIC>  --file cors-public.json
npx wrangler r2 bucket cors put <BUCKET_PRIVE>   --file cors-private.json

# 3. Vérifier
npx wrangler r2 bucket cors list <BUCKET_PUBLIC>
npx wrangler r2 bucket cors list <BUCKET_PRIVE>
```

> Le nom exact de la sous-commande dépend de la version de Wrangler
> (`cors put` sur les versions récentes, `cors set` sur les anciennes). Si l'une
> échoue, utilisez l'autre, ou passez par le tableau de bord.

### Vérifier que le CORS fonctionne

1. Envoi d'une image de produit depuis `/my-shop` (site web) ou depuis
   l'application mobile → aucune erreur CORS dans la console du navigateur.
2. Ouverture de l'image publique (URL du CDN) → l'image s'affiche.
3. Consultation d'un document livreur → l'URL signée s'ouvre puis **expire**
   (c'est le comportement attendu).

---

## 4. Points d'attention

| Point | Explication |
|---|---|
| **Origine mobile** | Les requêtes **natives** iOS/Android n'envoient pas d'en-tête `Origin` : le CORS ne s'y applique pas. Ces origines ne concernent donc que le web et **Expo Web** (`localhost:8081`). |
| **`AllowedHeaders: ["*"]`** | Nécessaire car l'envoi présigné transmet `Content-Type` (et parfois `x-amz-*`). R2 accepte le joker ici. |
| **`ExposeHeaders`** | Permet au navigateur de lire `ETag` / `Content-Type` s'il en a besoin après l'envoi. |
| **`MaxAgeSeconds`** | Le navigateur met en cache la réponse préalable (preflight) pendant 1 heure : moins de requêtes `OPTIONS`. |
| **Pas de `Authorization`** | Les envois utilisent une URL présignée : aucun cookie ni en-tête d'autorisation n'est envoyé à R2. C'est pourquoi `AllowedOrigins` peut rester explicite sans `credentials`. |
| **Domaines de production** | Dès que votre domaine définitif est connu, remplacez les origines et pensez à ajouter le domaine `www` s'il existe. |
| **Domaine public du bucket public** | Le CORS ne remplace pas le réglage d'accès public : pour afficher les médias, activez une **Public Development URL** (`r2.dev`) ou un **domaine personnalisé** (`cdn.ibxpress.com`), puis renseignez `CLOUDFLARE_R2_PUBLIC_URL` dans `.env.local`. |
| **Vérification côté serveur** | `GET /api/storage/status` indique ce qui manque (bucket public, bucket privé, URL publique). |

---

## 5. Rappel du flux

```
Navigateur / mobile
   │  POST /api/storage/uploads            → autorisation (vérifie session + droits)
   │  PUT {uploadUrl}  ─── CORS requis ──► R2 (envoi direct du fichier)
   │  POST …/media     → le serveur relit taille et type réels, puis enregistre
   ▼
Affichage public : URL du CDN (CORS requis pour les appels XHR,
                   inutile pour une balise <img> affichée directement)
Document privé  : URL signée temporaire (CORS requis)
```

Voir `README_STORAGE.md` pour l'architecture complète du stockage.

---

## 6. Supprimer un produit ou un fichier : **aucune règle CORS à ajouter**

Question fréquente : « faut-il ajouter `DELETE` au CORS pour que les vendeurs
puissent supprimer leurs produits ? »

**Non.** Le CORS ne concerne que les requêtes émises **par le navigateur vers le
bucket**. Or les suppressions de fichiers ne sont **jamais** faites par le
navigateur : elles sont exécutées **par le serveur IBXpress**, avec les clés
d'accès S3 (`CLOUDFLARE_R2_ACCESS_KEY_ID` / `SECRET_ACCESS_KEY`). Un appel
serveur n'envoie pas d'en-tête `Origin` : le CORS ne s'applique donc pas et
**n'est pas nécessaire**.

La suppression d'un produit suit ce chemin :

```
Vendeur (site web ou mobile)
   │  DELETE /api/seller/products/{productId}      ← requête vers l'API IBXpress
   ▼
API IBXpress
   │  1. vérifie la session et la PROPRIÉTÉ du produit
   │  2. supprime la ligne produit (les lignes product_media partent en cascade)
   │  3. supprime les fichiers du bucket public R2 (appel S3 côté serveur)
   ▼
   │  refus si le produit figure dans une commande (l'historique doit rester intact)
   ▼
R2  DeleteObject  ← appel serveur : AUCUN CORS requis
```

**Pourquoi ne pas l'ajouter quand même ?** Ajouter `DELETE` (ou `POST`) à
`AllowedMethods` autoriserait un navigateur à tenter des suppressions directes sur
le bucket. Comme les seules écritures autorisées le sont par URL présignée, cela
n'apporte aucune fonctionnalité supplémentaire tout en élargissant inutilement la
surface d'attaque. On garde donc `GET`, `HEAD` et `PUT` uniquement.

| Besoin | Mécanisme réel | `DELETE` dans le CORS ? |
|---|---|---|
| Supprimer une image d'un produit | API (`DELETE /api/seller/products/{id}/media`) → suppression R2 côté serveur | non |
| Supprimer un produit et ses médias | API (`DELETE /api/seller/products/{id}`) → suppression R2 côté serveur | non |
| Remplacer un document livreur | API (multipart) → ancien fichier retiré côté serveur | non |
| Supprimer son compte / ses données | support IBXpress (procédure) → suppression côté serveur | non |
