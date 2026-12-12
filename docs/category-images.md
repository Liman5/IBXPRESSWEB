# Catalogue IBXPress – illustrations du 12 décembre 2026

## Résultat dans les services existants

Les 20 catégories et 131 sous-catégories actives ont chacune une illustration distincte. Les 151 champs image_url étaient nuls, avec zéro URL initiale à contrôler et zéro ligne dans category_media. Le panneau mobile dessinait une icône fixe. Certaines pages web utilisaient des images de démonstration ou une photo produit. Le catalogue en base et l'arbre statique correspondent pour les 151 identifiants. Les 12 filtres commerciaux historiques du web couvraient seulement une partie des 20 rayons. Les libellés Pantalons et jeans, Accessoires et Pièces détachées sont utilisés sous des parents différents. Aucun regroupement ni changement de classification.

151 illustrations ont été générées par lots puis isolées avec Sharp. Un lot de 16 a été régénéré pour corriger le fond avant import. Les dix premières images concernaient Téléphones. Les 141 suivantes ont été associées après vérification du contenu public. Le contrôle final par lecture anonyme et inventaire R2 a retrouvé 151 URL, 151 noms de fichiers distincts, zéro dossier incorrect, zéro objet non associé et zéro image manquante. Total de 3 667 272 octets pour 151 WebP 256 × 256 avec transparence. Une image atteint 41 256 octets, soit 296 octets au-dessus de la cible de 40 Kio. Aucun appel à une API payante de génération externe. La facturation éventuelle des services existants n'a pas été mesurée.

Le schéma de la migration 136 suffit. Aucune migration exécutée. Aucun changement de version, du runtime Expo 1.4.0 ou des relations commerciales. Les données sont en ligne. Le code est local, sans publication de cette refonte.

## Utilisation

Depuis le dépôt web, avec la configuration serveur locale, exécuter la commande suivante. Sans option d'écriture, le script enregistre seulement ses rapports JSON locaux.

```powershell
node --env-file=.env.local --import tsx scripts/category-images.ts --dry-run
```

- Ajouter `--verify --versions` pour contrôler les URL et lister les versions non associées dans les deux tables. Les clés historiques sont conservées. Avant tout nettoyage, vérifier également les références dans les contenus personnalisés, les pages et toute autre table utilisant cette URL. Ne supprimer aucun objet en cas de doute. L'inventaire est limité à 10 000 objets.
- Ajouter `--id=phones` pour un parent et ses enfants ou `--id=phones-smartphones` pour un seul élément.
- Préparer un fichier WebP nommé d'après chaque identifiant dans `dist/category-studio` ou le répertoire indiqué par `--dir=...`. Relancer avec `--apply` pour importer les champs nuls uniquement. Ajouter `--manual` pour des fichiers personnels. Une relance avec les mêmes fichiers réutilise les objets identifiés par leur empreinte. Le rapport contient les consignes individuelles des illustrations absentes.
- Pour les futures générations, utiliser la galerie administrateur ou `--generate` avec une session administrateur valide dans la variable serveur CATEGORY_ADMIN_TOKEN. Cette option seule calcule une estimation. Un fournisseur et un tarif actif sont nécessaires. Après accord explicite uniquement, reprendre le paramètre d'approbation affiché. Les aperçus restent à valider dans la galerie. Une version déjà présente est soumise à revue. Ne jamais publier les jetons ou le fichier d'environnement.
- Les versions R2 se trouvent sous categories/parent/cover/ ou categories/parent/enfant/. Une modification manuelle ou une restauration utilise une comparaison de l'ancienne URL avant écriture. Un verrou R2 protège une génération concurrente. Si le serveur est interrompu brutalement, examiner un éventuel generating.lock après vérification qu'aucun traitement ne tourne.

## Interfaces et validation

Le panneau Catégories de l'administration permet la recherche, le filtrage, le renommage, l'ordre, l'ajout, l'import, l'aperçu, la consultation des versions, leur origine et leur poids, ainsi que la restauration. Les actions sont consignées dans admin_audit_log sous other avec l'événement en métadonnées. Les anciens visuels personnalisés de la barre web restent prioritaires. Les correspondances avec les anciens filtres sont des approximations pour certains rayons. Les clients relisent le catalogue au retour au premier plan et toutes les 60 secondes. Les images sont chargées séparément du code.

TypeScript web et mobile validés. ESLint ciblé mobile corrigé. Quatre nouveaux tests réussis dont une simulation de remplacement et restauration avec écriture concurrente. Sur 297 tests ciblés, 296 réussis et un échec préexistant sur le volume sonore du robot. Next en développement a servi /categories, /category/phones et /admin en HTTP 200. GET et POST anonymes ont reçu HTTP 401 sur les deux API admin. Contrôle visuel local de la page web et rendu isolé de la galerie à partir de l'inventaire public. Les interactions du panneau ont été contrôlées avec React Native Web et un catalogue de test alimenté par les données vérifiées, sans application native. Aucun remplacement réel d'une image en ligne ni test de session administrateur connectée. Le modèle Gemini configuré n'avait aucun tarif actif disponible. Aucune génération payante ni validation du fournisseur en conditions réelles. Aucune suppression automatique des versions.

## Fichiers

Dépôt web
- app/api/admin/categories/route.ts et images/route.ts dans ce même dossier
- app/categories/page.jsx et app/category/[name]/page.jsx
- app/components/admin/AdminCategoriesPanel.jsx et AdminPagesPanel.jsx
- app/components/marketplace/CategoryBar.jsx et HomeSections.jsx
- app/lib/marketplace/categoryImages.js, categoryTreeDb.js et categoryStorage.ts
- app/lib/admin/adminService.ts et app/lib/storage/r2Client.ts
- app/lib/ai/facade.ts, providers/openai.ts et providers/types.ts
- package.json et package-lock.json
- scripts/category-images.ts, tests/marketplace/categoryImages.test.ts et ce guide

Dépôt mobile
- src/app/(tabs)/index.tsx
- src/components/explorer/CategoriesPane.tsx
- src/features/catalog/categoryImages.ts

Rapports, galerie de contrôle, capture web et WebP locaux dans dist/category-studio, hors Git.
