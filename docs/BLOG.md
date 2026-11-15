# Blog IBXpress — articles en base, visuels dans R2

> Statut : **code livré, migration à exécuter** (`prisma/sql/105_blog_posts.sql`).
> Aucun commit, aucun push, aucune OTA n'a été fait pour cette partie.

## Pourquoi

La page `/blog` affichait **six articles codés en dur** (`MOCK_POSTS`) et cinq
catégories inventées ; `/blog/{slug}` appelait `fetchBlogPostById` (qui renvoyait
toujours `null`) puis affichait un **faux contenu** (« Le contenu de cet article
est en cours de chargement… »). Aucun article ne pouvait être publié ni modifié.

Désormais : table `blog_posts`, publication depuis l'administration, visuel stocké
dans **Cloudflare R2** (bucket public, dossier `blog/`).

## Modèle de données — `prisma/sql/105_blog_posts.sql`

| Colonne | Rôle |
|---|---|
| `slug` | adresse publique (`/blog/mon-article`), **unique** |
| `title`, `excerpt`, `content` | contenu — **texte**, une ligne vide = un paragraphe (aucun HTML) |
| `category` | catégorie affichée et utilisée comme filtre |
| `tags` | étiquettes (tableau) |
| `cover_image_url` | URL publique R2 de l'image de couverture |
| `cover_object_key` | clé d'objet (`blog/<fichier>.webp`) — permet de retrouver le fichier |
| `status` | `draft` (invisible) ou `published` |
| `views` | compteur de lectures |
| `published_at` | date de **première** publication (republier ne remonte pas l'article) |

**RLS** : lecture publique (`anon`, `authenticated`) **uniquement** des articles
`published` ; **aucune** policy d'écriture — la publication passe par le serveur
(service role) après `requireAdmin`.

**Reprise des données** : les 6 articles de démonstration (titres, résumés, textes,
catégories, étiquettes, visuels, dates) sont insérés par la migration
(`ON CONFLICT (slug) DO NOTHING`, donc réexécutable sans effet).
Les compteurs de vues sont les valeurs de démonstration — pour repartir de zéro :
`UPDATE public.blog_posts SET views = 0;`

## Visuels — dossier `blog/` du bucket public

| Élément | Valeur |
|---|---|
| Scope de stockage | `blog_image` |
| Bucket | **public** (`CLOUDFLARE_R2_BUCKET_NAME`) |
| Dossier | `blog/<fichier>.<ext>` |
| Formats | JPEG, PNG, WebP, GIF |
| Taille max | **5 Mo** |
| Qui peut déposer | **administration seule** (`/api/storage/uploads`, contrôle `admins.is_active`) |
| Stockage en base | uniquement l'**URL publique** + la **clé d'objet** (jamais le fichier) |

## API

| Route | Accès | Rôle |
|---|---|---|
| `GET /api/blog/posts?limit&category&q` | public | articles publiés (`available: false` si migration absente) |
| `GET /api/blog/posts/{slug}` | public | un article publié ; incrémente le compteur de lectures |
| `GET /api/admin/blog/posts` | admin | tous les articles (brouillons compris) |
| `POST /api/admin/blog/posts` | admin | crée un article |
| `PATCH /api/admin/blog/posts/{id}` | admin | met à jour / publie / dépublie |
| `DELETE /api/admin/blog/posts/{id}` | admin | supprime l'article (le fichier R2 n'est pas supprimé) |

## Règles de validation (`app/lib/blog/validation.ts`, module pur)

1. titre 3–140 caractères ; contenu ≥ 30 caractères ;
2. slug dérivé du titre, `a-z 0-9 -`, 3–90 caractères ;
3. étiquettes : minuscules, sans doublon, 8 maximum ;
4. visuel : **URL HTTPS obligatoire** pour publier (un brouillon peut ne pas en avoir) ;
5. statut : `draft` ou `published` uniquement ;
6. **aucun HTML** n'est accepté : le contenu est affiché comme texte, paragraphe par paragraphe.

## Administration

`/admin` → section **Blog** (`AdminBlogPanel`) :

* liste des articles (visuel, titre, slug, catégorie, statut, lectures, date) ;
* création / modification (titre, slug, catégorie, résumé, contenu, étiquettes, statut) ;
* **envoi du visuel directement vers R2** puis enregistrement de l'URL ;
* publication / dépublication en un clic, suppression avec confirmation.

Si la migration n'est pas exécutée, le panneau affiche un encart explicite
(« Blog pas encore activé en base ») et la page publique un état vide — jamais une
erreur 500.

## Parité mobile (ajoutée en E12)

L'application affiche désormais le **même contenu**, depuis la **même API** :

| Écran mobile | Route | Source |
|---|---|---|
| Liste des articles | `/blog` (`src/app/blog/index.tsx`) | `GET /api/blog/posts` |
| Article complet | `/blog/{slug}` (`src/app/blog/[slug].tsx`) | `GET /api/blog/posts/{slug}` |
| Accès | Profil → raccourci **Blog** | — |

* recherche + filtres par catégorie (catégories **déduites des articles réels**) ;
* contenu en paragraphes (texte brut), visuel, durée de lecture, date, étiquettes ;
* états explicites : chargement, erreur avec « Réessayer », article introuvable,
  « blog pas encore activé » ;
* **`src/data/blog.ts` supprimé** : plus aucun article codé en dur côté mobile.

## À faire une seule fois

1. Exécuter `prisma/sql/105_blog_posts.sql` dans Supabase (SQL Editor).
2. Vérifier : `SELECT count(*) FROM public.blog_posts;` → 6, tous `published`.
3. Ouvrir `/blog` : les six articles doivent apparaître, avec leurs visuels.
4. Publier un article depuis `/admin` → section **Blog** pour valider l'envoi R2.

## Limites assumées

* supprimer un article **ne supprime pas** son image dans R2 (le fichier reste
  accessible par son URL) ;
* les compteurs de vues sont incrémentés à chaque lecture, sans anti-rebond ;
* pas de commentaires, pas de brouillon multi-auteurs, pas d'édition collaborative.
